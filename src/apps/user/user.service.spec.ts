import { Test, TestingModule } from '@nestjs/testing';
import { UserService } from './user.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { EmailService } from '../email/email.service';
import { Logger } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash } from 'crypto';

describe('UserService', () => {
  let service: UserService;
  let committedUsers: User[];
  let stagedUser: User | undefined;

  const transactionManagerMock = {
    save: jest.fn(),
  };

  const userRepoMock = {
    create: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    merge: jest.fn(),
    manager: {
      transaction: jest.fn(),
    },
  };

  const emailServiceMock = {
    sendEmailVerification: jest.fn(),
    sendPasswordReset: jest.fn(),
    sendEmailChangeConfirmation: jest.fn(),
  };

  const testToken = 'test-token';
  const expectedTestTokenHash = createHash('sha256')
    .update(testToken)
    .digest('hex');

  const originalFrontendUrl = process.env.FRONTEND_URL;
  let loggerErrorSpy: jest.SpyInstance;

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: getRepositoryToken(User), useValue: userRepoMock },
        { provide: EmailService, useValue: emailServiceMock },
      ],
    }).compile();

    service = module.get(UserService);
  });

  beforeEach(() => {
    jest.resetAllMocks();
    committedUsers = [];
    stagedUser = undefined;
    transactionManagerMock.save.mockImplementation((user: User) => {
      stagedUser = user;
      return Promise.resolve(user);
    });
    userRepoMock.manager.transaction.mockImplementation(
      async (
        callback: (manager: typeof transactionManagerMock) => Promise<void>,
      ) => {
        await callback(transactionManagerMock);
        if (stagedUser) {
          committedUsers.push(stagedUser);
        }
      },
    );
    process.env.FRONTEND_URL = 'https://app.test';
    loggerErrorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterEach(() => {
    loggerErrorSpy.mockRestore();
    jest.useRealTimers();

    if (originalFrontendUrl === undefined) {
      delete process.env.FRONTEND_URL;
    } else {
      process.env.FRONTEND_URL = originalFrontendUrl;
    }
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should register user and send email to confirmation', async () => {
    const newUser = {
      name: 'User Test',
      cnpj: '70074043000105',
      email: 'test@test.com',
      password: 'Senha123!',
    };

    userRepoMock.findOne.mockResolvedValue(null);
    userRepoMock.create.mockImplementation((user: User) => user);

    await expect(service.create(newUser)).resolves.toEqual({
      message:
        'Cadastro realizado. Consulte seu e-mail para confirmar a conta.',
    });

    expect(transactionManagerMock.save).toHaveBeenCalled();
    expect(committedUsers).toHaveLength(1);
    expect(emailServiceMock.sendEmailVerification).toHaveBeenCalledWith(
      newUser.email,
      newUser.name,
      expect.stringContaining('/confirmar-email?token='),
    );
  });

  it('should save user with hashed password and email verification data', async () => {
    const now = new Date('2025-06-15T12:00:00.000Z');
    const twentyFourHoursLater = new Date('2025-06-16T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);

    const newUser = {
      name: 'User Test',
      cnpj: '70074043000105',
      email: 'test@test.com',
      password: 'Senha123!',
    };

    userRepoMock.findOne.mockResolvedValue(null);
    userRepoMock.create.mockImplementation((user: User) => user);
    await service.create(newUser);

    const [savedUser] = transactionManagerMock.save.mock.calls[0];
    expect(savedUser.password).not.toBe(newUser.password);
    expect(await bcrypt.compare(newUser.password, savedUser.password)).toBe(
      true,
    );
    expect(savedUser.emailVerifiedAt).toBeNull();
    expect(savedUser.emailVerificationSentAt).toEqual(now);
    expect(savedUser.emailVerificationExpiresAt).toEqual(twentyFourHoursLater);

    const [recipientEmail, recipientName, verificationUrl] =
      emailServiceMock.sendEmailVerification.mock.calls[0];
    expect(recipientEmail).toBe(newUser.email);
    expect(recipientName).toBe(newUser.name);

    const token = new URL(verificationUrl).searchParams.get('token');
    expect(token).toEqual(expect.any(String));
    expect(savedUser.emailVerificationTokenHash).toBe(
      createHash('sha256')
        .update(token as string)
        .digest('hex'),
    );
  });

  it('should not register user when e-mail already exists', async () => {
    userRepoMock.findOne.mockResolvedValue({ email: 'test@test.com' });

    const newUser = {
      name: 'User Test',
      cnpj: '70074043000105',
      email: 'test@test.com',
      password: 'Senha123!',
    };

    await expect(service.create(newUser)).rejects.toThrow(
      'E-mail já cadastrado',
    );
  });

  it('should not register user when cnpj already exists', async () => {
    const newUser = {
      name: 'User Test',
      cnpj: '70074043000105',
      email: 'test1@test.com',
      password: 'Senha123!',
    };
    userRepoMock.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ cnpj: '70074043000105' });

    await expect(service.create(newUser)).rejects.toThrow('Cnpj já cadastrado');
  });

  it('should not register user with invalid cnpj', async () => {
    const newUser = {
      name: 'User Test',
      cnpj: '70074043000101',
      email: 'test1@test.com',
      password: 'Senha123!',
    };
    userRepoMock.findOne.mockResolvedValue(null);

    await expect(service.create(newUser)).rejects.toThrow('Cnpj inválido');
  });

  const expectCreateToFailWhenEmailFails = async (error: unknown) => {
    const newUser = {
      name: 'User Test',
      cnpj: '70074043000105',
      email: 'test@test.com',
      password: 'Senha123!',
    };

    userRepoMock.findOne.mockResolvedValue(null);
    userRepoMock.create.mockImplementation((user: User) => user);
    emailServiceMock.sendEmailVerification.mockRejectedValue(error);

    await expect(service.create(newUser)).rejects.toThrow(
      'Erro ao enviar o email.',
    );

    expect(transactionManagerMock.save).toHaveBeenCalledTimes(1);
    expect(committedUsers).toHaveLength(0);
    expect(loggerErrorSpy).toHaveBeenCalledTimes(1);
  };

  it('should not register user when email service throws an Error', async () => {
    await expectCreateToFailWhenEmailFails(new Error('SMTP indisponível'));
  });

  it('should not register user when email service throws a non-Error value', async () => {
    await expectCreateToFailWhenEmailFails('SMTP indisponível');
  });

  it('should not send verification email when saving the user fails', async () => {
    const newUser = {
      name: 'User Test',
      cnpj: '70074043000105',
      email: 'test@test.com',
      password: 'Senha123!',
    };
    const error = new Error('Database unavailable');
    userRepoMock.findOne.mockResolvedValue(null);
    userRepoMock.create.mockImplementation((user: User) => user);
    transactionManagerMock.save.mockRejectedValue(error);

    await expect(service.create(newUser)).rejects.toThrow(error);
    expect(emailServiceMock.sendEmailVerification).not.toHaveBeenCalled();
    expect(committedUsers).toHaveLength(0);
  });

  it('should update user', async () => {
    const userId = 'user-id';
    const existingUser = {
      id: userId,
      name: 'User Test',
      cnpj: '70074043000105',
      email: 'test@test.com',
      taxPercentage: 6,
    } as User;
    const changes = {
      name: 'Updated User',
      taxPercentage: 8,
    };
    const expectedUser = { ...existingUser, ...changes };

    userRepoMock.findOne.mockResolvedValue(existingUser);
    userRepoMock.merge.mockImplementation(
      (user: User, updates: Partial<User>) => {
        Object.assign(user, updates);
      },
    );
    userRepoMock.save.mockImplementation((user: User) => Promise.resolve(user));

    const result = await service.update(userId, changes);

    expect(userRepoMock.findOne).toHaveBeenCalledWith({
      where: { id: userId },
    });
    expect(userRepoMock.merge).toHaveBeenCalledWith(existingUser, changes);
    expect(userRepoMock.save).toHaveBeenCalledWith(existingUser);
    expect(result).toEqual(expectedUser);
  });

  it('should not update user when user is not found', async () => {
    userRepoMock.findOne.mockResolvedValue(null);

    await expect(
      service.update('user-id', { name: 'Updated User' }),
    ).rejects.toThrow('Usuário não encontrado.');

    expect(userRepoMock.merge).not.toHaveBeenCalled();
    expect(userRepoMock.save).not.toHaveBeenCalled();
  });

  it('should not update user with invalid cnpj', async () => {
    const userId = 'user-id';
    const existingUser = {
      id: userId,
      name: 'User Test',
      cnpj: '70074043000105',
      email: 'test@test.com',
      taxPercentage: 6,
    } as User;

    const changes = {
      name: 'Updated User',
      taxPercentage: 8,
      cnpj: '70074043000101',
    };

    userRepoMock.findOne.mockResolvedValue(existingUser);

    await expect(service.update(userId, changes)).rejects.toThrow(
      'Cnpj inválido',
    );

    expect(userRepoMock.findOne).toHaveBeenCalledWith({
      where: { id: userId },
    });
    expect(userRepoMock.merge).not.toHaveBeenCalled();
    expect(userRepoMock.save).not.toHaveBeenCalled();
  });

  it('should not update user when cnpj already exists', async () => {
    const userId = 'user-id';
    const existingUser = {
      id: userId,
      name: 'User Test',
      cnpj: '53297853000101',
      email: 'test@test.com',
      taxPercentage: 6,
    } as User;

    const changes = {
      cnpj: '70074043000105',
    };

    userRepoMock.findOne
      .mockResolvedValueOnce(existingUser)
      .mockResolvedValueOnce({ cnpj: changes.cnpj });

    await expect(service.update(userId, changes)).rejects.toThrow(
      'Cnpj já cadastrado',
    );

    expect(userRepoMock.findOne).toHaveBeenNthCalledWith(1, {
      where: { id: userId },
    });
    expect(userRepoMock.findOne).toHaveBeenNthCalledWith(2, {
      where: { cnpj: changes.cnpj },
    });
    expect(userRepoMock.merge).not.toHaveBeenCalled();
    expect(userRepoMock.save).not.toHaveBeenCalled();
  });

  it('should update user when cnpj changed and is available', async () => {
    const existingUser = {
      id: 'user-id',
      name: 'User Test',
      cnpj: '53297853000101',
      email: 'test@test.com',
    } as User;
    const changes = { cnpj: '70074043000105' };

    userRepoMock.findOne
      .mockResolvedValueOnce(existingUser)
      .mockResolvedValueOnce(null);
    userRepoMock.merge.mockImplementation(
      (user: User, updates: Partial<User>) => {
        Object.assign(user, updates);
      },
    );
    userRepoMock.save.mockImplementation((user: User) => Promise.resolve(user));

    const result = await service.update('user-id', changes);

    expect(userRepoMock.findOne).toHaveBeenNthCalledWith(2, {
      where: { cnpj: changes.cnpj },
    });
    expect(userRepoMock.merge).toHaveBeenCalledWith(existingUser, changes);
    expect(result.cnpj).toBe(changes.cnpj);
  });

  it('should not check cnpj again when cnpj was not changed', async () => {
    const existingUser = {
      id: 'user-id',
      name: 'User Test',
      cnpj: '70074043000105',
      email: 'test@test.com',
    } as User;
    const changes = { name: 'Updated User', cnpj: existingUser.cnpj };

    userRepoMock.findOne.mockResolvedValue(existingUser);
    userRepoMock.merge.mockImplementation(
      (user: User, updates: Partial<User>) => {
        Object.assign(user, updates);
      },
    );
    userRepoMock.save.mockImplementation((user: User) => Promise.resolve(user));

    const result = await service.update('user-id', changes);

    expect(userRepoMock.findOne).toHaveBeenCalledTimes(1);
    expect(userRepoMock.merge).toHaveBeenCalledWith(existingUser, changes);
    expect(result.cnpj).toBe(existingUser.cnpj);
  });

  it('should send verification email with encoded token in the url', async () => {
    const user = { email: 'test@test.com', name: 'User Test' } as User;
    const token = 'token/com espaços & símbolos=';

    await service.sendVerificationRegisterEmail(user, token);

    expect(emailServiceMock.sendEmailVerification).toHaveBeenCalledWith(
      user.email,
      user.name,
      `https://app.test/confirmar-email?token=${encodeURIComponent(token)}`,
    );
  });

  it('should confirm email and clear verification data', async () => {
    const now = new Date('2025-06-15T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);

    await service.confirmEmail('user-id');

    expect(userRepoMock.update).toHaveBeenCalledWith('user-id', {
      emailVerifiedAt: now,
      emailVerificationTokenHash: null,
      emailVerificationExpiresAt: null,
      emailVerificationSentAt: null,
    });
  });

  it('should save hashed verification token with 24 hours expiration', async () => {
    const now = new Date('2025-06-15T12:00:00.000Z');
    const twentyFourHoursLater = new Date('2025-06-16T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);

    await service.saveNewVerificationToken('user-id', testToken);

    const [userId, values] = userRepoMock.update.mock.calls[0];
    expect(userId).toBe('user-id');

    expect(values.emailVerificationTokenHash).toBe(expectedTestTokenHash);
    expect(values.emailVerificationSentAt).toEqual(now);
    expect(values.emailVerificationExpiresAt).toEqual(twentyFourHoursLater);
  });

  it('should send password reset email with encoded token in the url', async () => {
    const user = { email: 'test@test.com', name: 'User Test' };
    const token = 'token/com espaços & símbolos=';

    await service.sendPasswordResetEmail(user, token);

    expect(emailServiceMock.sendPasswordReset).toHaveBeenCalledWith(
      user.email,
      user.name,
      `https://app.test/reset-password?token=${encodeURIComponent(token)}`,
    );
  });

  it('should save hashed password reset token with 1 hour expiration', async () => {
    const now = new Date('2025-06-15T12:00:00.000Z');
    const oneHourLater = new Date('2025-06-15T13:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);

    await service.saveNewPasswordResetToken('user-id', testToken);

    const [userId, values] = userRepoMock.update.mock.calls[0];
    expect(userId).toBe('user-id');

    expect(values.passwordResetTokenHash).toBe(expectedTestTokenHash);
    expect(values.passwordResetSentAt).toEqual(now);
    expect(values.passwordResetExpiresAt).toEqual(oneHourLater);
  });

  it('should update password and invalidate reset and refresh tokens', async () => {
    await service.updatePassword('user-id', 'new-password-hash');

    expect(userRepoMock.update).toHaveBeenCalledWith('user-id', {
      password: 'new-password-hash',
      passwordResetTokenHash: null,
      passwordResetExpiresAt: null,
      passwordResetSentAt: null,
      refreshTokenHash: null,
    });
  });

  it('should change password when current password is correct', async () => {
    const currentPassword = 'SenhaAtual1!';
    const newPassword = 'SenhaNova2!';
    const currentPasswordHash = await bcrypt.hash(currentPassword, 10);

    userRepoMock.findOne.mockResolvedValue({
      id: 'user-id',
      password: currentPasswordHash,
    } as User);

    const result = await service.changePassword('user-id', {
      currentPassword,
      newPassword,
    });

    expect(userRepoMock.findOne).toHaveBeenCalledWith({
      where: { id: 'user-id' },
      select: ['id', 'password'],
    });
    expect(userRepoMock.update).toHaveBeenCalledTimes(1);

    const [userId, values] = userRepoMock.update.mock.calls[0];
    expect(userId).toBe('user-id');
    expect(values).toEqual(
      expect.objectContaining({
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        passwordResetSentAt: null,
        refreshTokenHash: null,
      }),
    );
    expect(values.password).not.toBe(newPassword);
    expect(await bcrypt.compare(newPassword, values.password)).toBe(true);
    expect(result).toEqual({
      message: 'Sua senha foi redefinida com sucesso.',
    });
  });

  it('should not change password when user is not found', async () => {
    userRepoMock.findOne.mockResolvedValue(null);

    await expect(
      service.changePassword('user-id', {
        currentPassword: 'SenhaAtual1!',
        newPassword: 'SenhaNova2!',
      }),
    ).rejects.toThrow('Usuário não encontrado.');

    expect(userRepoMock.update).not.toHaveBeenCalled();
  });

  it('should not change password when current password is incorrect', async () => {
    const currentPasswordHash = await bcrypt.hash('SenhaAtual1!', 10);
    userRepoMock.findOne.mockResolvedValue({
      id: 'user-id',
      password: currentPasswordHash,
    } as User);

    await expect(
      service.changePassword('user-id', {
        currentPassword: 'SenhaErrada1!',
        newPassword: 'SenhaNova2!',
      }),
    ).rejects.toThrow('A senha atual está incorreta');

    expect(userRepoMock.update).not.toHaveBeenCalled();
  });

  it('should not change password when new password is equal to current password', async () => {
    const password = 'SenhaAtual1!';
    const currentPasswordHash = await bcrypt.hash(password, 10);
    userRepoMock.findOne.mockResolvedValue({
      id: 'user-id',
      password: currentPasswordHash,
    } as User);

    await expect(
      service.changePassword('user-id', {
        currentPassword: password,
        newPassword: password,
      }),
    ).rejects.toThrow('A nova senha deve ser diferente da atual.');

    expect(userRepoMock.update).not.toHaveBeenCalled();
  });

  it('should send email change confirmation to the new address', async () => {
    const user = { name: 'User Test' } as User;
    const token = 'token/com espaços & símbolos=';

    await service.sendEmailChangeConfirmation(user, 'novo@test.com', token);

    expect(emailServiceMock.sendEmailChangeConfirmation).toHaveBeenCalledWith(
      'novo@test.com',
      user.name,
      `https://app.test/confirmar-troca-email?token=${encodeURIComponent(token)}`,
    );
  });

  it('should request email change and send confirmation to the new address', async () => {
    const existingUser = {
      id: 'user-id',
      name: 'User Test',
      email: 'atual@test.com',
    } as User;
    const now = new Date('2025-06-15T12:00:00.000Z');
    const oneHourLater = new Date('2025-06-15T13:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);

    userRepoMock.findOne
      .mockResolvedValueOnce(existingUser)
      .mockResolvedValueOnce(null);

    const result = await service.requestEmailChange('user-id', 'novo@test.com');

    const [userId, values] = userRepoMock.update.mock.calls[0];
    const [recipientEmail, recipientName, confirmationUrl] =
      emailServiceMock.sendEmailChangeConfirmation.mock.calls[0];
    const token = new URL(confirmationUrl).searchParams.get('token');

    expect(userId).toBe('user-id');
    expect(values.pendingEmail).toBe('novo@test.com');
    expect(values.emailChangeTokenHash).toBe(
      createHash('sha256')
        .update(token as string)
        .digest('hex'),
    );
    expect(values.emailChangeExpiresAt).toEqual(oneHourLater);
    expect(recipientEmail).toBe('novo@test.com');
    expect(recipientName).toBe(existingUser.name);
    expect(emailServiceMock.sendEmailChangeConfirmation).toHaveBeenCalledTimes(
      1,
    );
    expect(result).toEqual({
      message: 'Enviamos um link de confirmação para o novo endereço.',
    });
  });

  it('should not request email change when user is not found', async () => {
    userRepoMock.findOne.mockResolvedValue(null);

    await expect(
      service.requestEmailChange('user-id', 'novo@test.com'),
    ).rejects.toThrow('Usuário não encontrado');

    expect(userRepoMock.update).not.toHaveBeenCalled();
  });

  it('should not request email change when email is the same as current', async () => {
    userRepoMock.findOne.mockResolvedValue({
      id: 'user-id',
      email: 'atual@test.com',
    } as User);

    await expect(
      service.requestEmailChange('user-id', 'atual@test.com'),
    ).rejects.toThrow('Informe um e-mail diferente do atual.');

    expect(userRepoMock.findOne).toHaveBeenCalledTimes(1);
    expect(userRepoMock.update).not.toHaveBeenCalled();
  });

  it('should not request email change when email is already registered', async () => {
    userRepoMock.findOne
      .mockResolvedValueOnce({
        id: 'user-id',
        email: 'atual@test.com',
      } as User)
      .mockResolvedValueOnce({ email: 'novo@test.com' } as User);

    await expect(
      service.requestEmailChange('user-id', 'novo@test.com'),
    ).rejects.toThrow('Este email já foi cadastrado');

    expect(userRepoMock.update).not.toHaveBeenCalled();
  });

  const expectEmailChangeToFailWhenEmailFails = async (error: unknown) => {
    userRepoMock.findOne
      .mockResolvedValueOnce({
        id: 'user-id',
        name: 'User Test',
        email: 'atual@test.com',
      } as User)
      .mockResolvedValueOnce(null);
    emailServiceMock.sendEmailChangeConfirmation.mockRejectedValue(error);

    await expect(
      service.requestEmailChange('user-id', 'novo@test.com'),
    ).rejects.toThrow(
      'Não foi possível enviar o e-mail de confirmação. Tente novamente.',
    );

    expect(userRepoMock.update).toHaveBeenCalledTimes(1);
    expect(loggerErrorSpy).toHaveBeenCalledTimes(1);
  };

  it('should not request email change when confirmation email throws an Error', async () => {
    await expectEmailChangeToFailWhenEmailFails(new Error('SMTP indisponível'));
  });

  it('should not request email change when confirmation email throws a non-Error value', async () => {
    await expectEmailChangeToFailWhenEmailFails('SMTP indisponível');
  });

  it('should apply pending email change when token and email match', async () => {
    const now = new Date('2025-01-31T12:00:00.000Z');
    userRepoMock.update.mockResolvedValue({ affected: 1 });

    const result = await service.applyPendingEmailChange(
      'user-id',
      'token-hash',
      'novo@test.com',
      now,
    );

    expect(result).toBe(true);
    expect(userRepoMock.update).toHaveBeenCalledWith(
      {
        id: 'user-id',
        emailChangeTokenHash: 'token-hash',
        pendingEmail: 'novo@test.com',
      },
      {
        email: 'novo@test.com',
        emailVerifiedAt: now,
        pendingEmail: null,
        emailChangeTokenHash: null,
        emailChangeExpiresAt: null,
        refreshTokenHash: null,
      },
    );
  });

  it('should not apply pending email change when no user was updated', async () => {
    userRepoMock.update.mockResolvedValue({ affected: 0 });

    const result = await service.applyPendingEmailChange(
      'user-id',
      'token-hash',
      'novo@test.com',
      new Date(),
    );

    expect(result).toBe(false);
  });

  it('should reject pending email change on postgres unique violation', async () => {
    userRepoMock.update.mockRejectedValue({ driverError: { code: '23505' } });

    await expect(
      service.applyPendingEmailChange(
        'user-id',
        'token-hash',
        'novo@test.com',
        new Date(),
      ),
    ).rejects.toThrow('Este e-mail já está cadastrado.');
  });

  it.each([
    { description: 'erro nulo', error: null },
    { description: 'erro que não é objeto', error: 'falha na conexão' },
    { description: 'erro sem driverError', error: new Error('falha qualquer') },
    { description: 'driverError sem code', error: { driverError: {} } },
    {
      description: 'driverError com outro code',
      error: { driverError: { code: '23503' } },
    },
  ])(
    'should rethrow $description instead of treating it as unique violation',
    async ({ error }) => {
      userRepoMock.update.mockRejectedValue(error);

      await expect(
        service.applyPendingEmailChange(
          'user-id',
          'token-hash',
          'novo@test.com',
          new Date(),
        ),
      ).rejects.toBe(error);
    },
  );

  it('should find user by email with the required fields', async () => {
    const user = { id: 'user-id', email: 'test@test.com' } as User;
    userRepoMock.findOne.mockResolvedValue(user);

    const result = await service.findByEmail('test@test.com');

    expect(userRepoMock.findOne).toHaveBeenCalledWith({
      where: { email: 'test@test.com' },
      select: [
        'id',
        'name',
        'cnpj',
        'email',
        'taxPercentage',
        'password',
        'emailVerifiedAt',
      ],
    });
    expect(result).toBe(user);
  });

  it('should find user by id', async () => {
    const user = { id: 'user-id' } as User;
    userRepoMock.findOne.mockResolvedValue(user);

    const result = await service.findById('user-id');

    expect(userRepoMock.findOne).toHaveBeenCalledWith({
      where: { id: 'user-id' },
    });
    expect(result).toBe(user);
  });

  it('should generate a random hex verification token', () => {
    const token = service.generateEmailVerificationToken();

    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(service.generateEmailVerificationToken()).not.toBe(token);
  });

  it('should hash token with sha256', () => {
    expect(service.hashToken(testToken)).toBe(expectedTestTokenHash);
  });

  it('should calculate verification expiration in hours', () => {
    const now = new Date('2025-06-15T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);

    const expiration = service.getVerificationExpiration(3);

    expect(expiration).toEqual(new Date('2025-06-15T15:00:00.000Z'));
  });
});
