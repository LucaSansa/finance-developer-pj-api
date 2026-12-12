import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ReportsService } from './reports.service';
import { ReportJob } from './entities/report.entity';
import { MonthlyClosing } from 'src/apps/monthly-closing/entities/monthly-closing.entity';
import { ReportStorageService } from './report-storage.service';
import { CreateReportDto } from './dto/create-report.dto';

describe('ReportsService', () => {
  let service: ReportsService;

  const reportJobRepoMock = {
    create: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
  };

  const monthlyClosingRepoMock = {
    findOne: jest.fn(),
  };

  const reportStorageServiceMock = {
    getFilePath: jest.fn(),
  };

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        {
          provide: getRepositoryToken(ReportJob),
          useValue: reportJobRepoMock,
        },
        {
          provide: getRepositoryToken(MonthlyClosing),
          useValue: monthlyClosingRepoMock,
        },
        {
          provide: ReportStorageService,
          useValue: reportStorageServiceMock,
        },
      ],
    }).compile();

    service = module.get(ReportsService);
  });

  beforeEach(() => {
    jest.resetAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should throw NotFoundException when monthly closing is not found', async () => {
      monthlyClosingRepoMock.findOne.mockResolvedValue(null);

      await expect(
        service.create('user-1', 'closing-1', { format: 'pdf' }),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.create('user-1', 'closing-1', { format: 'pdf' }),
      ).rejects.toThrow('Fechamento não encontrado.');
      expect(monthlyClosingRepoMock.findOne).toHaveBeenCalledWith({
        where: { id: 'closing-1', userId: 'user-1' },
      });
      expect(reportJobRepoMock.create).not.toHaveBeenCalled();
      expect(reportJobRepoMock.save).not.toHaveBeenCalled();
    });

    it('should create report job and return mapped result when monthly closing exists', async () => {
      const now = new Date('2025-06-15T12:00:00.000Z');
      jest.useFakeTimers().setSystemTime(now);

      monthlyClosingRepoMock.findOne.mockResolvedValue({
        id: 'closing-1',
        userId: 'user-1',
      });
      const createdJob = {
        userId: 'user-1',
        closingId: 'closing-1',
        format: 'pdf' as const,
        status: 'queued' as const,
        attempts: 0,
        nextPublishAt: now,
        lastPublishedAt: null,
        storageKey: null,
        dataReadAt: null,
        expiresAt: null,
      };
      reportJobRepoMock.create.mockReturnValue(createdJob);
      reportJobRepoMock.save.mockResolvedValue({
        ...createdJob,
        id: 'report-1',
      });

      const dto: CreateReportDto = { format: 'pdf' };
      const result = await service.create('user-1', 'closing-1', dto);

      expect(monthlyClosingRepoMock.findOne).toHaveBeenCalledWith({
        where: { id: 'closing-1', userId: 'user-1' },
      });
      expect(reportJobRepoMock.create).toHaveBeenCalledWith({
        userId: 'user-1',
        closingId: 'closing-1',
        format: 'pdf',
        status: 'queued',
        attempts: 0,
        nextPublishAt: now,
        lastPublishedAt: null,
        storageKey: null,
        dataReadAt: null,
        expiresAt: null,
      });
      expect(reportJobRepoMock.save).toHaveBeenCalledWith(createdJob);
      expect(result).toEqual({
        id: 'report-1',
        status: 'queued',
        format: 'pdf',
      });
    });
  });

  describe('status', () => {
    it('should throw NotFoundException when report is not found', async () => {
      reportJobRepoMock.findOne.mockResolvedValue(null);

      await expect(service.status('user-1', 'report-1')).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.status('user-1', 'report-1')).rejects.toThrow(
        'Relatório não encontrado.',
      );
      expect(reportJobRepoMock.findOne).toHaveBeenCalledWith({
        where: { id: 'report-1', userId: 'user-1' },
      });
    });

    it('should return status with downloadUrl and null message when completed and not expired', async () => {
      const now = new Date('2025-06-15T12:00:00.000Z');
      jest.useFakeTimers().setSystemTime(now);

      reportJobRepoMock.findOne.mockResolvedValue({
        id: 'report-1',
        format: 'pdf',
        status: 'completed',
        dataReadAt: now,
        expiresAt: new Date('2025-06-16T12:00:00.000Z'),
      });

      const result = await service.status('user-1', 'report-1');

      expect(result).toEqual({
        id: 'report-1',
        format: 'pdf',
        status: 'completed',
        dataReadAt: now,
        expiresAt: new Date('2025-06-16T12:00:00.000Z'),
        downloadUrl: '/reports/report-1/download',
        message: null,
      });
    });

    it('should return expired status and null downloadUrl when expiresAt is in the past', async () => {
      const now = new Date('2025-06-15T12:00:00.000Z');
      jest.useFakeTimers().setSystemTime(now);

      reportJobRepoMock.findOne.mockResolvedValue({
        id: 'report-1',
        format: 'csv',
        status: 'completed',
        dataReadAt: now,
        expiresAt: new Date('2025-06-14T12:00:00.000Z'),
      });

      const result = await service.status('user-1', 'report-1');

      expect(result.status).toBe('expired');
      expect(result.downloadUrl).toBeNull();
    });

    it('should return message when status is failed', async () => {
      reportJobRepoMock.findOne.mockResolvedValue({
        id: 'report-1',
        format: 'pdf',
        status: 'failed',
        dataReadAt: null,
        expiresAt: null,
      });

      const result = await service.status('user-1', 'report-1');

      expect(result.status).toBe('failed');
      expect(result.message).toBe('Não foi possível gerar o relatório.');
      expect(result.downloadUrl).toBeNull();
    });

    it('should return null downloadUrl and null message when status is queued', async () => {
      reportJobRepoMock.findOne.mockResolvedValue({
        id: 'report-1',
        format: 'pdf',
        status: 'queued',
        dataReadAt: null,
        expiresAt: null,
      });

      const result = await service.status('user-1', 'report-1');

      expect(result.downloadUrl).toBeNull();
      expect(result.message).toBeNull();
    });
  });

  describe('download', () => {
    it('should throw NotFoundException when report is not found', async () => {
      reportJobRepoMock.findOne.mockResolvedValue(null);

      await expect(service.download('user-1', 'report-1')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw GoneException when report is expired', async () => {
      const now = new Date('2025-06-15T12:00:00.000Z');
      jest.useFakeTimers().setSystemTime(now);

      reportJobRepoMock.findOne.mockResolvedValue({
        id: 'report-1',
        format: 'pdf',
        status: 'completed',
        expiresAt: new Date('2025-06-14T12:00:00.000Z'),
        storageKey: 'key.pdf',
      });

      await expect(service.download('user-1', 'report-1')).rejects.toThrow(
        GoneException,
      );
      await expect(service.download('user-1', 'report-1')).rejects.toThrow(
        'Relatório expirado.',
      );
      expect(reportStorageServiceMock.getFilePath).not.toHaveBeenCalled();
    });

    it('should throw ConflictException when report is not completed', async () => {
      reportJobRepoMock.findOne.mockResolvedValue({
        id: 'report-1',
        format: 'pdf',
        status: 'queued',
        expiresAt: null,
        storageKey: null,
      });

      await expect(service.download('user-1', 'report-1')).rejects.toThrow(
        ConflictException,
      );
      await expect(service.download('user-1', 'report-1')).rejects.toThrow(
        'Relatório ainda não está disponível.',
      );
      expect(reportStorageServiceMock.getFilePath).not.toHaveBeenCalled();
    });

    it('should return path and format when report is completed and not expired', async () => {
      const now = new Date('2025-06-15T12:00:00.000Z');
      jest.useFakeTimers().setSystemTime(now);

      const reportJob = {
        id: 'report-1',
        format: 'csv',
        status: 'completed',
        expiresAt: new Date('2025-06-16T12:00:00.000Z'),
        storageKey: 'file.csv',
      };
      reportJobRepoMock.findOne.mockResolvedValue(reportJob);
      reportStorageServiceMock.getFilePath.mockResolvedValue('/tmp/file.csv');

      const result = await service.download('user-1', 'report-1');

      expect(reportStorageServiceMock.getFilePath).toHaveBeenCalledWith(
        reportJob,
      );
      expect(result).toEqual({ path: '/tmp/file.csv', format: 'csv' });
    });
  });
});
