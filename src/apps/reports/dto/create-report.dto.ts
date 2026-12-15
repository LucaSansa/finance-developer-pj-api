import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import type { ReportFormat } from '../entities/report.entity';

export class CreateReportDto {
  @ApiProperty({ enum: ['pdf', 'csv'], example: 'pdf' })
  @IsIn(['pdf', 'csv'])
  format: ReportFormat;
}
