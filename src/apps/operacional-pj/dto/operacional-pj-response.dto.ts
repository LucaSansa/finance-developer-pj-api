import { ApiProperty } from '@nestjs/swagger';

export class OperacionalPjInvoiceResponseDto {
  @ApiProperty({ example: '8b8b2f6d-71d2-48f1-a4c1-646c60624340' })
  id: string;

  @ApiProperty({ example: 15000 })
  value: number;
}

export class OperacionalPjResponseDto {
  @ApiProperty({ example: 'eb24a92e-e940-4269-b422-6f6b61b1c2b9' })
  id: string;

  @ApiProperty({ example: 50 })
  accountFee: number;

  @ApiProperty({ example: 2000 })
  individualContribution: number;

  @ApiProperty({ example: 900 })
  totalInvoiceTax: number;

  @ApiProperty({ example: 'a7d92693-b629-48d0-a3e0-e3dd111f8188' })
  monthlyClosingId: string;

  @ApiProperty({ type: [OperacionalPjInvoiceResponseDto] })
  invoice: OperacionalPjInvoiceResponseDto[];
}
