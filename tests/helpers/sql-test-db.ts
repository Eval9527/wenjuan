import { afterEach, beforeEach } from 'vitest';
import { DataType, newDb } from 'pg-mem';
import { resetDemoUsageStoreForTests } from '@/features/demo-mode/quota';
import { resetSqlClientForTests, setSqlPoolForTests } from '@/features/persistence/sql-client';

export function useSqlTestDatabase() {
  beforeEach(() => {
    const db = newDb({ autoCreateForeignKeyIndices: true });
    db.public.registerFunction({
      name: 'current_database',
      returns: DataType.text,
      implementation: () => 'wenjuan_test'
    });
    db.public.registerFunction({
      name: 'pg_database_size',
      args: [DataType.text],
      returns: DataType.bigint,
      implementation: () => 450_000_000
    });
    const pg = db.adapters.createPg();
    setSqlPoolForTests(new pg.Pool());
    resetDemoUsageStoreForTests();
  });

  afterEach(async () => {
    resetDemoUsageStoreForTests();
    await resetSqlClientForTests();
  });
}
