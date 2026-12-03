import { Test, TestingModule } from '@nestjs/testing';
import { UserController } from './user.controller';
import { UserService } from './user.service';

describe('UserController', () => {
  let userController: UserController;

  const userId = '040f0e7a-b175-4c9d-b338-f0d3eed3dcdf';

  const mockUserService = {
    create: jest.fn(),
    update: jest.fn(),
    findById: jest.fn(),
    requestEmailChange: jest.fn(),
    changePassword: jest.fn(),
  };

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [UserController],
      providers: [{ provide: UserService, useValue: mockUserService }],
    }).compile();

    userController = module.get<UserController>(UserController);
  });

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('should be defined', () => {
    expect(userController).toBeDefined();
  });

  it('should delegate create to service and return result', async () => {
    const dto = {
      name: 'Name test',
      cnpj: '70074043000105',
      email: 'test@test.com',
      password: 'Test123!',
    };
    const expectedResult = {
      message:
        'Cadastro realizado. Consulte seu e-mail para confirmar a conta.',
    };
    mockUserService.create.mockResolvedValue(expectedResult);

    const result = await userController.create(dto);

    expect(mockUserService.create).toHaveBeenCalledWith(dto);
    expect(result).toEqual(expectedResult);
  });

  it('should delegate update to service and return result', async () => {
    const dto = {
      name: 'Name updated',
      cnpj: '77119191000130',
      taxPercentage: 6,
    };
    const expectedResult = { id: userId, ...dto };
    mockUserService.update.mockResolvedValue(expectedResult);

    const result = await userController.update({ id: userId }, dto);

    expect(mockUserService.update).toHaveBeenCalledWith(userId, dto);
    expect(result).toEqual(expectedResult);
  });

  it('should delegate findByMe to service and return result', async () => {
    const expectedResult = {
      id: userId,
      name: 'Name test',
      email: 'test@test.com',
    };
    mockUserService.findById.mockResolvedValue(expectedResult);

    const result = await userController.findByMe({ id: userId });

    expect(mockUserService.findById).toHaveBeenCalledWith(userId);
    expect(result).toEqual(expectedResult);
  });

  it('should delegate requestEmailChange to service and return result', async () => {
    const dto = { email: 'new@test.com' };
    const expectedResult = {
      message: 'Enviamos um link de confirmação para o novo endereço.',
    };
    mockUserService.requestEmailChange.mockResolvedValue(expectedResult);

    const result = await userController.requestEmailChange({ id: userId }, dto);

    expect(mockUserService.requestEmailChange).toHaveBeenCalledWith(
      userId,
      dto.email,
    );
    expect(result).toEqual(expectedResult);
  });

  it('should delegate changePassword to service and return result', async () => {
    const dto = {
      currentPassword: 'Test123!',
      newPassword: 'Test1234!',
    };
    const expectedResult = { message: 'Sua senha foi redefinida com sucesso.' };
    mockUserService.changePassword.mockResolvedValue(expectedResult);

    const result = await userController.changePassword({ id: userId }, dto);

    expect(mockUserService.changePassword).toHaveBeenCalledWith(userId, dto);
    expect(result).toEqual(expectedResult);
  });
});
