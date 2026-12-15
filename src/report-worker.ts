import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ReportWorker } from './apps/reports/report.worker';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  app.enableShutdownHooks();
  await app.get(ReportWorker).start();
}

bootstrap().catch((error: unknown) => {
  Logger.error(error, 'ReportWorkerBootstrap');
  process.exit(1);
});
