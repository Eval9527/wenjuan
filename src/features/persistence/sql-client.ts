import pg, { type PoolConfig, type QueryResult, type QueryResultRow } from 'pg';

const { Pool } = pg;

type Queryable = {
  query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
  end?: () => Promise<void>;
};

let pool: Queryable | null = null;
let poolUrl: string | null = null;
let testPool: Queryable | null = null;
let schemaReady: Promise<void> | null = null;
const MAX_TRANSIENT_QUERY_ATTEMPTS = 4;
const TRANSIENT_QUERY_RETRY_DELAY_MS = 120;

function normalizeDatabaseUrl(databaseUrl: string) {
  const url = new URL(databaseUrl);
  const sslMode = url.searchParams.get('sslmode');
  const shouldUseSsl = sslMode === 'require' || databaseUrl.includes('supabase.com');

  if (sslMode === 'require') {
    url.searchParams.delete('sslmode');
  }

  const normalizedUrl = url.toString();

  return {
    connectionString: normalizedUrl.endsWith('?') ? normalizedUrl.slice(0, -1) : normalizedUrl,
    shouldUseSsl
  };
}

export function buildPgPoolConfig(databaseUrl: string): PoolConfig {
  const normalized = normalizeDatabaseUrl(databaseUrl);

  return {
    connectionString: normalized.connectionString,
    max: 5,
    ssl: normalized.shouldUseSsl ? { rejectUnauthorized: false } : undefined
  };
}

function createPool(databaseUrl: string) {
  return new Pool(buildPgPoolConfig(databaseUrl));
}

function wait(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function getPool() {
  if (testPool) {
    return testPool;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required for Wenjuan SQL storage');
  }

  if (!pool || poolUrl !== databaseUrl) {
    void pool?.end?.();
    pool = createPool(databaseUrl);
    poolUrl = databaseUrl;
    schemaReady = null;
  }

  return pool;
}

export async function sql<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []) {
  for (let attempt = 1; attempt <= MAX_TRANSIENT_QUERY_ATTEMPTS; attempt += 1) {
    try {
      return await getPool().query<T>(text, params);
    } catch (error) {
      if (attempt >= MAX_TRANSIENT_QUERY_ATTEMPTS || !isTransientConnectionError(error)) {
        throw error;
      }

      if (!testPool && pool) {
        const stalePool = pool;
        pool = null;
        poolUrl = null;
        schemaReady = null;
        await stalePool.end?.().catch(() => undefined);
      }

      if (!testPool) {
        await wait(TRANSIENT_QUERY_RETRY_DELAY_MS * attempt);
      }
    }
  }

  throw new Error('SQL query failed');
}

export async function ensureSqlSchema() {
  schemaReady ??= (async () => {
    const surveys = `
      create table if not exists wenjuan_surveys (
        survey_id text primary key,
        title text not null,
        current_version integer not null,
        draft_document jsonb not null,
        updated_at timestamptz not null,
        published_version integer null,
        published_document jsonb null,
        published_at timestamptz null,
        closed_at timestamptz null,
        created_at timestamptz not null default now(),
        owner_visitor_id text null
      )
    `;

    const addOwner = 'alter table wenjuan_surveys add column if not exists owner_visitor_id text null';
    const addClosedAt = 'alter table wenjuan_surveys add column if not exists closed_at timestamptz null';
    const ownerIndex = 'create index if not exists wenjuan_surveys_owner_idx on wenjuan_surveys (owner_visitor_id)';
    const responses = `
      create table if not exists wenjuan_responses (
        response_id text primary key,
        survey_id text not null references wenjuan_surveys(survey_id) on delete cascade,
        version integer not null,
        answers jsonb not null,
        submitted_at timestamptz not null
      )
    `;
    const responseIndex = 'create index if not exists wenjuan_responses_survey_submitted_idx on wenjuan_responses (survey_id, submitted_at desc)';

    const usageEvents = `
      create table if not exists wenjuan_demo_usage_events (
        id bigserial primary key,
        event_type text not null,
        visitor_id text null,
        ip_hash text null,
        survey_id text null,
        created_at timestamptz not null
      )
    `;
    const usageIndex = 'create index if not exists wenjuan_demo_usage_events_type_created_idx on wenjuan_demo_usage_events (event_type, created_at)';

    const maintenance = `
      create table if not exists wenjuan_demo_maintenance (
        key text primary key,
        value text not null,
        updated_at timestamptz not null
      )
    `;

    // Older databases need the owner column before the corresponding index.
    const statements = [
      surveys, addOwner, addClosedAt, ownerIndex, responses, responseIndex, usageEvents, usageIndex, maintenance
    ];
    if (!testPool) {
      await sql(statements.join(';\n'));
      return;
    }

    // The in-memory adapter receives one statement per query.
    for (const statement of statements) {
      await sql(statement);
    }
  })();

  try {
    await schemaReady;
  } catch (error) {
    schemaReady = null;
    throw error;
  }
}

function isTransientConnectionError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  return /connection terminated unexpectedly|connection terminated|server closed the connection unexpectedly|connection reset|econnreset|terminating connection/i.test(error.message);
}

export function setSqlPoolForTests(nextPool: Queryable) {
  testPool = nextPool;
  schemaReady = null;
}

export async function resetSqlClientForTests() {
  schemaReady = null;

  if (testPool) {
    await testPool.end?.();
    testPool = null;
  }

  if (pool) {
    await pool.end?.();
    pool = null;
    poolUrl = null;
  }
}
