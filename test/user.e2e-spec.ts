import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { EmailService } from '../src/apps/email/email.service';

jest.mock('pdfkit', () => jest.fn());

describe('User (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let loggerErrorSpy: jest.SpyInstance;

  // Mock do serviço de e-mail para não enviar e-mail real durante os testes.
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

  const getVerificationTokenFromMock = (): string => {
    const lastCallIndex =
      emailServiceMock.sendEmailVerification.mock.calls.length - 1;
    const [email, name, verificationUrl] =
      emailServiceMock.sendEmailVerification.mock.calls[lastCallIndex];

    expect(email).toEqual(expect.any(String));
    expect(name).toEqual(expect.any(String));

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
      loginResponseBody: loginResponse.body,
    };
  };

  beforeAll(async () => {
    // 1) Sobe um módulo de teste com o AppModule real.
    //    Isso conecta no banco de teste definido no .env.test.
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      // 2) Substitui o EmailService real pelo mock.
      .overrideProvider(EmailService)
      .useValue(emailServiceMock)
      .compile();

    // 3) Cria a aplicação Nest (como no main.ts, mas sem listen/swagger).
    app = moduleRef.createNestApplication();

    // 4) Replica configurações importantes do main.ts.
    //    Sem isso, validações do DTO não rodam como na aplicação real.
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );

    // 5) Inicializa a aplicação (conecta DB, registra pipes etc.).
    await app.init();

    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    // Limpa estado entre testes para um teste não depender do outro.
    jest.clearAllMocks();
    loggerErrorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    await dataSource.query('TRUNCATE TABLE "user" RESTART IDENTITY CASCADE;');
  });

  afterEach(() => {
    loggerErrorSpy.mockRestore();
  });

  afterAll(async () => {
    // Fecha app e conexão com o banco.
    await app.close();
  });

  describe('POST /users', () => {
    it('should register user and persist hashed password', async () => {
      const dto = makeCreateUserDto();

      const response = await request(app.getHttpServer())
        .post('/users')
        .send(dto)
        .expect(201);

      expect(response.body).toEqual({
        message:
          'Cadastro realizado. Consulte seu e-mail para confirmar a conta.',
      });

      const users = await dataSource.query(
        'SELECT email, password, "emailVerifiedAt" FROM "user";',
      );
      expect(users).toHaveLength(1);
      expect(users[0].email).toBe(dto.email);
      expect(users[0].password).not.toBe(dto.password);
      expect(users[0].emailVerifiedAt).toBeNull();
      expect(emailServiceMock.sendEmailVerification).toHaveBeenCalledTimes(1);
    });

    it('should reject invalid payload', async () => {
      const response = await request(app.getHttpServer())
        .post('/users')
        .send({
          name: '',
          cnpj: '123',
          email: 'invalid-email',
          password: '123',
        })
        .expect(400);

      expect(response.body.message).toEqual(expect.any(Array));
    });

    it('should reject duplicate email', async () => {
      const dto = makeCreateUserDto();

      await request(app.getHttpServer()).post('/users').send(dto).expect(201);

      const response = await request(app.getHttpServer())
        .post('/users')
        .send(makeCreateUserDto({ cnpj: '77119191000130' }))
        .expect(409);

      expect(response.body.message).toContain('E-mail');
    });

    it('should reject duplicate cnpj', async () => {
      const dto = makeCreateUserDto();

      await request(app.getHttpServer()).post('/users').send(dto).expect(201);

      const response = await request(app.getHttpServer())
        .post('/users')
        .send(makeCreateUserDto({ email: 'other@test.com' }))
        .expect(409);

      expect(response.body.message).toContain('Cnpj');
    });

    it('should reject invalid cnpj', async () => {
      const response = await request(app.getHttpServer())
        .post('/users')
        .send(makeCreateUserDto({ cnpj: '70074043000101' }))
        .expect(409);

      expect(response.body.message).toContain('Cnpj inválido');
    });

    it('should not persist user when verification email fails', async () => {
      emailServiceMock.sendEmailVerification.mockRejectedValueOnce(
        new Error('SMTP indisponível'),
      );

      await request(app.getHttpServer())
        .post('/users')
        .send(makeCreateUserDto())
        .expect(500);

      const users = await dataSource.query('SELECT id FROM "user";');
      expect(users).toHaveLength(0);
    });
  });

  describe('GET /users/me', () => {
    it('should return authenticated user', async () => {
      const { dto, accessToken } = await registerVerifyAndLogin();

      const response = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(response.body).toEqual({
        name: dto.name,
        email: dto.email,
        cnpj: dto.cnpj,
        taxPercentage: null,
      });
      expect(response.body.password).toBeUndefined();
    });

    it('should reject request without access token', async () => {
      await request(app.getHttpServer()).get('/users/me').expect(401);
    });
  });

  describe('PATCH /users', () => {
    it('should update authenticated user', async () => {
      const { accessToken } = await registerVerifyAndLogin();
      const updateDto = {
        name: 'Updated Name',
        cnpj: '77119191000130',
        taxPercentage: 6,
      };

      const response = await request(app.getHttpServer())
        .patch('/users')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(updateDto)
        .expect(200);

      expect(response.body).toEqual(
        expect.objectContaining({
          name: updateDto.name,
          cnpj: updateDto.cnpj,
          taxPercentage: updateDto.taxPercentage,
        }),
      );
    });

    it('should reject invalid cnpj on update', async () => {
      const { accessToken } = await registerVerifyAndLogin();

      const response = await request(app.getHttpServer())
        .patch('/users')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ cnpj: '70074043000101' })
        .expect(409);

      expect(response.body.message).toContain('Cnpj inválido');
    });
  });

  describe('POST /users/me/email-change', () => {
    it('should request email change for authenticated user', async () => {
      const { accessToken } = await registerVerifyAndLogin();

      const response = await request(app.getHttpServer())
        .post('/users/me/email-change')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ email: 'new-email@test.com' })
        .expect(201);

      expect(response.body).toEqual({
        message: 'Enviamos um link de confirmação para o novo endereço.',
      });
      expect(
        emailServiceMock.sendEmailChangeConfirmation,
      ).toHaveBeenCalledTimes(1);

      const [recipientEmail] =
        emailServiceMock.sendEmailChangeConfirmation.mock.calls[0];
      expect(recipientEmail).toBe('new-email@test.com');
    });
  });

  describe('POST /users/change-password', () => {
    it('should change password for authenticated user', async () => {
      const { dto, accessToken } = await registerVerifyAndLogin();

      const response = await request(app.getHttpServer())
        .post('/users/change-password')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          currentPassword: dto.password,
          newPassword: 'NovaSenha1!',
        })
        .expect(201);

      expect(response.body).toEqual({
        message: 'Sua senha foi redefinida com sucesso.',
      });

      // Confirma que a nova senha funciona no login.
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: dto.email, password: 'NovaSenha1!' })
        .expect(201);
    });

    it('should reject password change when current password is wrong', async () => {
      const { accessToken } = await registerVerifyAndLogin();

      const response = await request(app.getHttpServer())
        .post('/users/change-password')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          currentPassword: 'SenhaErrada1!',
          newPassword: 'NovaSenha1!',
        })
        .expect(401);

      expect(response.body.message).toContain('senha atual');
    });
  });
});
