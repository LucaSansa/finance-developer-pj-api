import {
  Controller,
  Post,
  Body,
  UseGuards,
  Get,
  Query,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { MonthlyClosingService } from './monthly-closing.service';
import { CreateMonthlyClosingDto } from './dto/create-monthly-closing.dto';
import { CurrentUser } from '../auth/decorators/user.decorator';
import { FilterMonthlyClosingDateDto } from './dto/filter-monthly-closing-date.dto';
import { UpdateMonthlyClosingDto } from './dto/update-monthly-closing.dto';
import { SearchInvoiceCompaniesDto } from './dto/search-invoice-companies.dto';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  InvoiceCompanyResponseDto,
  MonthlyClosingListResponseDto,
  MonthlyClosingResponseDto,
} from './dto/monthly-closing-response.dto';

@Controller('monthly-closing')
@ApiBearerAuth()
@ApiTags('Monthly Closing')
export class MonthlyClosingController {
  constructor(private readonly monthlyClosingService: MonthlyClosingService) {}

  @UseGuards(JwtAuthGuard)
  @Post()
  @ApiOperation({
    summary: 'Cria fechamento mensal',
  })
  @ApiCreatedResponse({ type: MonthlyClosingResponseDto })
  create(
    @CurrentUser() user: { id: string },
    @Body() createMonthlyClosingDto: CreateMonthlyClosingDto,
  ) {
    return this.monthlyClosingService.create(user.id, createMonthlyClosingDto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('find-all')
  @ApiOperation({
    summary: 'Lista todos os fechementos mensais do usuário de forma paginada',
  })
  @ApiOkResponse({ type: MonthlyClosingListResponseDto })
  findAll(
    @CurrentUser() user: { id: string },
    @Query() dto: FilterMonthlyClosingDateDto,
  ) {
    return this.monthlyClosingService.findAll(user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('invoice-companies')
  @ApiOperation({ summary: 'Busca empresas registradas em notas fiscais' })
  @ApiOkResponse({ type: [InvoiceCompanyResponseDto] })
  searchInvoiceCompanies(
    @CurrentUser() user: { id: string },
    @Query() dto: SearchInvoiceCompaniesDto,
  ): Promise<InvoiceCompanyResponseDto[]> {
    return this.monthlyClosingService.searchInvoiceCompanies(user.id, dto.q);
  }

  @UseGuards(JwtAuthGuard)
  @Get('find-one')
  @ApiOperation({ summary: 'Buca por um mês de fechamento por ID' })
  @ApiOkResponse({ type: MonthlyClosingResponseDto })
  @ApiQuery({
    name: 'id',
    description: 'ID do fechamento mensal',
  })
  findById(@CurrentUser() user: { id: string }, @Query('id') id: string) {
    return this.monthlyClosingService.findOneById(user.id, id);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':id')
  @ApiOperation({ summary: 'Atualiza mês de fechamento por ID' })
  @ApiOkResponse({ type: MonthlyClosingResponseDto })
  @ApiParam({
    name: 'id',
    description: 'ID do fechamento mensal',
  })
  update(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Body() dto: UpdateMonthlyClosingDto,
  ) {
    return this.monthlyClosingService.update(id, user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  @ApiOperation({
    summary: 'Deleta fechamento mensal',
  })
  @ApiOkResponse({
    description: 'Fechamento mensal excluído sem corpo de resposta.',
  })
  @ApiParam({
    name: 'id',
    description: 'ID do fechamento mensal',
  })
  delete(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    return this.monthlyClosingService.delete(id, user.id);
  }
}
