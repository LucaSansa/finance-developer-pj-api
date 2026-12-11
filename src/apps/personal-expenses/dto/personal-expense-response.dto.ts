import { ApiProperty } from '@nestjs/swagger';

export class ExpenseTypeResponseDto {
  @ApiProperty({ example: 'b011d4fa-3027-4e8d-922a-4dfb37636bb7' })
  id: string;

  @ApiProperty({ example: 'Moradia' })
  name: string;
}

export class PersonalExpenseResponseDto {
  @ApiProperty({ example: '8f5361b4-927b-4dd1-8c48-1611c37bc992' })
  id: string;

  @ApiProperty({ example: 'Aluguel escritório' })
  name: string;

  @ApiProperty({ example: 'Sala comercial centro', nullable: true })
  description: string | null;

  @ApiProperty({ example: 1200.5 })
  value: number;

  @ApiProperty({ example: 'a7d92693-b629-48d0-a3e0-e3dd111f8188' })
  monthlyClosingId: string;

  @ApiProperty({ example: 'b011d4fa-3027-4e8d-922a-4dfb37636bb7' })
  expenseTypeId: string;
}
