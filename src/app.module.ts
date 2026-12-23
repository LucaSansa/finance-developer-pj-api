import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserModule } from './apps/user/user.module';
import { AuthModule } from './apps/auth/auth.module';
import { ConfigModule } from '@nestjs/config';
import { MonthlyClosingModule } from './apps/monthly-closing/monthly-closing.module';
import { OperacionalPjModule } from './apps/operacional-pj/operacional-pj.module';
import { PersonalExpensesModule } from './apps/personal-expenses/personal-expenses.module';
import { InvoiceModule } from './apps/invoice/invoice.module';
import { ReportsModule } from './apps/reports/reports.module';
import { getDatabaseOptions } from './database/typeorm.config';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: process.env.NODE_ENV === 'test' ? '.env.test' : '.env',
    }),
    TypeOrmModule.forRoot({
      ...getDatabaseOptions(),
      autoLoadEntities: true,
    }),
    UserModule,
    AuthModule,
    MonthlyClosingModule,
    OperacionalPjModule,
    InvoiceModule,
    PersonalExpensesModule,
    ReportsModule,
  ],
})
export class AppModule {}
