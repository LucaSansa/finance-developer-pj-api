import { join } from 'path';
import { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';

export function getDatabaseOptions(): PostgresConnectionOptions {
  return {
    type: 'postgres',
    uuidExtension: 'uuid-ossp',
    host: process.env.POSTGRES_HOST,
    port: Number(process.env.POSTGRES_PORT),
    username: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    database: process.env.POSTGRES_DB,
    synchronize: false,
    migrations: [join(__dirname, '..', 'migrations', '*{.ts,.js}')],
  };
}
