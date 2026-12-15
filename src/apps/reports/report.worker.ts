import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as amqp from 'amqplib';
import { isUUID } from 'class-validator';
import { Repository } from 'typeorm';
import { ReportJob } from './entities/report.entity';
import { ReportGeneratorService } from './report-generator.service';
import { ReportStorageService } from './report-storage.service';

/** Busca pedidos salvos, publica seus IDs e gera os arquivos ao consumir a fila. */
@Injectable()
export class ReportWorker implements OnApplicationShutdown {
  private readonly logger = new Logger(ReportWorker.name);
  private readonly queue = 'reports.generate';

  private connection: amqp.ChannelModel;
  private channel: amqp.ConfirmChannel;
  private publishTimer: NodeJS.Timeout;
  private cleanupTimer: NodeJS.Timeout;
  private publishing = false;
  private shuttingDown = false;

  constructor(
    @InjectRepository(ReportJob)
    private readonly jobs: Repository<ReportJob>,
    private readonly reportGenerator: ReportGeneratorService,
    private readonly reportStorage: ReportStorageService,
  ) {}

  async start(): Promise<void> {
    //prepara as variaveis de conexao com rabbitmq
    const user = process.env.RABBITMQ_USER;
    const password = process.env.RABBITMQ_PASSWORD;
    const host = process.env.RABBITMQ_HOST;
    const port = process.env.RABBITMQ_PORT;
    if (!user || !password || !host || !port) {
      throw new Error('Configuração do RabbitMQ ausente.');
    }

    //configura o diretorio onde os arquivos serão salvos
    await this.reportStorage.prepareDirectory();

    //busca na entidade de reports registros em processing ou queued
    await this.requeueInterruptedJobs();

    //monta e abre conecxao com rabbitmd
    const url =
      `amqp://${encodeURIComponent(user)}:${encodeURIComponent(password)}` +
      `@${host}:${port}/%2F`;

    //conecta a instancia do rabbitmq
    this.connection = await amqp.connect(url);

    //tratam erros de conexão e channel=====
    this.connection.on('error', (error) =>
      this.logger.error('Erro de conexão com RabbitMQ.', error),
    );
    this.connection.on('close', () => {
      if (!this.shuttingDown) {
        this.failProcess('Conexão com RabbitMQ encerrada.');
      }
    });

    //cria o canal, é por onde o worker envia e recebe mensagens
    this.channel = await this.connection.createConfirmChannel();

    //tratam erros de canal
    this.channel.on('error', (error) =>
      this.logger.error('Erro no canal RabbitMQ.', error),
    );
    this.channel.on('close', () => {
      if (!this.shuttingDown) this.failProcess('Canal RabbitMQ encerrado.');
    });

    // Declara a fila, a fila persiste quando o rabbitmq reiniciar.
    await this.channel.assertQueue(this.queue, { durable: true });

    // Processa uma mensagem por vez, o worker so recebe uma mensagem nova
    //depois de terminar o processo atual
    await this.channel.prefetch(1);

    //registra o worker como consumidor da fila do rabbitmq, para ao rabbitmq para entregar
    //ao worker mensagens da fila
    await this.channel.consume(
      this.queue,
      (message) => {
        if (!message) return this.failProcess('Consumidor RabbitMQ encerrado.');
        //o consume alterar o registro no banco e gera o arquivo!
        void this.consume(message).catch((error: unknown) =>
          this.failProcess('Falha ao processar mensagem.', error),
        );
      },
      { noAck: false },
    );

    await this.publishPending();
    this.publishTimer = setInterval(() => {
      void this.publishPending().catch((error: unknown) =>
        this.failProcess('Falha ao publicar pedidos pendentes.', error),
      );
    }, 5000);

    await this.reportStorage.cleanupFiles();

    this.cleanupTimer = setInterval(() => {
      void this.reportStorage
        .cleanupFiles()
        .catch((error: unknown) =>
          this.logger.error('Falha ao limpar arquivos de relatórios.', error),
        );
    }, 60 * 60_000);

    this.logger.log('Worker de relatórios iniciado.');
  }

  async onApplicationShutdown(): Promise<void> {
    this.shuttingDown = true;
    clearInterval(this.publishTimer);
    clearInterval(this.cleanupTimer);
    if (this.channel) await this.channel.close();
    if (this.connection) await this.connection.close();
  }

  private async requeueInterruptedJobs(): Promise<void> {
    await this.jobs.update(
      { status: 'processing' },
      {
        status: 'queued',
        nextPublishAt: new Date(),
        lastPublishedAt: null,
      },
    );
  }

  private async publishPending(): Promise<void> {
    if (this.publishing) return;
    this.publishing = true;

    try {
      // O banco guarda pedidos ainda não publicados; o worker os envia à fila.
      const jobs = await this.jobs
        .createQueryBuilder('job')
        .where('job.status = :status', { status: 'queued' })
        .andWhere('job.nextPublishAt <= :now', { now: new Date() })
        .andWhere('job.lastPublishedAt IS NULL')
        .orderBy('job.nextPublishAt', 'ASC')
        .take(50)
        .getMany();

      for (const job of jobs) {
        await this.publish(job.id);
        await this.jobs.update(
          { id: job.id, status: 'queued' },
          { lastPublishedAt: new Date() },
        );
      }
    } finally {
      this.publishing = false;
    }
  }

  private publish(jobId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.channel.sendToQueue(
        this.queue,
        Buffer.from(JSON.stringify({ jobId })),
        { persistent: true, contentType: 'application/json' },
        (error) => {
          if (error) {
            reject(new Error('Falha ao publicar mensagem.', { cause: error }));
          } else resolve();
        },
      );
    });
  }

  private getJobId(message: amqp.ConsumeMessage): string | null {
    try {
      const body: unknown = JSON.parse(message.content.toString('utf8'));
      if (
        typeof body === 'object' &&
        body !== null &&
        'jobId' in body &&
        typeof body.jobId === 'string' &&
        isUUID(body.jobId)
      ) {
        return body.jobId;
      }
    } catch {
      // Invalid JSON is rejected below, like any other invalid message.
    }

    this.logger.warn('Mensagem inválida descartada.');
    return null;
  }

  private async consume(message: amqp.ConsumeMessage): Promise<void> {
    //extrai o id da mensagem recebida do rabbitmq,
    const jobId = this.getJobId(message);

    //caso nao consiga estrair o id, avisa ao rabbitmq que nao conseguiu aceitar/processar
    //a mensagem

    if (!jobId) {
      // ack(message): “Aceitei/tratei esta mensagem; pode removê-la da fila.”
      // nack(message, false, false): “Rejeito esta mensagem e não quero que seja reenviada.”
      this.channel.nack(message, false, false);
      return;
    }

    // A atualização condicional impede que uma mensagem duplicada gere o job.
    //Entao o registro e alterado apenas se o status estiver em queued.
    const claim = await this.jobs
      .createQueryBuilder()
      .update(ReportJob)
      .set({
        status: 'processing',
        attempts: () => '"attempts" + 1',
      })
      .where('id = :id AND status = :status', {
        id: jobId,
        status: 'queued',
      })
      .andWhere('"nextPublishAt" <= :now', { now: new Date() })
      .execute();

    //informa quantas linhas foram alteradas, caso nenhuma, entao a condição acima
    //ja tenha ocorrido o valor ser 0.
    if (!claim.affected) {
      // ack(message) confirma ao RabbitMQ: “esta mensagem foi tratada; não a envie novamente”.
      // ack(message): “Aceitei/tratei esta mensagem; pode removê-la da fila.”
      // nack(message, false, false): “Rejeito esta mensagem e não quero que seja reenviada.”
      this.channel.ack(message);
      return;
    }

    // busca o registro com id e status processando
    const job = await this.jobs.findOne({
      where: { id: jobId, status: 'processing' },
    });
    if (!job) {
      this.channel.ack(message);
      return;
    }

    try {
      // gera o arquivo
      const result = await this.reportGenerator.generate(job);
      //atualiza o registro referente ao arquivo que foi gerado
      await this.jobs.update(
        { id: job.id, status: 'processing' },
        {
          status: 'completed',
          storageKey: result.storageKey,
          dataReadAt: result.dataReadAt,
          expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
        },
      );
    } catch (error) {
      this.logger.error(`Falha ao gerar relatório ${job.id}.`, error);
      // Esta versão simples não tenta gerar novamente após uma falha.
      await this.jobs.update(
        { id: job.id, status: 'processing' },
        { status: 'failed' },
      );
    }

    // Confirma a mensagem somente depois de salvar o status final no banco.
    this.channel.ack(message);
  }

  private failProcess(message: string, error?: unknown): never {
    this.logger.error(message, error);
    process.exit(1);
  }
}
