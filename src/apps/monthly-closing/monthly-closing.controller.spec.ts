import { Test, TestingModule } from '@nestjs/testing';
import { MonthlyClosingController } from './monthly-closing.controller';
import { MonthlyClosingService } from './monthly-closing.service';

describe('MonthlyClosingController', () => {
  let controller: MonthlyClosingController;

  const userId = 'user-id';
  const closingId = 'closing-id';

  const mockMonthlyClosingService = {
    create: jest.fn(),
    findAll: jest.fn(),
    searchInvoiceCompanies: jest.fn(),
    findOneById: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MonthlyClosingController],
      providers: [
        {
          provide: MonthlyClosingService,
          useValue: mockMonthlyClosingService,
        },
      ],
    }).compile();

    controller = module.get<MonthlyClosingController>(MonthlyClosingController);
  });

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should delegate create to service and return result', async () => {
    const dto = {
      closingDate: '2025-01-31',
      isClosing: false,
      taxPercentage: 6,
      operacionalPj: {
        accountFee: 100,
        individualContribution: 100,
        invoice: [{ value: 100 }],
      },
      personalExpense: [
        {
          name: 'expense test',
          description: 'expense description test',
          value: 100,
          expenseTypeId: '550e8400-e29b-41d4-a716-446655440000',
        },
      ],
    };
    const expectedResult = { id: closingId, ...dto };
    mockMonthlyClosingService.create.mockResolvedValue(expectedResult);

    const result = await controller.create({ id: userId }, dto as any);

    expect(mockMonthlyClosingService.create).toHaveBeenCalledWith(userId, dto);
    expect(result).toEqual(expectedResult);
  });

  it('should delegate findAll to service and return result', async () => {
    const dto = {
      startDate: '2025-01-01',
      endDate: '2025-01-31',
      page: 1,
      limit: 10,
    };
    const expectedResult = { data: [], total: 0, page: 1, limit: 10 };
    mockMonthlyClosingService.findAll.mockResolvedValue(expectedResult);

    const result = await controller.findAll({ id: userId }, dto as any);

    expect(mockMonthlyClosingService.findAll).toHaveBeenCalledWith(userId, dto);
    expect(result).toEqual(expectedResult);
  });

  it('should delegate findById to service and return result', async () => {
    const expectedResult = {
      id: closingId,
      closingDate: '2025-01-31',
      amountCollected: 1500,
    };
    mockMonthlyClosingService.findOneById.mockResolvedValue(expectedResult);

    const result = await controller.findById({ id: userId }, closingId);

    expect(mockMonthlyClosingService.findOneById).toHaveBeenCalledWith(
      userId,
      closingId,
    );
    expect(result).toEqual(expectedResult);
  });

  it('should search invoice companies for the authenticated user', async () => {
    const result = [{ companyName: 'Empresa', cnpj: null }];
    mockMonthlyClosingService.searchInvoiceCompanies.mockResolvedValue(result);

    await expect(
      controller.searchInvoiceCompanies({ id: userId }, { q: 'empr' }),
    ).resolves.toEqual(result);
    expect(
      mockMonthlyClosingService.searchInvoiceCompanies,
    ).toHaveBeenCalledWith(userId, 'empr');
  });

  it('should delegate update to service and return result', async () => {
    const dto = { closingDate: '2025-02-28', isClosing: true };
    const expectedResult = { id: closingId, ...dto };
    mockMonthlyClosingService.update.mockResolvedValue(expectedResult);

    const result = await controller.update(
      closingId,
      { id: userId },
      dto as any,
    );

    expect(mockMonthlyClosingService.update).toHaveBeenCalledWith(
      closingId,
      userId,
      dto,
    );
    expect(result).toEqual(expectedResult);
  });

  it('should delegate delete to service and return result', async () => {
    mockMonthlyClosingService.delete.mockResolvedValue(undefined);

    const result = await controller.delete(closingId, { id: userId });

    expect(mockMonthlyClosingService.delete).toHaveBeenCalledWith(
      closingId,
      userId,
    );
    expect(result).toBeUndefined();
  });
});
