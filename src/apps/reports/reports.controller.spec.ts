const reportsServiceMock = {
  create: jest.fn(),
  status: jest.fn(),
  download: jest.fn(),
};

jest.mock('./reports.service', () => ({
  ReportsService: jest.fn().mockImplementation(() => reportsServiceMock),
}));

jest.mock('node:fs', () => ({
  createReadStream: jest.fn(),
}));

import { StreamableFile } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { createReadStream } from 'node:fs';

describe('ReportsController', () => {
  let controller: ReportsController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new ReportsController(reportsServiceMock as any);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('create', () => {
    it('should delegate to reports.create, set Location header and return job', async () => {
      const dto = { format: 'pdf' as const };
      const job = { id: 'report-1', status: 'queued', format: 'pdf' };
      reportsServiceMock.create.mockResolvedValue(job);

      const response = { setHeader: jest.fn() };

      const result = await controller.create(
        { id: 'user-1' },
        'closing-1',
        dto,
        response as any,
      );

      expect(reportsServiceMock.create).toHaveBeenCalledWith(
        'user-1',
        'closing-1',
        dto,
      );
      expect(response.setHeader).toHaveBeenCalledWith(
        'Location',
        '/reports/report-1',
      );
      expect(result).toEqual(job);
    });
  });

  describe('status', () => {
    it('should delegate to reports.status and return result', async () => {
      const expected = {
        id: 'report-1',
        format: 'pdf',
        status: 'queued',
        dataReadAt: null,
        expiresAt: null,
        downloadUrl: null,
        message: null,
      };
      reportsServiceMock.status.mockResolvedValue(expected);

      const result = await controller.status({ id: 'user-1' }, 'report-1');

      expect(reportsServiceMock.status).toHaveBeenCalledWith(
        'user-1',
        'report-1',
      );
      expect(result).toEqual(expected);
    });
  });

  describe('download', () => {
    it('should set headers, stream file and return StreamableFile', async () => {
      const fakeStream = { pipe: jest.fn() };
      (createReadStream as jest.Mock).mockReturnValue(fakeStream);
      reportsServiceMock.download.mockResolvedValue({
        path: '/tmp/report-1.pdf',
        format: 'pdf',
      });

      const response = { setHeader: jest.fn() };

      const result = await controller.download(
        { id: 'user-1' },
        'report-1',
        response as any,
      );

      expect(reportsServiceMock.download).toHaveBeenCalledWith(
        'user-1',
        'report-1',
      );
      expect(response.setHeader).toHaveBeenCalledWith(
        'Content-Type',
        'application/pdf',
      );
      expect(response.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        'attachment; filename="relatorio-report-1.pdf"',
      );
      expect(createReadStream).toHaveBeenCalledWith('/tmp/report-1.pdf');
      expect(result).toBeInstanceOf(StreamableFile);
    });

    it('should set csv content type for csv format', async () => {
      const fakeStream = { pipe: jest.fn() };
      (createReadStream as jest.Mock).mockReturnValue(fakeStream);
      reportsServiceMock.download.mockResolvedValue({
        path: '/tmp/report-1.csv',
        format: 'csv',
      });

      const response = { setHeader: jest.fn() };

      await controller.download({ id: 'user-1' }, 'report-1', response as any);

      expect(response.setHeader).toHaveBeenCalledWith(
        'Content-Type',
        'text/csv; charset=utf-8',
      );
      expect(response.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        'attachment; filename="relatorio-report-1.csv"',
      );
    });
  });
});
