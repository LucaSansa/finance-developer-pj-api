import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import {
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';

import { UserService } from '../user/user.service';
import { MonthlyClosing } from './entities/monthly-closing.entity';
import { MonthlyClosingRepository } from './repositories/monthly-closing.repository';
import { MonthlyClosingService } from './monthly-closing.service';
import { OperacionalPj } from '../operacional-pj/entities/operacional-pj.entity';
import { Invoice } from '../invoice/entities/invoice.entity';
import { PersonalExpense } from '../personal-expenses/entities/personal-expense.entity';

describe('MonthlyClosingService', () => {
  let service: MonthlyClosingService;

  const userId = 'user-id';
  const closingId = 'closing-id';

  const monthlyClosingRepoMock = { findOne: jest.fn() };

  const monthlyClosingRepositoryMock = {
    findOne: jest.fn(),
    findAllByUser: jest.fn(),
    findInvoiceCompanies: jest.fn(),
    findOneById: jest.fn(),
  };

  const userServiceMock = { findById: jest.fn() };

  const queryRunnerMock = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
    manager: {
      findOne: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
      softDelete: jest.fn(),
    },
  };

  const dataSourceMock = { createQueryRunner: jest.fn() };

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MonthlyClosingService,
        {
          provide: getRepositoryToken(MonthlyClosing),
          useValue: monthlyClosingRepoMock,
        },
        { provide: UserService, useValue: userServiceMock },
        { provide: getDataSourceToken(), useValue: dataSourceMock },
        {
          provide: MonthlyClosingRepository,
          useValue: monthlyClosingRepositoryMock,
        },
      ],
    }).compile();

    service = module.get(MonthlyClosingService);
  });

  beforeEach(() => {
    jest.resetAllMocks();
    dataSourceMock.createQueryRunner.mockReturnValue(queryRunnerMock);
    queryRunnerMock.manager.create.mockImplementation((_entity, data) => ({
      ...data,
    }));
    queryRunnerMock.manager.save.mockImplementation(async (_entity, data) => {
      if (Array.isArray(data)) {
        return data.map((item, index) => ({ id: `saved-${index}`, ...item }));
      }
      return { id: data.id ?? 'saved-id', ...data };
    });
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should search invoice companies for the user', async () => {
    const companies = [{ companyName: 'Empresa', cnpj: null }];
    monthlyClosingRepositoryMock.findInvoiceCompanies.mockResolvedValue(
      companies,
    );

    await expect(
      service.searchInvoiceCompanies(userId, 'empr'),
    ).resolves.toEqual(companies);
    expect(
      monthlyClosingRepositoryMock.findInvoiceCompanies,
    ).toHaveBeenCalledWith(userId, 'empr');
  });

  it('should create monthly closing and return saved result', async () => {
    const dto = {
      closingDate: '2025-01-31',
      taxPercentage: 10,
      isClosing: false,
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
      personalExpense: [
        {
          name: 'Rent',
          description: 'Office',
          value: 200,
          expenseTypeId: 'expense-type-id',
        },
      ],
    };
    const user = { id: userId, taxPercentage: 6 };
    const createdMonthly = { id: closingId, closingDate: dto.closingDate };
    const createdOperacionalPj = { id: 'op-id' };
    const expectedResult = { id: closingId };

    userServiceMock.findById.mockResolvedValue(user);
    queryRunnerMock.manager.findOne.mockResolvedValue(null);
    queryRunnerMock.manager.create
      .mockReturnValueOnce(createdMonthly)
      .mockReturnValueOnce(createdOperacionalPj)
      .mockReturnValueOnce({ value: 1000 })
      .mockReturnValueOnce({ value: 500 })
      .mockReturnValueOnce({ name: 'Rent' });
    monthlyClosingRepositoryMock.findOne.mockResolvedValue(expectedResult);

    const result = await service.create(userId, dto as any);

    expect(queryRunnerMock.connect).toHaveBeenCalledTimes(1);
    expect(queryRunnerMock.startTransaction).toHaveBeenCalledTimes(1);
    expect(queryRunnerMock.manager.save).toHaveBeenCalledWith(
      MonthlyClosing,
      createdMonthly,
    );
    expect(queryRunnerMock.manager.create).toHaveBeenCalledWith(
      OperacionalPj,
      expect.objectContaining({
        accountFee: 50,
        individualContribution: 100,
        totalInvoiceTax: 150,
        monthlyClosingId: closingId,
      }),
    );
    expect(queryRunnerMock.manager.save).toHaveBeenCalledWith(
      Invoice,
      expect.any(Array),
    );
    expect(queryRunnerMock.manager.create).toHaveBeenCalledWith(Invoice, {
      value: 1000,
      companyName: 'Empresa Um',
      cnpj: '11222333000181',
      operacionalPjId: 'op-id',
    });
    expect(queryRunnerMock.manager.save).toHaveBeenCalledWith(
      PersonalExpense,
      expect.any(Array),
    );
    expect(queryRunnerMock.commitTransaction).toHaveBeenCalledTimes(1);
    expect(queryRunnerMock.rollbackTransaction).not.toHaveBeenCalled();
    expect(queryRunnerMock.release).toHaveBeenCalledTimes(1);
    expect(result).toEqual(expectedResult);
  });

  it('should not create monthly closing when user is not found', async () => {
    userServiceMock.findById.mockResolvedValue(null);

    await expect(
      service.create(userId, { closingDate: '2025-01-31' } as any),
    ).rejects.toThrow(new UnauthorizedException('Usuário não encontrado.'));

    expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(queryRunnerMock.release).toHaveBeenCalledTimes(1);
  });

  it('should not create monthly closing when closing date already exists', async () => {
    userServiceMock.findById.mockResolvedValue({
      id: userId,
      taxPercentage: 6,
    });
    queryRunnerMock.manager.findOne.mockResolvedValue({ id: 'existing-id' });

    await expect(
      service.create(userId, { closingDate: '2025-01-31' } as any),
    ).rejects.toThrow(
      new ConflictException('Fechamento mensal para essa data já existe.'),
    );

    expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('should not create monthly closing when tax percentage is missing', async () => {
    userServiceMock.findById.mockResolvedValue({
      id: userId,
      taxPercentage: null,
    });
    queryRunnerMock.manager.findOne.mockResolvedValue(null);

    await expect(
      service.create(userId, { closingDate: '2025-01-31' } as any),
    ).rejects.toThrow(
      new ConflictException(
        'Caso você não tenha cadastrado uma porcentagem, você deve inserir uma.',
      ),
    );

    expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('should rollback and rethrow when create fails unexpectedly', async () => {
    const error = new Error('db failure');
    userServiceMock.findById.mockRejectedValue(error);

    await expect(
      service.create(userId, { closingDate: '2025-01-31' } as any),
    ).rejects.toBe(error);

    expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(queryRunnerMock.release).toHaveBeenCalledTimes(1);
  });

  it('should update monthly closing and return saved result', async () => {
    // Arrange: DTO com os dados que serão atualizados.
    // Inclui operacionalPj e personalExpense porque o update substitui esses itens.
    const dto = {
      closingDate: '2025-02-28',
      isClosing: true,
      taxPercentage: 10,
      operacionalPj: {
        accountFee: 20,
        individualContribution: 30,
        invoice: [
          {
            value: 100,
            companyName: 'Empresa Atualizada',
            cnpj: '11222333000181',
          },
        ],
      },
      personalExpense: [
        {
          name: 'Rent',
          description: 'Office',
          value: 200,
          expenseTypeId: 'expense-type-id',
        },
      ],
    };

    // Usuário existe; taxPercentage do usuário fica como fallback, mas aqui o DTO já traz 10.
    const user = { id: userId, taxPercentage: 6 };

    // Fechamento encontrado no banco (mock). É o mesmo objeto que o service vai mutar em memória.
    // Já tem operacionalPj, então o service entra no ramo de atualizar PJ existente.
    const monthly = { id: closingId, userId, operacionalPj: { id: 'op-id' } };

    // Resultado final esperado: o service retorna o que o repository.findOne devolver no fim.
    const expectedResult = { id: closingId };

    // Mock 1: validação do usuário.
    userServiceMock.findById.mockResolvedValue(user);

    // Mocks do manager.findOne, na ordem das chamadas do service:
    // 1ª chamada: busca o fechamento a ser atualizado -> retorna "monthly".
    // 2ª chamada: verifica se já existe outro fechamento na nova data (id != closingId) -> null = sem conflito.
    queryRunnerMock.manager.findOne
      .mockResolvedValueOnce(monthly)
      .mockResolvedValueOnce(null);

    // Mock da busca final: após commit, o service chama MonthlyClosingRepository.findOne e retorna isso.
    monthlyClosingRepositoryMock.findOne.mockResolvedValue(expectedResult);

    // Act: executa o update.
    const result = await service.update(closingId, userId, dto as any);

    // Assert: como há operacionalPj no DTO e PJ existente, o service remove invoices antigas desse PJ.
    expect(queryRunnerMock.manager.softDelete).toHaveBeenCalledWith(Invoice, {
      operacionalPjId: 'op-id',
    });

    // Assert: despesas pessoais antigas do fechamento também são removidas antes de recriar.
    expect(queryRunnerMock.manager.softDelete).toHaveBeenCalledWith(
      PersonalExpense,
      { monthlyClosingId: closingId },
    );

    // Assert: o service alterou o objeto "monthly" carregado com os dados do DTO.
    expect(monthly.closingDate).toBe(dto.closingDate);
    expect(monthly.isClosing).toBe(true);

    // Assert: transação confirmada e queryRunner liberado.
    expect(queryRunnerMock.commitTransaction).toHaveBeenCalledTimes(1);
    expect(queryRunnerMock.release).toHaveBeenCalledTimes(1);

    // Assert: retorno final é o que o repository.findOne mockado devolveu.
    expect(result).toEqual(expectedResult);
  });

  it('should not update monthly closing when user is not found', async () => {
    userServiceMock.findById.mockResolvedValue(null);

    await expect(service.update(closingId, userId, {} as any)).rejects.toThrow(
      new UnauthorizedException('Usuário não encontrado.'),
    );

    expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('should not update monthly closing when closing is not found', async () => {
    userServiceMock.findById.mockResolvedValue({
      id: userId,
      taxPercentage: 6,
    });
    queryRunnerMock.manager.findOne.mockResolvedValue(null);

    await expect(service.update(closingId, userId, {} as any)).rejects.toThrow(
      new NotFoundException('Fechamento mensal não encontrado.'),
    );

    expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('should not update monthly closing when closing date already exists', async () => {
    userServiceMock.findById.mockResolvedValue({
      id: userId,
      taxPercentage: 6,
    });
    queryRunnerMock.manager.findOne
      .mockResolvedValueOnce({ id: closingId, userId, operacionalPj: null })
      .mockResolvedValueOnce({ id: 'other-id' });

    await expect(
      service.update(closingId, userId, {
        closingDate: '2025-02-28',
      } as any),
    ).rejects.toThrow(
      new ConflictException('Fechamento mensal para essa data já existe.'),
    );

    expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('should not update monthly closing when tax percentage is missing', async () => {
    userServiceMock.findById.mockResolvedValue({
      id: userId,
      taxPercentage: null,
    });
    queryRunnerMock.manager.findOne.mockResolvedValue({
      id: closingId,
      userId,
      operacionalPj: null,
    });

    await expect(service.update(closingId, userId, {} as any)).rejects.toThrow(
      new ConflictException(
        'Caso você não tenha cadastrado uma porcentagem, você deve inserir uma.',
      ),
    );

    expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('should delegate findAll to repository', async () => {
    const dto = { page: 1, limit: 10 };
    const expectedResult = { data: [], total: 0 };
    monthlyClosingRepositoryMock.findAllByUser.mockResolvedValue(
      expectedResult,
    );

    const result = await service.findAll(userId, dto as any);

    expect(monthlyClosingRepositoryMock.findAllByUser).toHaveBeenCalledWith(
      userId,
      dto,
    );
    expect(result).toEqual(expectedResult);
  });

  it('should find one monthly closing by id', async () => {
    const user = { id: userId };
    const monthly = { id: closingId, userId };
    const expectedResult = { id: closingId, operacionalPj: null };
    userServiceMock.findById.mockResolvedValue(user);
    monthlyClosingRepoMock.findOne.mockResolvedValue(monthly);
    monthlyClosingRepositoryMock.findOneById.mockResolvedValue(expectedResult);

    const result = await service.findOneById(userId, closingId);

    expect(userServiceMock.findById).toHaveBeenCalledWith(userId);
    expect(monthlyClosingRepoMock.findOne).toHaveBeenCalledWith({
      where: { id: closingId, userId },
    });
    expect(monthlyClosingRepositoryMock.findOneById).toHaveBeenCalledWith(
      closingId,
    );
    expect(result).toEqual(expectedResult);
  });

  it('should not find one monthly closing when user is not found', async () => {
    userServiceMock.findById.mockResolvedValue(null);

    await expect(service.findOneById(userId, closingId)).rejects.toThrow(
      new UnauthorizedException('Usuário não encontrado.'),
    );
  });

  it('should not find one monthly closing when closing is not found', async () => {
    userServiceMock.findById.mockResolvedValue({ id: userId });
    monthlyClosingRepoMock.findOne.mockResolvedValue(null);

    await expect(service.findOneById(userId, closingId)).rejects.toThrow(
      new NotFoundException('Fechamento mensal não encontrado.'),
    );
  });

  it('should find monthly closing by id with user relation', async () => {
    const expectedResult = { id: closingId, user: { id: userId } };
    monthlyClosingRepoMock.findOne.mockResolvedValue(expectedResult);

    const result = await service.findById(closingId);

    expect(monthlyClosingRepoMock.findOne).toHaveBeenCalledWith({
      where: { id: closingId },
      relations: { user: true },
    });
    expect(result).toEqual(expectedResult);
  });

  it('should delete monthly closing and its relations', async () => {
    const monthly = {
      id: closingId,
      user: { id: userId },
      operacionalPj: { id: 'op-id' },
    };
    monthlyClosingRepoMock.findOne.mockResolvedValue(monthly);

    await service.delete(closingId, userId);

    expect(queryRunnerMock.manager.softDelete).toHaveBeenCalledWith(
      'PersonalExpense',
      { monthlyClosingId: closingId },
    );
    expect(queryRunnerMock.manager.softDelete).toHaveBeenCalledWith('Invoice', {
      operacionalPjId: 'op-id',
    });
    expect(queryRunnerMock.manager.softDelete).toHaveBeenCalledWith(
      'OperacionalPj',
      { monthlyClosingId: closingId },
    );
    expect(queryRunnerMock.manager.softDelete).toHaveBeenCalledWith(
      MonthlyClosing,
      { id: closingId },
    );
    expect(queryRunnerMock.commitTransaction).toHaveBeenCalledTimes(1);
    expect(queryRunnerMock.release).toHaveBeenCalledTimes(1);
  });

  it('should not delete monthly closing when it is not found', async () => {
    monthlyClosingRepoMock.findOne.mockResolvedValue(null);

    await expect(service.delete(closingId, userId)).rejects.toThrow(
      new NotFoundException('Fechamento mensal não encontrado.'),
    );

    expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(queryRunnerMock.release).toHaveBeenCalledTimes(1);
  });

  it('should not delete monthly closing when user is not owner', async () => {
    monthlyClosingRepoMock.findOne.mockResolvedValue({
      id: closingId,
      user: { id: 'other-user' },
      operacionalPj: null,
    });

    await expect(service.delete(closingId, userId)).rejects.toThrow(
      new UnauthorizedException(
        'Você não tem permissão para deletar este fechamento mensal.',
      ),
    );

    expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('should delete monthly closing without operacionalPj', async () => {
    const monthly = {
      id: closingId,
      user: { id: userId },
      operacionalPj: null,
    };
    monthlyClosingRepoMock.findOne.mockResolvedValue(monthly);

    await service.delete(closingId, userId);

    expect(queryRunnerMock.manager.softDelete).toHaveBeenCalledWith(
      'PersonalExpense',
      { monthlyClosingId: closingId },
    );
    expect(queryRunnerMock.manager.softDelete).not.toHaveBeenCalledWith(
      'Invoice',
      expect.anything(),
    );
    expect(queryRunnerMock.manager.softDelete).toHaveBeenCalledWith(
      'OperacionalPj',
      { monthlyClosingId: closingId },
    );
    expect(queryRunnerMock.manager.softDelete).toHaveBeenCalledWith(
      MonthlyClosing,
      { id: closingId },
    );
    expect(queryRunnerMock.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('should create operacionalPj when updating monthly closing without existing operacionalPj', async () => {
    const dto = {
      closingDate: '2025-02-28',
      taxPercentage: 10,
      operacionalPj: {
        accountFee: 20,
        individualContribution: 30,
        invoice: [{ value: 100 }],
      },
      personalExpense: [],
    };
    const user = { id: userId, taxPercentage: 6 };
    const monthly = { id: closingId, userId, operacionalPj: null };
    const createdOperacionalPj = { id: 'new-op-id' };
    const expectedResult = { id: closingId };

    userServiceMock.findById.mockResolvedValue(user);
    queryRunnerMock.manager.findOne
      .mockResolvedValueOnce(monthly)
      .mockResolvedValueOnce(null);
    queryRunnerMock.manager.create.mockImplementation((_entity, data) => ({
      ...data,
    }));
    queryRunnerMock.manager.save.mockImplementation(async (entity, data) => {
      if (entity === OperacionalPj && !data.id) {
        return { ...data, id: createdOperacionalPj.id };
      }
      if (Array.isArray(data)) {
        return data.map((item, index) => ({ id: `saved-${index}`, ...item }));
      }
      return { id: data.id ?? 'saved-id', ...data };
    });
    monthlyClosingRepositoryMock.findOne.mockResolvedValue(expectedResult);

    const result = await service.update(closingId, userId, dto as any);

    expect(queryRunnerMock.manager.create).toHaveBeenCalledWith(
      OperacionalPj,
      expect.objectContaining({
        accountFee: 20,
        individualContribution: 30,
        totalInvoiceTax: 0,
        monthlyClosingId: closingId,
      }),
    );
    expect(queryRunnerMock.manager.save).toHaveBeenCalledWith(
      OperacionalPj,
      expect.objectContaining({ monthlyClosingId: closingId }),
    );
    expect(queryRunnerMock.commitTransaction).toHaveBeenCalledTimes(1);
    expect(result).toEqual(expectedResult);
  });
});
