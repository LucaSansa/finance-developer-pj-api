import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { createReadStream } from 'node:fs';
import { CurrentUser } from 'src/apps/auth/decorators/user.decorator';
import { JwtAuthGuard } from 'src/apps/auth/guards/jwt-auth.guard';
import { CreateReportDto } from './dto/create-report.dto';
import { ReportsService } from './reports.service';

@ApiTags('Reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post('monthly-closing/:id/reports')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Solicita relatório do fechamento' })
  async create(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) closingId: string,
    @Body() dto: CreateReportDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const job = await this.reports.create(user.id, closingId, dto);

    response.setHeader('Location', `/reports/${job.id}`);
    return job;
  }

  @Get('reports/:id')
  @ApiOperation({ summary: 'Consulta status do relatório' })
  status(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.reports.status(user.id, id);
  }

  /**
   * Solicita ao service a verificação de acesso e disponibilidade e,
   * se estiver tudo certo, envia o arquivo ao cliente.
   */
  @Get('reports/:id/download')
  // Evita armazenamento da resposta em caches e impede a detecção automática do tipo.
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ summary: 'Baixa o relatório pronto' })
  async download(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const file = await this.reports.download(user.id, id);
    // Informa ao cliente se o conteúdo é PDF ou CSV.
    response.setHeader(
      'Content-Type',
      file.format === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8',
    );
    // attachment sugere que o navegador baixe o arquivo com este nome.
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="relatorio-${id}.${file.format}"`,
    );
    // Envia o arquivo por stream, sem precisar carregá-lo inteiro em memória.
    return new StreamableFile(createReadStream(file.path));
  }
}
