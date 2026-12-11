import { ApiProperty } from '@nestjs/swagger';

export class CreateUserResponseDto {
  @ApiProperty({
    example: 'Cadastro realizado. Consulte seu e-mail para confirmar a conta.',
  })
  message: string;
}
