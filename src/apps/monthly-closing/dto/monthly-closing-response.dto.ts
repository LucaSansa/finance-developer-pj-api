import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class InvoiceCompanyResponseDto {
  @ApiProperty({ type: String, example: 'Empresa XYZ', nullable: true })
  companyName: string | null;

  @ApiProperty({ type: String, example: '11222333000181', nullable: true })
  cnpj: string | null;
}

export class MonthlyClosingInvoiceResponseDto {
  @ApiProperty({ example: '8b8b2f6d-71d2-48f1-a4c1-646c60624340' })
  id: string;

  @ApiProperty({ example: 15000 })
  value: number;

  @ApiPropertyOptional({
    example: 'Empresa XYZ',
    nullable: true,
  })
  companyName: string | null;

  @ApiPropertyOptional({
    example: '11222333000181',
    nullable: true,
  })
  cnpj: string | null;
}

export class MonthlyClosingOperacionalPjResponseDto {
  @ApiProperty({ example: 'eb24a92e-e940-4269-b422-6f6b61b1c2b9' })
  id: string;

  @ApiProperty({ example: 50 })
  accountFee: number;

  @ApiProperty({ example: 2000 })
  individualContribution: number;

  @ApiProperty({ example: 900 })
  totalInvoiceTax: number;

  @ApiPropertyOptional({ type: [MonthlyClosingInvoiceResponseDto] })
  invoice?: MonthlyClosingInvoiceResponseDto[];
}

export class MonthlyClosingExpenseTypeResponseDto {
  @ApiProperty({ example: 'b011d4fa-3027-4e8d-922a-4dfb37636bb7' })
  id: string;

  @ApiProperty({ example: 'Moradia' })
  name: string;
}

export class MonthlyClosingPersonalExpenseResponseDto {
  @ApiProperty({ example: '8f5361b4-927b-4dd1-8c48-1611c37bc992' })
  id: string;

  @ApiProperty({ example: 'Aluguel escritório' })
  name: string;

  @ApiProperty({ example: 'Sala comercial centro', nullable: true })
  description: string | null;

  @ApiProperty({ example: 1200.5 })
  value: number;

  @ApiPropertyOptional({ type: MonthlyClosingExpenseTypeResponseDto })
  expenseType?: MonthlyClosingExpenseTypeResponseDto;
}

export class MonthlyClosingResponseDto {
  @ApiProperty({ example: 'a7d92693-b629-48d0-a3e0-e3dd111f8188' })
  id: string;

  @ApiProperty({ example: '2025-01-31' })
  closingDate: string;

  @ApiProperty({ example: 15000 })
  amountCollected: number;

  @ApiProperty({ example: true })
  isClosing: boolean;

  @ApiPropertyOptional({
    type: MonthlyClosingOperacionalPjResponseDto,
    nullable: true,
  })
  operacionalPj?: MonthlyClosingOperacionalPjResponseDto | null;

  @ApiPropertyOptional({ type: [MonthlyClosingPersonalExpenseResponseDto] })
  personalExpense?: MonthlyClosingPersonalExpenseResponseDto[];
}

export class MonthlyClosingPaginationResponseDto {
  @ApiProperty({ example: 1 })
  currentPage: number;

  @ApiProperty({ example: 10 })
  limitPerPage: number;

  @ApiProperty({ example: 25 })
  totalItems: number;

  @ApiProperty({ example: null, nullable: true })
  previousPage: number | null;

  @ApiProperty({ example: 2, nullable: true })
  nextPage: number | null;
}

export class MonthlyClosingListResponseDto {
  @ApiProperty({ type: [MonthlyClosingResponseDto] })
  data: MonthlyClosingResponseDto[];

  @ApiProperty({ type: MonthlyClosingPaginationResponseDto })
  pagination: MonthlyClosingPaginationResponseDto;
}
