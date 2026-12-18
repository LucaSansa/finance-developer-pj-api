import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { EmailService } from '../src/apps/email/email.service';

jest.mock('pdfkit', () => jest.fn());

describe('MonthlyClosing (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let loggerErrorSpy: jest.SpyInstance;
  let consoleLogSpy: jest.SpyInstance;

  const emailServiceMock = {
    sendEmailVerification: jest.fn().mockResolvedValue(undefined),
    sendPasswordReset: jest.fn().mockResolvedValue(undefined),
    sendEmailChangeConfirmation: jest.fn().mockResolvedValue(undefined),
  };

  const makeCreateUserDto = (
    overrides: Partial<{
      name: string;
      cnpj: string;
      email: string;
      password: string;
    }> = {},
  ) => ({
    name: 'User Test',
    cnpj: '70074043000105',
    email: 'test@test.com',
    password: 'Senha123!',
    ...overrides,
  });

  const makeMonthlyClosingDto = (overrides: Record<string, unknown> = {}) => ({
    closingDate: '2025-01-31',
    isClosing: false,
    taxPercentage: 10,
    operacionalPj: {
      accountFee: 50,
      individualContribution: 100,
      invoice: [
        {
          value: 1000,
          companyName: 'Empresa Um',
          cnpj: '11222333000181',
        },
        { value: 500, companyName: null, cnpj: null },
      ],
    },
    personalExpense: [],
    ...overrides,
  });

  const getVerificationTokenFromMock = (): string => {
    const lastCallIndex =
      emailServiceMock.sendEmailVerification.mock.calls.length - 1;
    const [, , verificationUrl] =
      emailServiceMock.sendEmailVerification.mock.calls[lastCallIndex];
    const token = new URL(verificationUrl).searchParams.get('token');

    expect(token).toEqual(expect.any(String));

    return token as string;
  };

  const registerVerifyAndLogin = async (
    overrides: Partial<{
      name: string;
      cnpj: string;
      email: string;
      password: string;
    }> = {},
  ) => {
    const dto = makeCreateUserDto(overrides);

    await request(app.getHttpServer()).post('/users').send(dto).expect(201);

    const verificationToken = getVerificationTokenFromMock();

    await request(app.getHttpServer())
      .post('/auth/verify-email')
      .send({ token: verificationToken })
      .expect(201);

    const loginResponse = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: dto.email, password: dto.password })
      .expect(201);

    return {
      dto,
      accessToken: loginResponse.body.access_token as string,
    };
  };

  const createExpenseType = async () => {
    const rows = await dataSource.query(
      `INSERT INTO "expense_type" ("name") VALUES ($1) RETURNING "id", "name";`,
      ['Alimentação'],
    );

    return rows[0] as { id: string; name: string };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(EmailService)
      .useValue(emailServiceMock)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();

    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    loggerErrorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();

    // Limpa todas as tabelas do domínio para isolar os testes.
    await dataSource.query(
      'TRUNCATE TABLE "user", "expense_type" RESTART IDENTITY CASCADE;',
    );
  });

  afterEach(() => {
    loggerErrorSpy.mockRestore();
    consoleLogSpy.mockRestore();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /monthly-closing', () => {
    it('should create monthly closing with operacional data and personal expense', async () => {
      const { accessToken } = await registerVerifyAndLogin();
      const expenseType = await createExpenseType();
      const dto = makeMonthlyClosingDto({
        personalExpense: [
          {
            name: 'Almoço',
            description: 'Reunião',
            value: 80,
            expenseTypeId: expenseType.id,
          },
        ],
      });

      const response = await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(dto)
        .expect(201);

      expect(response.body).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          closingDate: dto.closingDate,
          amountCollected: 1500,
          isClosing: false,
          operacionalPj: expect.objectContaining({
            accountFee: 50,
            individualContribution: 100,
            totalInvoiceTax: 150,
          }),
        }),
      );
      expect(response.body.operacionalPj.invoice).toHaveLength(2);
      expect(response.body.operacionalPj.invoice[0]).toEqual(
        expect.objectContaining({
          value: 1000,
          companyName: 'Empresa Um',
          cnpj: '11222333000181',
        }),
      );
      expect(response.body.operacionalPj.invoice[1]).toEqual(
        expect.objectContaining({
          value: 500,
          companyName: null,
          cnpj: null,
        }),
      );
      expect(response.body.personalExpense).toHaveLength(1);
      expect(response.body.personalExpense[0]).toEqual(
        expect.objectContaining({
          name: 'Almoço',
          value: 80,
          expenseTypeId: expenseType.id,
        }),
      );
    });

    it('should reject duplicate closing date for same user', async () => {
      const { accessToken } = await registerVerifyAndLogin();
      const dto = makeMonthlyClosingDto();

      await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(dto)
        .expect(201);

      const response = await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(dto)
        .expect(409);

      expect(response.body.message).toContain('já existe');
    });

    it('should reject creation when tax percentage is missing', async () => {
      const { accessToken } = await registerVerifyAndLogin();
      const dto = makeMonthlyClosingDto();
      delete (dto as Record<string, unknown>).taxPercentage;

      const response = await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(dto)
        .expect(409);

      expect(response.body.message).toContain('porcentagem');
    });

    it('should reject unauthenticated request', async () => {
      await request(app.getHttpServer())
        .post('/monthly-closing')
        .send(makeMonthlyClosingDto())
        .expect(401);
    });
  });

  describe('GET /monthly-closing/find-all', () => {
    it('should list monthly closings for authenticated user', async () => {
      const { accessToken } = await registerVerifyAndLogin();

      await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(makeMonthlyClosingDto({ closingDate: '2025-01-31' }))
        .expect(201);

      await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(makeMonthlyClosingDto({ closingDate: '2025-02-28' }))
        .expect(201);

      const response = await request(app.getHttpServer())
        .get('/monthly-closing/find-all')
        .set('Authorization', `Bearer ${accessToken}`)
        .query({ page: 1, limit: 10 })
        .expect(200);

      expect(response.body.data).toHaveLength(2);
      expect(response.body.pagination).toEqual(
        expect.objectContaining({
          currentPage: 1,
          limitPerPage: 10,
          totalItems: 2,
        }),
      );
      expect(response.body.data[0].closingDate).toBe('2025-02-28');
    });
  });

  describe('GET /monthly-closing/invoice-companies', () => {
    it('searches distinct companies by name or partial CNPJ only for the authenticated user', async () => {
      const owner = await registerVerifyAndLogin();
      const other = await registerVerifyAndLogin({
        cnpj: '77119191000130',
        email: 'other@test.com',
      });

      await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send(
          makeMonthlyClosingDto({
            operacionalPj: {
              invoice: [
                {
                  value: 100,
                  companyName: 'Empresa Um',
                  cnpj: '11222333000181',
                },
                {
                  value: 100,
                  companyName: 'Empresa Um',
                  cnpj: '11222333000181',
                },
                { value: 100, companyName: 'Empresa Sem CNPJ', cnpj: null },
                { value: 100, companyName: null, cnpj: '44555666000177' },
                { value: 100 },
              ],
            },
          }),
        )
        .expect(201);
      await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${other.accessToken}`)
        .send(
          makeMonthlyClosingDto({
            operacionalPj: {
              invoice: [
                {
                  value: 100,
                  companyName: 'Empresa Privada',
                  cnpj: '11222333000181',
                },
              ],
            },
          }),
        )
        .expect(201);

      const search = (q: string) =>
        request(app.getHttpServer())
          .get('/monthly-closing/invoice-companies')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .query({ q })
          .expect(200);

      const byName = await search('  eMpReSa  ');
      expect(byName.body).toEqual([
        { companyName: 'Empresa Sem CNPJ', cnpj: null },
        { companyName: 'Empresa Um', cnpj: '11222333000181' },
      ]);
      const byCnpj = await search('222.333');
      expect(byCnpj.body).toEqual([
        { companyName: 'Empresa Um', cnpj: '11222333000181' },
      ]);
      const withoutName = await search('555666');
      expect(withoutName.body).toEqual([
        { companyName: null, cnpj: '44555666000177' },
      ]);
      expect((await search('nao existe')).body).toEqual([]);
    });

    it('does not return invoices or parents that were soft deleted', async () => {
      const { accessToken } = await registerVerifyAndLogin();
      const createClosing = async (date: string, companyName: string) =>
        request(app.getHttpServer())
          .post('/monthly-closing')
          .set('Authorization', `Bearer ${accessToken}`)
          .send(
            makeMonthlyClosingDto({
              closingDate: date,
              operacionalPj: { invoice: [{ value: 100, companyName }] },
            }),
          )
          .expect(201);

      const invoiceClosing = await createClosing(
        '2025-01-31',
        'Empresa Antiga',
      );
      await request(app.getHttpServer())
        .patch(`/monthly-closing/${invoiceClosing.body.id}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          taxPercentage: 10,
          operacionalPj: {
            invoice: [{ value: 100, companyName: 'Empresa Atual' }],
          },
        })
        .expect(200);
      const deletedClosing = await createClosing(
        '2025-02-28',
        'Empresa Excluida',
      );
      await dataSource.query(
        'UPDATE "monthly_closing" SET "deleted_at" = now() WHERE "id" = $1',
        [deletedClosing.body.id],
      );
      const deletedPj = await createClosing(
        '2025-03-31',
        'Empresa PJ Excluida',
      );
      await dataSource.query(
        'UPDATE "operacional_pj" SET "deleted_at" = now() WHERE "monthlyClosingId" = $1',
        [deletedPj.body.id],
      );

      const response = await request(app.getHttpServer())
        .get('/monthly-closing/invoice-companies')
        .set('Authorization', `Bearer ${accessToken}`)
        .query({ q: 'empresa' })
        .expect(200);
      expect(response.body).toEqual([
        { companyName: 'Empresa Atual', cnpj: null },
      ]);
    });

    it('treats SQL wildcards as literal characters and limits results to 20', async () => {
      const { accessToken } = await registerVerifyAndLogin();
      const invoices = Array.from({ length: 21 }, (_, index) => ({
        value: 100,
        companyName: `Empresa ${String(index).padStart(2, '0')}`,
      }));
      invoices.push({ value: 100, companyName: 'Empresa 100%_!' });

      await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(makeMonthlyClosingDto({ operacionalPj: { invoice: invoices } }))
        .expect(201);

      const search = (q: string) =>
        request(app.getHttpServer())
          .get('/monthly-closing/invoice-companies')
          .set('Authorization', `Bearer ${accessToken}`)
          .query({ q })
          .expect(200);
      const all = await search('Empresa');
      expect(all.body).toHaveLength(20);
      expect((await search('%_!')).body).toEqual([
        { companyName: 'Empresa 100%_!', cnpj: null },
      ]);
      expect((await search('_')).body).toEqual([
        { companyName: 'Empresa 100%_!', cnpj: null },
      ]);
    });

    it('requires authentication and a non-empty search string', async () => {
      await request(app.getHttpServer())
        .get('/monthly-closing/invoice-companies')
        .query({ q: 'empresa' })
        .expect(401);
      const { accessToken } = await registerVerifyAndLogin();
      for (const q of [undefined, '   ', 'x'.repeat(101)]) {
        await request(app.getHttpServer())
          .get('/monthly-closing/invoice-companies')
          .set('Authorization', `Bearer ${accessToken}`)
          .query(q === undefined ? {} : { q })
          .expect(400);
      }
    });
  });

  describe('GET /monthly-closing/find-one', () => {
    it('should return monthly closing by id', async () => {
      const { accessToken } = await registerVerifyAndLogin();
      const createResponse = await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(makeMonthlyClosingDto())
        .expect(201);

      const closingId = createResponse.body.id;

      const response = await request(app.getHttpServer())
        .get('/monthly-closing/find-one')
        .query({ id: closingId })
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(response.body).toEqual(
        expect.objectContaining({
          id: closingId,
          closingDate: '2025-01-31',
          amountCollected: 1500,
        }),
      );
      expect(response.body.operacionalPj.invoice).toHaveLength(2);
      expect(response.body.operacionalPj.invoice).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            value: 1000,
            companyName: 'Empresa Um',
            cnpj: '11222333000181',
          }),
          expect.objectContaining({
            value: 500,
            companyName: null,
            cnpj: null,
          }),
        ]),
      );
    });

    it('should return 404 when monthly closing is not found', async () => {
      const { accessToken } = await registerVerifyAndLogin();

      const response = await request(app.getHttpServer())
        .get('/monthly-closing/find-one')
        .query({ id: '8e53b09f-70cf-4d38-8fd2-5f8059d3f6d1' })
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(404);

      expect(response.body.message).toContain('não encontrado');
    });
  });

  describe('PATCH /monthly-closing/:id', () => {
    it('should update monthly closing', async () => {
      const { accessToken } = await registerVerifyAndLogin();
      const createResponse = await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(makeMonthlyClosingDto())
        .expect(201);

      const closingId = createResponse.body.id;

      const response = await request(app.getHttpServer())
        .patch(`/monthly-closing/${closingId}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          closingDate: '2025-03-31',
          isClosing: true,
          taxPercentage: 8,
          operacionalPj: {
            accountFee: 70,
            individualContribution: 120,
            invoice: [
              {
                value: 2000,
                companyName: 'Empresa Atualizada',
                cnpj: '11222333000181',
              },
            ],
          },
          personalExpense: [],
        })
        .expect(200);

      expect(response.body).toEqual(
        expect.objectContaining({
          id: closingId,
          closingDate: '2025-03-31',
          isClosing: true,
          amountCollected: 2000,
        }),
      );
      expect(response.body.operacionalPj).toEqual(
        expect.objectContaining({
          accountFee: 70,
          individualContribution: 120,
          totalInvoiceTax: 160,
        }),
      );
      expect(response.body.operacionalPj.invoice[0]).toEqual(
        expect.objectContaining({
          value: 2000,
          companyName: 'Empresa Atualizada',
          cnpj: '11222333000181',
        }),
      );
    });
  });

  describe('DELETE /monthly-closing/:id', () => {
    it('should delete monthly closing', async () => {
      const { accessToken } = await registerVerifyAndLogin();
      const createResponse = await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(makeMonthlyClosingDto())
        .expect(201);

      const closingId = createResponse.body.id;

      await request(app.getHttpServer())
        .delete(`/monthly-closing/${closingId}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      const response = await request(app.getHttpServer())
        .get('/monthly-closing/find-one')
        .query({ id: closingId })
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(404);

      expect(response.body.message).toContain('não encontrado');
    });

    it('should not delete monthly closing from another user', async () => {
      const owner = await registerVerifyAndLogin({
        cnpj: '70074043000105',
        email: 'owner@test.com',
      });
      const otherUser = await registerVerifyAndLogin({
        cnpj: '77119191000130',
        email: 'other@test.com',
      });

      const createResponse = await request(app.getHttpServer())
        .post('/monthly-closing')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send(makeMonthlyClosingDto())
        .expect(201);

      const closingId = createResponse.body.id;

      await request(app.getHttpServer())
        .delete(`/monthly-closing/${closingId}`)
        .set('Authorization', `Bearer ${otherUser.accessToken}`)
        .expect(404);

      // Garante que o fechamento do dono não foi apagado.
      const rows = await dataSource.query(
        'SELECT "deleted_at" FROM "monthly_closing" WHERE id = $1',
        [closingId],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].deleted_at).toBeNull();
    });
  });
});
