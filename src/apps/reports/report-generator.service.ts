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
    const rows: string[][] = [
      ['tipo_linha', 'seção', 'categoria', 'descrição', 'valor'],
    ];
    const pj = closing.operacionalPj;
    const revenue = this.cents(closing.amountCollected);
    const tax = this.cents(pj?.totalInvoiceTax ?? 0);
    const fee = this.cents(pj?.accountFee ?? 0);
    const contribution = this.cents(pj?.individualContribution ?? 0);
    const costs = tax + fee + contribution;
    const expenses = closing.personalExpense ?? [];
    const personal = expenses.reduce(
      (sum, expense) => sum + this.cents(expense.value),
      0,
    );

    rows.push(
      ['resumo', 'Resumo', '', 'Faturamento', this.decimal(revenue)],
      ['resumo', 'Resumo', '', 'Custos PJ', this.decimal(costs)],
      ['resumo', 'Resumo', '', 'Despesas pessoais', this.decimal(personal)],
      [
        'resumo',
        'Resumo',
        '',
        'Saldo final',
        this.decimal(revenue - costs - personal),
      ],
    );

    for (const [index, invoice] of (pj?.invoice ?? []).entries()) {
      rows.push([
        'lançamento',
        'Notas',
        '',
        `Nota ${index + 1}`,
        this.decimal(this.cents(invoice.value)),
      ]);
    }

    rows.push(
      [
        'lançamento',
        'Custos PJ',
        'Imposto',
        'Imposto das notas',
        this.decimal(tax),
      ],
      [
        'lançamento',
        'Custos PJ',
        'Taxa da conta',
        'Taxa da conta',
        this.decimal(fee),
      ],
      [
        'lançamento',
        'Custos PJ',
        'Contribuição individual',
        'Contribuição individual',
        this.decimal(contribution),
      ],
      ['total', 'Custos PJ', '', 'Total custos PJ', this.decimal(costs)],
    );

    for (const expense of expenses) {
      rows.push([
        'lançamento',
        'Despesas pessoais',
        this.safeText(expense.expenseType.name),
        this.safeText(
          [expense.name, expense.description].filter(Boolean).join(' - '),
        ),
        this.decimal(this.cents(expense.value)),
      ]);
    }
    rows.push([
      'total',
      'Despesas pessoais',
      '',
      'Total despesas pessoais',
      this.decimal(personal),
    ]);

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
      const ink = '#252a2e';
      const text = '#3f474d';
      const muted = '#687178';
      const rule = '#d7dbde';
      const pale = '#f3f4f4';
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
        doc.font('Helvetica-Bold').fontSize(12).fillColor(ink);
        doc.text(title, left, y, { width });
        doc
          .moveTo(left, y + 20)
          .lineTo(left + width, y + 20)
          .lineWidth(0.6)
          .strokeColor(rule)
          .stroke();
        doc.y = y + 29;
      };
      const amountRow = (label: string, value: number, highlight = false) => {
        ensureSpace(30);
        const y = doc.y;
        doc
          .font(highlight ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(10)
          .fillColor(highlight ? ink : text);
        doc.text(label, left, y + 7, { width: width - 150 });
        doc.text(this.money(value), left + width - 140, y + 7, {
          width: 130,
          align: 'right',
          lineBreak: false,
        });
        doc
          .moveTo(left, y + 27)
          .lineTo(left + width, y + 27)
          .lineWidth(0.4)
          .strokeColor(rule)
          .stroke();
        doc.y = y + 30;
      };

      doc
        .moveTo(left, 34)
        .lineTo(left + width, 34)
        .lineWidth(1)
        .strokeColor(ink)
        .stroke();
      doc
        .font('Helvetica-Bold')
        .fontSize(19)
        .fillColor(ink)
        .text('Relatório de fechamento', left, 48, { width });
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor(text)
        .text(
          `Referência: ${period}   |   Status: ${closing.isClosing ? 'Concluído' : 'Aberto'}`,
          left,
          79,
          { width },
        )
        .fontSize(8)
        .fillColor(muted)
        .text(`Dados lidos em: ${readDate} (horário de Brasília)`, left, 96, {
          width,
        });
      doc.y = 124;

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

      doc.y += 22;
      section('Custos PJ', 155);
      amountRow('Imposto', tax);
      amountRow('Taxa da conta', fee);
      amountRow('Contribuição individual', contribution);
      amountRow('Total custos PJ', costs, true);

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
          doc.rect(left, y, width, 25).fill(pale);
          doc.font('Helvetica-Bold').fontSize(9).fillColor(ink);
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
          doc
            .moveTo(left, y + 25)
            .lineTo(left + width, y + 25)
            .lineWidth(0.7)
            .strokeColor(rule)
            .stroke();
          doc.y = y + 25;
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
            if (index % 2 === 1) {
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
      amountRow('Total despesas pessoais', personal, true);
      doc.end();
      await finished;
    } catch (error) {
      doc.destroy();
      await finished.catch(() => undefined);
      throw error;
    }
  }
}
