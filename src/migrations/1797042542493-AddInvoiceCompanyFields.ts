import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddInvoiceCompanyFields1797042542493 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "invoice"
      ADD "companyName" character varying,
      ADD "cnpj" character varying
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "invoice"
      DROP COLUMN "cnpj",
      DROP COLUMN "companyName"
    `);
  }
}
