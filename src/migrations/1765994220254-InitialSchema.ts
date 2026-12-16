import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1765994220254 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

      CREATE TABLE "invoice" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "value" integer NOT NULL,
        "operacionalPjId" uuid NOT NULL,
        CONSTRAINT "PK_15d25c200d9bcd8a33f698daf18" PRIMARY KEY ("id")
      );

      CREATE TABLE "operacional_pj" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "accountFee" integer NOT NULL,
        "individualContribution" integer NOT NULL,
        "totalInvoiceTax" integer NOT NULL,
        "monthlyClosingId" uuid NOT NULL,
        CONSTRAINT "REL_9d762eb069982a5fb7f343c07f" UNIQUE ("monthlyClosingId"),
        CONSTRAINT "PK_8e189de234eea8931de40415387" PRIMARY KEY ("id")
      );

      CREATE TABLE "expense_type" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "name" character varying NOT NULL,
        CONSTRAINT "PK_5d0fb2294d86406266f0b2a0373" PRIMARY KEY ("id")
      );

      CREATE TABLE "personal_expense" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "name" character varying NOT NULL,
        "description" character varying,
        "value" integer NOT NULL,
        "monthlyClosingId" uuid NOT NULL,
        "expenseTypeId" uuid NOT NULL,
        CONSTRAINT "PK_1e0d672f61d26a254aae65f5d06" PRIMARY KEY ("id")
      );

      CREATE TABLE "monthly_closing" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "closingDate" character varying NOT NULL,
        "amountCollected" integer NOT NULL,
        "isClosing" boolean NOT NULL DEFAULT false,
        "userId" uuid NOT NULL,
        CONSTRAINT "PK_7657c49726d9bafb83a4940d20e" PRIMARY KEY ("id")
      );

      CREATE TABLE "user" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "name" character varying NOT NULL,
        "cnpj" character varying NOT NULL,
        "email" character varying NOT NULL,
        "tax_percentage" numeric(5,2),
        "password" character varying NOT NULL,
        "emailVerifiedAt" TIMESTAMP WITH TIME ZONE,
        "email_verification_token_hash" character varying,
        "email_verification_expires_at" TIMESTAMP WITH TIME ZONE,
        "email_verification_sent_at" TIMESTAMP WITH TIME ZONE,
        "password_reset_token_hash" character varying,
        "password_reset_expires_at" TIMESTAMP WITH TIME ZONE,
        "password_reset_sent_at" TIMESTAMP WITH TIME ZONE,
        "pending_email" character varying,
        "email_change_token_hash" character varying,
        "email_change_expires_at" TIMESTAMP WITH TIME ZONE,
        "refresh_token_hash" character varying,
        CONSTRAINT "UQ_7734202d9aea21a0f3b0dad1568" UNIQUE ("cnpj"),
        CONSTRAINT "UQ_e12875dfb3b1d92d7d7c5377e22" UNIQUE ("email"),
        CONSTRAINT "PK_cace4a159ff9f2512dd42373760" PRIMARY KEY ("id")
      );

      ALTER TABLE "invoice" ADD CONSTRAINT "FK_2efba56e6cd37f71352b1310af2"
        FOREIGN KEY ("operacionalPjId") REFERENCES "operacional_pj"("id") ON DELETE CASCADE;
      ALTER TABLE "operacional_pj" ADD CONSTRAINT "FK_9d762eb069982a5fb7f343c07f2"
        FOREIGN KEY ("monthlyClosingId") REFERENCES "monthly_closing"("id") ON DELETE CASCADE;
      ALTER TABLE "personal_expense" ADD CONSTRAINT "FK_0ad7ece59465ad87dd2d16edfa4"
        FOREIGN KEY ("monthlyClosingId") REFERENCES "monthly_closing"("id") ON DELETE CASCADE;
      ALTER TABLE "personal_expense" ADD CONSTRAINT "FK_5d8f538d3172c766881a741b4ea"
        FOREIGN KEY ("expenseTypeId") REFERENCES "expense_type"("id");
      ALTER TABLE "monthly_closing" ADD CONSTRAINT "FK_0f0f2bb05c284237d520d78b3f2"
        FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE "personal_expense";
      DROP TABLE "invoice";
      DROP TABLE "operacional_pj";
      DROP TABLE "monthly_closing";
      DROP TABLE "expense_type";
      DROP TABLE "user";
    `);
  }
}
