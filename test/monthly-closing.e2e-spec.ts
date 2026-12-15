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
      invoice: [{ value: 1000 }, { value: 500 }],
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
            invoice: [{ value: 2000 }],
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
