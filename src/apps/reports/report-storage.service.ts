import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { Repository } from 'typeorm';
import { ReportFormat, ReportJob } from './entities/report.entity';

/**
 * Cuida dos arquivos privados de relatórios: onde salvar, como localizar
 * para download e quando remover arquivos antigos.
 */
@Injectable()
export class ReportStorageService {
  private readonly logger = new Logger(ReportStorageService.name);
  private cleaning = false;

  constructor(
    @InjectRepository(ReportJob)
    private readonly reportJobRepo: Repository<ReportJob>,
  ) {}

  private getDirectory(): string {
    const directory = process.env.REPORTS_DIR;
    if (!directory) throw new Error('REPORTS_DIR não configurado.');
    return directory;
  }

  async prepareDirectory(): Promise<void> {
    await mkdir(this.getDirectory(), { recursive: true, mode: 0o700 });
  }

  /**
   * Gera um nome único e pede ao gerador para escrever nesse caminho.
   * Se a escrita falhar, tenta remover o arquivo incompleto.
   */
  async save(
    format: ReportFormat,
    jobId: string,
    write: (path: string) => Promise<void>,
  ): Promise<string> {
    const storageKey = `${randomUUID()}.${format}`;
    const path = join(this.getDirectory(), storageKey);

    try {
      await write(path);
    } catch (error) {
      try {
        await unlink(path);
      } catch (cleanupError) {
        if ((cleanupError as NodeJS.ErrnoException).code !== 'ENOENT') {
          this.logger.error(
            `Falha ao remover arquivo incompleto ${jobId}`,
            cleanupError,
          );
        }
      }
      throw error;
    }

    return storageKey;
  }

  /** Verifica o arquivo antes de o controller iniciar o download. */
  async getFilePath(job: ReportJob): Promise<string> {
    if (
      !job.storageKey ||
      !/^[0-9a-f-]{36}\.(pdf|csv)$/i.test(job.storageKey)
    ) {
      this.logger.error(`Chave inválida para o relatório ${job.id}`);
      throw new InternalServerErrorException('Arquivo indisponível.');
    }

    const path = join(this.getDirectory(), job.storageKey);

    try {
      if (!(await stat(path)).isFile()) throw new Error('Não é um arquivo.');
    } catch (error) {
      this.logger.error(
        `Arquivo indisponível para o relatório ${job.id}`,
        error,
      );
      throw new InternalServerErrorException('Arquivo indisponível.');
    }

    return path;
  }

  /** Remove arquivos expirados e órfãos com mais de 48 horas. */
  async cleanupFiles(): Promise<void> {
    if (this.cleaning) return;
    this.cleaning = true;

    try {
      const directory = this.getDirectory();
      const entries = await readdir(directory, { withFileTypes: true });

      for (const entry of entries) {
        if (
          !entry.isFile() ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|csv)$/i.test(
            entry.name,
          )
        ) {
          continue;
        }

        const path = join(directory, entry.name);
        try {
          const reportJob = await this.reportJobRepo.findOne({
            where: { storageKey: entry.name },
          });
          const expired =
            reportJob?.expiresAt != null && reportJob.expiresAt <= new Date();
          // A espera protege arquivos de uma geração ainda em andamento.
          const orphan =
            !reportJob &&
            (await stat(path)).mtimeMs <= Date.now() - 48 * 60 * 60_000;

          if (expired || orphan) {
            await unlink(path);
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            this.logger.error('Falha ao limpar arquivo de relatório.', error);
          }
        }
      }
    } finally {
      this.cleaning = false;
    }
  }
}
