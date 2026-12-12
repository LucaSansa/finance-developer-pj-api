import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MonthlyClosing } from 'src/apps/monthly-closing/entities/monthly-closing.entity';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { ReportWorker } from './report.worker';
import { ReportJob } from './entities/report.entity';
import { ReportGeneratorService } from './report-generator.service';
import { ReportStorageService } from './report-storage.service';

@Module({
  imports: [TypeOrmModule.forFeature([ReportJob, MonthlyClosing])],
  controllers: [ReportsController],
  providers: [
    ReportsService,
    ReportWorker,
    ReportGeneratorService,
    ReportStorageService,
  ],
  exports: [ReportWorker],
})
export class ReportsModule {}
