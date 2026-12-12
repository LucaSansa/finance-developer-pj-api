import { Injectable } from '@nestjs/common';
import { stringify } from 'csv-stringify/sync';
import { createWriteStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import PDFDocument from 'pdfkit';
import { MonthlyClosing } from 'src/apps/monthly-closing/entities/monthly-closing.entity';
import { DataSource } from 'typeorm';
import { ReportJob } from './entities/report.entity';
import { ReportStorageService } from './report-storage.service';

export class ClosingUnavailableError extends Error {}

/** Busca os dados do fechamento e os transforma em PDF ou CSV. */
@Injectable()
export class ReportGeneratorService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly reportStorageService: ReportStorageService,
  ) {}

  async generate(job: ReportJob): Promise<{
    storageKey: string;
    dataReadAt: Date;
  }> {
    const dataReadAt = new Date();
    const closing = await this.dataSource.transaction(
      'REPEATABLE READ',
      async (manager) =>
        manager.findOne(MonthlyClosing, {
          where: { id: job.closingId, userId: job.userId },
          relations: {
            operacionalPj: { invoice: true },
            personalExpense: { expenseType: true },
          },
        }),
    );

    if (!closing) {
      throw new ClosingUnavailableError('Fechamento indisponível.');
    }

    // O storage cria o nome e limpa o arquivo caso a geração falhe.
    const storageKey = await this.reportStorageService.save(
      job.format,
      job.id,
      async (path) => {
        if (job.format === 'csv') {
          await writeFile(path, this.csv(closing), {
            encoding: 'utf8',
            flag: 'wx',
            mode: 0o600,
          });
        } else {
          await this.pdf(closing, path, dataReadAt);
        }
      },
    );

    return { storageKey, dataReadAt };
  }

  // As entidades retornam valores em reais; os cálculos usam centavos.
  private cents(value: number): number {
    return Math.round(value * 100);
  }

  private money(cents: number): string {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(cents / 100);
  }

  private decimal(cents: number): string {
    const sign = cents < 0 ? '-' : '';
    const absolute = Math.abs(cents);
    return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
  }

  // Evita que planilhas interpretem textos informados pelo usuário como fórmulas.
  private safeText(value: string | null | undefined): string {
    const text = value ?? '';
    return /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
  }

  private csv(closing: MonthlyClosing): string {
    const rows: string[][] = [['tipo', 'categoria', 'descricao', 'valor']];
    const pj = closing.operacionalPj;

    for (const [index, invoice] of (pj?.invoice ?? []).entries()) {
      rows.push([
        'nota',
        '',
        `Nota ${index + 1}`,
        this.decimal(this.cents(invoice.value)),
      ]);
    }

    rows.push(
      [
        'custo_pj',
        'imposto',
        'Imposto das notas',
        this.decimal(this.cents(pj?.totalInvoiceTax ?? 0)),
      ],
      [
        'custo_pj',
        'taxa_conta',
        'Taxa da conta',
        this.decimal(this.cents(pj?.accountFee ?? 0)),
      ],
      [
        'custo_pj',
        'contribuicao',
        'Contribuição individual',
        this.decimal(this.cents(pj?.individualContribution ?? 0)),
      ],
    );

    for (const expense of closing.personalExpense ?? []) {
      rows.push([
        'despesa_pessoal',
        this.safeText(expense.expenseType.name),
        this.safeText(
          [expense.name, expense.description].filter(Boolean).join(' - '),
        ),
        this.decimal(this.cents(expense.value)),
      ]);
    }

    return stringify(rows, { delimiter: ';', record_delimiter: '\r\n' });
  }

  private async pdf(
    closing: MonthlyClosing,
    path: string,
    readAt: Date,
  ): Promise<void> {
    const pj = closing.operacionalPj;
    const revenue = this.cents(closing.amountCollected);
    const tax = this.cents(pj?.totalInvoiceTax ?? 0);
    const fee = this.cents(pj?.accountFee ?? 0);
    const contribution = this.cents(pj?.individualContribution ?? 0);
    const expenses = closing.personalExpense ?? [];
    const personal = expenses.reduce(
      (sum, item) => sum + this.cents(item.value),
      0,
    );
    const costs = tax + fee + contribution;
    const doc = new PDFDocument({ size: 'A4', margin: 44 });
    const finished = pipeline(
      doc,
      createWriteStream(path, { flags: 'wx', mode: 0o600 }),
    );

    try {
      const left = doc.page.margins.left;
      const width = doc.page.width - left - doc.page.margins.right;
      const bottom = () => doc.page.height - doc.page.margins.bottom;
      const navy = '#19324d';
      const text = '#263d53';
      const muted = '#5c6e7d';
      const accent = '#087f70';
      const pale = '#f1f6f7';
      const lineHeight = 14;
      const period = `${closing.closingDate.slice(5, 7)}/${closing.closingDate.slice(0, 4)}`;
      const readDate = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(readAt);

      const ensureSpace = (height: number) => {
        if (doc.y + height > bottom()) doc.addPage();
      };
      const section = (title: string, requiredHeight = 65) => {
        ensureSpace(requiredHeight);
        const y = doc.y;
        doc.font('Helvetica-Bold').fontSize(13).fillColor(navy);
        doc.text(title, left, y, { width });
        doc
          .moveTo(left, y + 22)
          .lineTo(left + width, y + 22)
          .lineWidth(0.7)
          .strokeColor('#dce6e9')
          .stroke();
        doc.y = y + 32;
      };
      const amountRow = (label: string, value: number, highlight = false) => {
        ensureSpace(30);
        const y = doc.y;
        if (highlight) {
          doc.roundedRect(left, y, width, 27, 4).fill(pale);
        }
        doc
          .font(highlight ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(10)
          .fillColor(highlight ? accent : text);
        doc.text(label, left + 10, y + 7, { width: width - 150 });
        doc.text(this.money(value), left + width - 140, y + 7, {
          width: 130,
          align: 'right',
          lineBreak: false,
        });
        doc.y = y + 30;
      };

      doc.rect(0, 0, doc.page.width, 138).fill(navy);
      doc.rect(left, 36, 34, 3).fill('#42d6bd');
      doc
        .font('Helvetica-Bold')
        .fontSize(20)
        .fillColor('#ffffff')
        .text('Relatório de fechamento', left, 49, { width });
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor('#dce9ef')
        .text(
          `Referência: ${period}   |   Status: ${closing.isClosing ? 'Concluído' : 'Aberto'}`,
          left,
          85,
          { width },
        )
        .text(`Dados lidos em: ${readDate} (horário de Brasília)`, left, 105, {
          width,
        });
      doc.y = 160;

      section('Notas');
      const invoices = pj?.invoice ?? [];
      if (invoices.length === 0) {
        doc.font('Helvetica').fontSize(10).fillColor(muted);
        doc.text('Nenhuma nota cadastrada.', left + 10, doc.y, { width });
        doc.moveDown();
      } else {
        invoices.forEach((invoice, index) =>
          amountRow(`Nota ${index + 1}`, this.cents(invoice.value)),
        );
      }

      doc.y += 14;
      section('Resumo', 185);
      amountRow('Faturamento', revenue);
      amountRow('Custos PJ', costs);
      amountRow('Despesas pessoais', personal);
      amountRow('Saldo final', revenue - costs - personal, true);
      doc.font('Helvetica').fontSize(9).fillColor(muted);
      doc.text(
        'Saldo final é uma visão de fluxo de caixa, não lucro contábil.',
        left + 10,
        doc.y + 3,
        { width: width - 20 },
      );

      doc.y += 22;
      section('Custos PJ', 130);
      amountRow('Imposto', tax);
      amountRow('Taxa da conta', fee);
      amountRow('Contribuição individual', contribution);

      doc.y += 14;
      section('Despesas pessoais', 90);
      if (expenses.length === 0) {
        doc.font('Helvetica').fontSize(10).fillColor(muted);
        doc.text('Nenhuma despesa pessoal cadastrada.', left + 10, doc.y, {
          width,
        });
      } else {
        const categoryWidth = 115;
        const valueWidth = 100;
        const descriptionWidth = width - categoryWidth - valueWidth;
        const padding = 8;

        const tableHeader = () => {
          const y = doc.y;
          doc.roundedRect(left, y, width, 27, 3).fill(navy);
          doc.font('Helvetica-Bold').fontSize(9).fillColor('#ffffff');
          doc.text('Categoria', left + padding, y + 8, {
            width: categoryWidth - padding * 2,
            lineBreak: false,
          });
          doc.text('Despesa', left + categoryWidth + padding, y + 8, {
            width: descriptionWidth - padding * 2,
            lineBreak: false,
          });
          doc.text('Valor', left + width - valueWidth, y + 8, {
            width: valueWidth - padding,
            align: 'right',
            lineBreak: false,
          });
          doc.y = y + 27;
        };

        const wrap = (value: string, maxWidth: number): string[] => {
          doc.font('Helvetica').fontSize(9);
          const lines: string[] = [];
          for (const paragraph of value.split('\n')) {
            let line = '';
            for (const word of paragraph.split(/\s+/).filter(Boolean)) {
              const next = line ? `${line} ${word}` : word;
              if (doc.widthOfString(next) <= maxWidth) {
                line = next;
                continue;
              }
              if (line) lines.push(line);
              line = '';
              for (const character of word) {
                if (line && doc.widthOfString(line + character) > maxWidth) {
                  lines.push(line);
                  line = '';
                }
                line += character;
              }
            }
            lines.push(line);
          }
          return lines;
        };

        tableHeader();
        for (const [index, expense] of expenses.entries()) {
          const categories = wrap(
            expense.expenseType.name,
            categoryWidth - padding * 2,
          );
          const descriptions = wrap(
            [expense.name, expense.description].filter(Boolean).join('\n'),
            descriptionWidth - padding * 2,
          );
          const lines = Math.max(categories.length, descriptions.length);
          let offset = 0;
          while (offset < lines) {
            if (doc.y + lineHeight + padding * 2 > bottom()) {
              doc.addPage();
              tableHeader();
            }
            const available = Math.floor(
              (bottom() - doc.y - padding * 2) / lineHeight,
            );
            const count = Math.min(lines - offset, available);
            const height = count * lineHeight + padding * 2;
            const y = doc.y;
            if (index % 2 === 0) {
              doc.rect(left, y, width, height).fill('#f5f8f9');
            }
            doc.font('Helvetica').fontSize(9).fillColor(text);
            for (let i = 0; i < count; i++) {
              const lineY = y + padding + i * lineHeight;
              if (categories[offset + i]) {
                doc.text(categories[offset + i], left + padding, lineY, {
                  lineBreak: false,
                });
              }
              if (descriptions[offset + i]) {
                doc.text(
                  descriptions[offset + i],
                  left + categoryWidth + padding,
                  lineY,
                  { lineBreak: false },
                );
              }
            }
            if (offset === 0) {
              doc.text(
                this.money(this.cents(expense.value)),
                left + width - valueWidth,
                y + padding,
                {
                  width: valueWidth - padding,
                  align: 'right',
                  lineBreak: false,
                },
              );
            }
            doc.y = y + height;
            offset += count;
          }
        }
      }
      doc.end();
      await finished;
    } catch (error) {
      doc.destroy();
      await finished.catch(() => undefined);
      throw error;
    }
  }
}
