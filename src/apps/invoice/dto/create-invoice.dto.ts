import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
} from 'class-validator';

export class CreateInvoiceDto {
  @ApiProperty({
    description: 'Valor da nota fiscal',
    example: 15000.5,
  })
  @Type(() => Number)
  @IsNumber({
    maxDecimalPlaces: 2,
  })
  @IsNotEmpty()
  @IsPositive()
  value: number;

  @ApiPropertyOptional({
    description: 'Nome da empresa emissora da nota fiscal',
    example: 'Empresa XYZ',
    nullable: true,
  })
  @IsOptional()
  @IsString()
  companyName?: string | null;

  @ApiPropertyOptional({
    description: 'CNPJ da empresa emissora da nota fiscal',
    example: '11222333000181',
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{14}$/, {
    message: 'O CNPJ deve conter exatamente 14 dígitos numéricos.',
  })
  cnpj?: string | null;
}
