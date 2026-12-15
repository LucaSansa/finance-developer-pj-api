import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateReportJob1797042542492 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
    CREATE TABLE "report_job" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT now(),
      "deleted_at" TIMESTAMP WITH TIME ZONE,
      "userId" uuid NOT NULL,
      "closingId" uuid NOT NULL,
      "format" character varying(3) NOT NULL,
      "status" character varying(16) NOT NULL DEFAULT 'queued',
      "attempts" integer NOT NULL DEFAULT 0,
      "nextPublishAt" TIMESTAMP WITH TIME ZONE NOT NULL,
      "lastPublishedAt" TIMESTAMP WITH TIME ZONE,
      "storageKey" character varying,
      "dataReadAt" TIMESTAMP WITH TIME ZONE,
      "expiresAt" TIMESTAMP WITH TIME ZONE,
      CONSTRAINT "PK_report_job" PRIMARY KEY ("id"),
      CONSTRAINT "CHK_report_job_format" CHECK ("format" IN ('pdf', 'csv')),
      CONSTRAINT "CHK_report_job_status"
        CHECK ("status" IN ('queued', 'processing', 'completed', 'failed')),
      CONSTRAINT "FK_report_job_user"
        FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_report_job_closing"
        FOREIGN KEY ("closingId") REFERENCES "monthly_closing"("id") ON DELETE CASCADE
    )
  `);
    await queryRunner.query(`
    CREATE INDEX "IDX_report_job_status_next_publish_at"
    ON "report_job" ("status", "nextPublishAt")
  `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "IDX_report_job_status_next_publish_at"`,
    );
    await queryRunner.query(`DROP TABLE "report_job"`);
  }
}
