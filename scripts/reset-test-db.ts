import { config } from 'dotenv';
import { DataSource } from 'typeorm';
import { getDatabaseOptions } from '../src/database/typeorm.config';

const result = config({ path: '.env.test', override: true });

if (result.error) {
  throw result.error;
}

if (
  process.env.NODE_ENV !== 'test' ||
  !['localhost', '127.0.0.1'].includes(process.env.POSTGRES_HOST ?? '') ||
  process.env.POSTGRES_PORT !== '5433' ||
  process.env.POSTGRES_USER !== 'postgres' ||
  process.env.POSTGRES_DB !== 'nestdb_test'
) {
  throw new Error('Configuração inesperada para o banco local de testes.');
}

async function prepareTestDatabase(): Promise<void> {
  const dataSource = new DataSource(getDatabaseOptions());

  await dataSource.initialize();
  try {
    const migrations = await dataSource.runMigrations();
    console.log(`Migrations aplicadas: ${migrations.length}`);
  } finally {
    await dataSource.destroy();
  }
}

prepareTestDatabase().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
