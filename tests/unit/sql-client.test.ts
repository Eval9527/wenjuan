import pg from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPgPoolConfig, ensureSqlSchema, resetSqlClientForTests, setSqlPoolForTests } from '@/features/persistence/sql-client';

describe('sql client pool config', () => {
  afterEach(async () => {
    await resetSqlClientForTests();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('strips sslmode=require from pg connection strings and passes SSL explicitly', () => {
    const config = buildPgPoolConfig('postgresql://user:pass@example.supabase.com:6543/postgres?sslmode=require');

    expect(config.connectionString).toBe('postgresql://user:pass@example.supabase.com:6543/postgres');
    expect(config.ssl).toEqual({ rejectUnauthorized: false });
  });

  it('does not enable SSL for plain local postgres urls', () => {
    const config = buildPgPoolConfig('postgresql://user:pass@localhost:5432/postgres');

    expect(config.connectionString).toBe('postgresql://user:pass@localhost:5432/postgres');
    expect(config.ssl).toBeUndefined();
  });

  it('shares one production DDL request across concurrent callers and migrates columns before indexing', async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost/wenjuan_test');
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    vi.spyOn(pg.Pool.prototype, 'query').mockImplementation(query);

    await Promise.all([ensureSqlSchema(), ensureSqlSchema()]);
    await ensureSqlSchema();

    expect(query).toHaveBeenCalledTimes(1);
    const batch = query.mock.calls[0][0] as string;
    expect(batch).toContain('create table if not exists wenjuan_surveys');
    expect(batch).toContain('add column if not exists owner_visitor_id');
    expect(batch).toContain('add column if not exists closed_at');
    expect(batch).toContain('create index if not exists wenjuan_surveys_owner_idx');
    expect(batch).toContain('create index if not exists wenjuan_responses_survey_submitted_idx on wenjuan_responses (survey_id, submitted_at desc)');
    expect(batch).toContain('create index if not exists wenjuan_demo_usage_events_type_created_idx on wenjuan_demo_usage_events (event_type, created_at)');
    expect(batch.indexOf('add column if not exists owner_visitor_id')).toBeLessThan(batch.indexOf('create index'));
    for (const table of ['wenjuan_responses', 'wenjuan_demo_usage_events', 'wenjuan_demo_maintenance']) {
      expect(batch).toContain(`create table if not exists ${table}`);
    }
  });

  it('retries transient terminated connections while preparing the schema', async () => {
    const query = vi.fn()
      .mockRejectedValueOnce(new Error('Connection terminated unexpectedly'))
      .mockResolvedValue({ rows: [], rowCount: 0 });

    setSqlPoolForTests({
      query
    });

    await expect(ensureSqlSchema()).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(10);
    expect(query.mock.calls[0][0]).toContain('create table if not exists wenjuan_surveys');
    expect(query.mock.calls[1][0]).toContain('create table if not exists wenjuan_surveys');
  });

  it('keeps retrying repeated transient schema connection drops before succeeding', async () => {
    const query = vi.fn()
      .mockRejectedValueOnce(new Error('Connection terminated unexpectedly'))
      .mockRejectedValueOnce(new Error('server closed the connection unexpectedly'))
      .mockResolvedValue({ rows: [], rowCount: 0 });

    setSqlPoolForTests({
      query
    });

    await expect(ensureSqlSchema()).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(11);
    expect(query.mock.calls[0][0]).toContain('create table if not exists wenjuan_surveys');
    expect(query.mock.calls[1][0]).toContain('create table if not exists wenjuan_surveys');
    expect(query.mock.calls[2][0]).toContain('create table if not exists wenjuan_surveys');
  });

  it('allows schema preparation to retry after a failed attempt', async () => {
    const query = vi.fn()
      .mockRejectedValueOnce(new Error('syntax error'))
      .mockResolvedValue({ rows: [], rowCount: 0 });

    setSqlPoolForTests({
      query
    });

    await expect(ensureSqlSchema()).rejects.toThrow('syntax error');
    await expect(ensureSqlSchema()).resolves.toBeUndefined();
  });
});
