import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { execFileSync } from 'node:child_process';
import {
  access,
  mkdtemp,
  readFile,
  readdir,
  rmdir,
  unlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Invoice } from '../invoice/entities/invoice.entity';
import { MonthlyClosing } from '../monthly-closing/entities/monthly-closing.entity';
import { OperacionalPj } from '../operacional-pj/entities/operacional-pj.entity';
import { ExpenseType } from '../personal-expenses/entities/expense-type.entity';
import { PersonalExpense } from '../personal-expenses/entities/personal-expense.entity';
import { ReportJob } from './entities/report.entity';
import { ReportGeneratorService } from './report-generator.service';
import { ReportStorageService } from './report-storage.service';

jest.mock('pdfkit', () => jest.fn());

describe('Geração e armazenamento de relatórios', () => {
  let generator: ReportGeneratorService;
  let storage: ReportStorageService;
  let directory: string;
  let originalDirectory: string | undefined;

  const jobs = { findOne: jest.fn() };
  const dataSource = { transaction: jest.fn() };

  const generatePdf = (closing: MonthlyClosing) => {
    const script = `
      const { readFileSync } = require('node:fs');
      const { join } = require('node:path');
      const PDFDocument = require('pdfkit');
      const { ReportGeneratorService } = require('./src/apps/reports/report-generator.service');
      const closing = JSON.parse(readFileSync(0, 'utf8'));
      const content = [];
      let pageCount = 0;
      const originalText = PDFDocument.prototype.text;
      const originalAddPage = PDFDocument.prototype.addPage;
      PDFDocument.prototype.text = function (value, ...args) {
        content.push(value);
        return originalText.call(this, value, ...args);
      };
      PDFDocument.prototype.addPage = function (...args) {
        pageCount++;
        return originalAddPage.apply(this, args);
      };
      const source = { transaction: async (_isolation, read) => read({ findOne: async () => closing }) };
      const storage = {
        save: async (_format, _id, write) => {
          await write(join(process.env.PDF_TEST_DIR, 'report.pdf'));
          return 'report.pdf';
        },
      };
      new ReportGeneratorService(source, storage)
        .generate({ id: 'report-id', userId: 'user-id', closingId: 'closing-id', format: 'pdf' })
        .then((result) => process.stdout.write(JSON.stringify({ content, pageCount, readAt: result.dataReadAt })))
        .catch((error) => { console.error(error); process.exitCode = 1; });
    `;
    const output = execFileSync(
      process.execPath,
      [
        '-r',
        'ts-node/register/transpile-only',
        '-r',
        'tsconfig-paths/register',
        '-e',
        script,
      ],
      {
        input: JSON.stringify(closing),
        encoding: 'utf8',
        env: { ...process.env, PDF_TEST_DIR: directory },
      },
    );
    return JSON.parse(output) as {
      content: string[];
      pageCount: number;
      readAt: string;
    };
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        ReportGeneratorService,
        ReportStorageService,
        { provide: getRepositoryToken(ReportJob), useValue: jobs },
        { provide: getDataSourceToken(), useValue: dataSource },
      ],
    }).compile();
    generator = module.get(ReportGeneratorService);
    storage = module.get(ReportStorageService);
  });

  beforeEach(async () => {
    jest.resetAllMocks();
    directory = await mkdtemp(join(tmpdir(), 'report-worker-test-'));
    originalDirectory = process.env.REPORTS_DIR;
    process.env.REPORTS_DIR = directory;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    if (originalDirectory === undefined) {
      delete process.env.REPORTS_DIR;
    } else {
      process.env.REPORTS_DIR = originalDirectory;
    }

    for (const name of await readdir(directory)) {
      await unlink(join(directory, name));
    }
    await rmdir(directory);
  });

  it('gera CSV com valores em centavos e proteção para textos de planilha', async () => {
    const closing = Object.assign(new MonthlyClosing(), {
      amountCollected: 100,
      operacionalPj: Object.assign(new OperacionalPj(), {
        invoice: [Object.assign(new Invoice(), { value: 100 })],
        totalInvoiceTax: 6,
        accountFee: 1.5,
        individualContribution: 0,
      }),
      personalExpense: [
        Object.assign(new PersonalExpense(), {
          name: '=2+2',
          description: 'compra; teste',
          value: 10.25,
          expenseType: Object.assign(new ExpenseType(), {
            name: 'Alimentação',
          }),
        }),
      ],
    });

    const findOne = jest.fn().mockResolvedValue(closing);
    dataSource.transaction.mockImplementation(
      async (
        _isolation: string,
        read: (manager: { findOne: typeof findOne }) => Promise<MonthlyClosing>,
      ) => read({ findOne }),
    );
    const job = Object.assign(new ReportJob(), {
      id: 'report-id',
      userId: 'user-id',
      closingId: 'closing-id',
      format: 'csv' as const,
    });

    const result = await generator.generate(job);
    const csv = await readFile(join(directory, result.storageKey), 'utf8');

    expect(csv).toContain('tipo_linha;seção;categoria;descrição;valor');
    expect(csv).toContain('resumo;Resumo;;Faturamento;100.00');
    expect(csv).toContain('resumo;Resumo;;Saldo final;82.25');
    expect(csv).toContain('lançamento;Notas;;Nota 1;100.00');
    expect(csv).toContain(
      'lançamento;Custos PJ;Imposto;Imposto das notas;6.00',
    );
    expect(csv).toContain('total;Custos PJ;;Total custos PJ;7.50');
    expect(csv).toContain(
      'lançamento;Despesas pessoais;Alimentação;"\'=2+2 - compra; teste";10.25',
    );
    expect(csv).toContain(
      'total;Despesas pessoais;;Total despesas pessoais;10.25',
    );
    expect(findOne).toHaveBeenCalledWith(
      MonthlyClosing,
      expect.objectContaining({
        where: { id: 'closing-id', userId: 'user-id' },
      }),
    );
  });

  it('gera PDF com datas brasileiras, notas antes do resumo e despesas em tabela', async () => {
    const closing = Object.assign(new MonthlyClosing(), {
      closingDate: '2025-01-31',
      amountCollected: 100,
      isClosing: true,
      operacionalPj: Object.assign(new OperacionalPj(), {
        invoice: [Object.assign(new Invoice(), { value: 100 })],
        totalInvoiceTax: 6,
        accountFee: 1.5,
        individualContribution: 0,
      }),
      personalExpense: [
        Object.assign(new PersonalExpense(), {
          name: 'Almoço',
          description: 'Refeição',
          value: 10.25,
          expenseType: Object.assign(new ExpenseType(), {
            name: 'Alimentação',
          }),
        }),
      ],
    });
    const { content, readAt } = generatePdf(closing);
    const readDate = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(readAt));

    expect(
      (await readFile(join(directory, 'report.pdf'))).subarray(0, 5).toString(),
    ).toBe('%PDF-');
    expect(content).toContain('Referência: 01/2025   |   Status: Concluído');
    expect(content).toContain(
      `Dados lidos em: ${readDate} (horário de Brasília)`,
    );
    expect(content[content.indexOf('Total custos PJ') + 1]).toBe(
      'R$\u00a07,50',
    );
    expect(content[content.indexOf('Total despesas pessoais') + 1]).toBe(
      'R$\u00a010,25',
    );
    expect(content.indexOf('Notas')).toBeLessThan(content.indexOf('Resumo'));
    expect(content).not.toContain(
      'Saldo final é uma visão de fluxo de caixa, não lucro contábil.',
    );
    expect(content).not.toContain('Após custos PJ');
    expect(content.join(' ')).not.toContain('Alíquota efetiva');
    expect(content).toEqual(
      expect.arrayContaining([
        'Categoria',
        'Despesa',
        'Valor',
        'Alimentação',
        'Almoço',
        'Refeição',
      ]),
    );
  });

  it('continua despesas longas em novas páginas sem perder o texto', () => {
    const description = `${'detalhe '.repeat(4000)}FIMDASECAO`;
    const closing = Object.assign(new MonthlyClosing(), {
      closingDate: '2025-12-01',
      amountCollected: 0,
      isClosing: false,
      personalExpense: [
        Object.assign(new PersonalExpense(), {
          name: 'Despesa longa',
          description,
          value: 1,
          expenseType: Object.assign(new ExpenseType(), { name: 'Outros' }),
        }),
      ],
    });
    const { content, pageCount } = generatePdf(closing);

    expect(pageCount).toBeGreaterThan(1);
    expect(
      content.filter((value) => value === 'Categoria').length,
    ).toBeGreaterThan(1);
    expect(content.join(' ')).toContain('FIMDASECAO');
    expect(content.join(' ').match(/detalhe/g)).toHaveLength(4000);
  });

  it('remove arquivos expirados e órfãos antigos, preservando arquivos válidos', async () => {
    const expired = '11111111-1111-4111-8111-111111111111.pdf';
    const orphan = '22222222-2222-4222-8222-222222222222.csv';
    const recent = '33333333-3333-4333-8333-333333333333.pdf';
    const valid = '44444444-4444-4444-8444-444444444444.pdf';
    const unrelated = 'outro-arquivo.txt';

    for (const name of [expired, orphan, recent, valid, unrelated]) {
      await writeFile(join(directory, name), 'teste');
    }
    const old = new Date(Date.now() - 49 * 60 * 60_000);
    await utimes(join(directory, orphan), old, old);

    jobs.findOne.mockImplementation(
      ({ where }: { where: { storageKey: string } }) => {
        if (where.storageKey === expired) {
          return Promise.resolve({ expiresAt: new Date(Date.now() - 1000) });
        }
        if (where.storageKey === valid) {
          return Promise.resolve({ expiresAt: new Date(Date.now() + 1000) });
        }
        return Promise.resolve(null);
      },
    );

    await storage.cleanupFiles();

    await expect(access(join(directory, expired))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(access(join(directory, orphan))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(access(join(directory, recent))).resolves.toBeUndefined();
    await expect(access(join(directory, valid))).resolves.toBeUndefined();
    await expect(access(join(directory, unrelated))).resolves.toBeUndefined();
  });

  it('remove um arquivo incompleto quando a escrita falha', async () => {
    let path = '';

    await expect(
      storage.save('csv', 'report-id', async (filePath) => {
        path = filePath;
        await writeFile(filePath, 'incompleto');
        throw new Error('Falha de escrita');
      }),
    ).rejects.toThrow('Falha de escrita');

    await expect(access(path)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
