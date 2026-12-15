import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { EmailService } from '../src/apps/email/email.service';

jest.mock('pdfkit', () => jest.fn());

describe('Migrations (e2e)', () => {
  it('prepares the test database with all migrations applied', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailService)
      .useValue({})
      .compile();
    const app = moduleRef.createNestApplication();

    try {
      await app.init();
      const dataSource = app.get(DataSource);
      const migrations: { name: string }[] = await dataSource.query(
        'SELECT name FROM migrations',
      );

      expect(migrations.map((migration) => migration.name)).toContain(
        'AddDefaultExpenseType1765994220255',
      );
      expect(await dataSource.showMigrations()).toBe(false);
    } finally {
      await app.close();
    }
  });
});
