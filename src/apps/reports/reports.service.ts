import {
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MonthlyClosing } from 'src/apps/monthly-closing/entities/monthly-closing.entity';
import { Repository } from 'typeorm';
import { CreateReportDto } from './dto/create-report.dto';
import { ReportJob } from './entities/report.entity';
import { ReportStorageService } from './report-storage.service';

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(ReportJob)
    private readonly reportJobRepo: Repository<ReportJob>,
    @InjectRepository(MonthlyClosing)
    private readonly monthlyClosingRepo: Repository<MonthlyClosing>,
    private readonly reportStorageService: ReportStorageService,
  ) {}

  async create(userId: string, closingId: string, dto: CreateReportDto) {
    const monthlyClosing = await this.monthlyClosingRepo.findOne({
      where: { id: closingId, userId },
    });

    if (!monthlyClosing) {
      throw new NotFoundException('Fechamento não encontrado.');
    }

    const reportJob = this.reportJobRepo.create({
      userId,
      closingId,
      format: dto.format,
      status: 'queued',
      attempts: 0,
      nextPublishAt: new Date(),
      lastPublishedAt: null,
      storageKey: null,
      dataReadAt: null,
      expiresAt: null,
    });

    const savedReportJob = await this.reportJobRepo.save(reportJob);

    return {
      id: savedReportJob.id,
      status: savedReportJob.status,
      format: savedReportJob.format,
    };
  }

  /**
   * Busca um pedido pelo ID e pelo usuário autenticado. É privado porque
   * serve como verificação compartilhada pelos métodos de status e download.
   * Retornar 404 nos dois casos não revela pedidos de outros usuários.
   */
  private async findOwned(userId: string, id: string): Promise<ReportJob> {
    const reportJob = await this.reportJobRepo.findOne({
      where: { id, userId },
    });

    if (!reportJob) {
      throw new NotFoundException('Relatório não encontrado.');
    }

    return reportJob;
  }

  /**
   * Retorna as informações que o cliente usa para acompanhar o processamento.
   * O status "expired" é calculado aqui; ele não é salvo no banco.
   */
  async status(userId: string, id: string) {
    const reportJob = await this.findOwned(userId, id);
    const isExpired =
      reportJob.expiresAt !== null && reportJob.expiresAt <= new Date();

    return {
      id: reportJob.id,
      format: reportJob.format,
      status: isExpired ? 'expired' : reportJob.status,
      dataReadAt: reportJob.dataReadAt,
      expiresAt: reportJob.expiresAt,
      // O endereço só fica disponível quando o arquivo está pronto e válido.
      downloadUrl:
        reportJob.status === 'completed' && !isExpired
          ? `/reports/${reportJob.id}/download`
          : null,
      message:
        reportJob.status === 'failed'
          ? 'Não foi possível gerar o relatório.'
          : null,
    };
  }

  /**
   * Verifica se o pedido pertence ao usuário e se o arquivo está disponível.
   * Retorna o caminho e o formato para o controller enviar o arquivo;
   * este método não faz o envio HTTP.
   */
  async download(userId: string, id: string) {
    const reportJob = await this.findOwned(userId, id);

    if (reportJob.expiresAt && reportJob.expiresAt <= new Date()) {
      throw new GoneException('Relatório expirado.');
    }

    if (reportJob.status !== 'completed') {
      throw new ConflictException('Relatório ainda não está disponível.');
    }

    const path = await this.reportStorageService.getFilePath(reportJob);
    return { path, format: reportJob.format };
  }
}
