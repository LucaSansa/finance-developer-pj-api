import { Injectable } from '@nestjs/common';
import { BaseRepository } from 'src/common/repositories/base-repository';
import { MonthlyClosing } from '../entities/monthly-closing.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { paginate } from 'src/common/helpers/paginate.helper';
import { FilterMonthlyClosingDateDto } from '../dto/filter-monthly-closing-date.dto';
import { InvoiceCompanyResponseDto } from '../dto/monthly-closing-response.dto';

@Injectable()
export class MonthlyClosingRepository extends BaseRepository<MonthlyClosing> {
  constructor(
    @InjectRepository(MonthlyClosing)
    private readonly repository: BaseRepository<MonthlyClosing>,
  ) {
    super(repository.target, repository.manager, repository.queryRunner);
  }

  async findInvoiceCompanies(
    userId: string,
    search: string,
  ): Promise<InvoiceCompanyResponseDto[]> {
    const nameTerm = `%${search.replace(/[!%_]/g, '!$&')}%`;
    const cnpjTerm = /^[\d./\-\s]+$/.test(search)
      ? search.replace(/\D/g, '')
      : '';

    const query = this.createQueryBuilder('monthlyClosing')
      .innerJoin('monthlyClosing.operacionalPj', 'operacionalPj')
      .innerJoin('operacionalPj.invoice', 'invoice')
      .select('invoice.companyName', 'companyName')
      .addSelect('invoice.cnpj', 'cnpj')
      .distinct(true)
      .where('monthlyClosing.userId = :userId', { userId })
      .andWhere(
        '(invoice.companyName IS NOT NULL OR invoice.cnpj IS NOT NULL)',
      );

    if (cnpjTerm) {
      query.andWhere(
        "(invoice.companyName ILIKE :nameTerm ESCAPE '!' OR invoice.cnpj LIKE :cnpjTerm)",
        { nameTerm, cnpjTerm: `%${cnpjTerm}%` },
      );
    } else {
      query.andWhere("invoice.companyName ILIKE :nameTerm ESCAPE '!'", {
        nameTerm,
      });
    }

    return query
      .orderBy('invoice.companyName', 'ASC', 'NULLS LAST')
      .addOrderBy('invoice.cnpj', 'ASC', 'NULLS LAST')
      .limit(20)
      .getRawMany<InvoiceCompanyResponseDto>();
  }

  async findAllByUser(userId: string, dto: FilterMonthlyClosingDateDto) {
    const { page = 1, limit = 10, startDate, endDate } = dto;

    const query = this.createQueryBuilder('monthlyClosing')
      .leftJoin('monthlyClosing.operacionalPj', 'operacionalPj')
      .leftJoin('operacionalPj.invoice', 'invoice')
      .leftJoin('monthlyClosing.personalExpense', 'personalExpense')
      .leftJoin('personalExpense.expenseType', 'expenseType')
      .where('monthlyClosing.userId = :userId', { userId });

    if (startDate) {
      query.andWhere('monthlyClosing.closingDate >= :startDate', {
        startDate,
      });
    }

    if (endDate) {
      query.andWhere('monthlyClosing.closingDate <= :endDate', {
        endDate,
      });
    }

    query.select([
      'monthlyClosing.id',
      'monthlyClosing.closingDate',
      'monthlyClosing.amountCollected',
      'monthlyClosing.isClosing',
      'operacionalPj.id',
      'operacionalPj.accountFee',
      'operacionalPj.individualContribution',
      'operacionalPj.totalInvoiceTax',
      'invoice.id',
      'invoice.value',
      'personalExpense.id',
      'personalExpense.name',
      'personalExpense.description',
      'personalExpense.value',
      'expenseType.id',
      'expenseType.name',
    ]);

    query.orderBy('monthlyClosing.closingDate', 'DESC');

    return paginate(query, page, limit);
  }

  async findOneById(id: string) {
    const query = this.createQueryBuilder('monthlyClosing')
      .leftJoin('monthlyClosing.operacionalPj', 'operacionalPj')
      .leftJoin('operacionalPj.invoice', 'invoice')
      .leftJoin('monthlyClosing.personalExpense', 'personalExpense')
      .leftJoin('personalExpense.expenseType', 'expenseType')
      .where('monthlyClosing.id = :id', { id });

    query.select([
      'monthlyClosing.id',
      'monthlyClosing.closingDate',
      'monthlyClosing.amountCollected',
      'monthlyClosing.isClosing',
      'operacionalPj.id',
      'operacionalPj.accountFee',
      'operacionalPj.individualContribution',
      'operacionalPj.totalInvoiceTax',
      'invoice.id',
      'invoice.value',
      'invoice.companyName',
      'invoice.cnpj',
      'personalExpense.id',
      'personalExpense.name',
      'personalExpense.description',
      'personalExpense.value',
      'expenseType.id',
      'expenseType.name',
    ]);
    return query.getOne();
  }
}
