import { DEMO_SAMPLE_OWNER_ID } from '@/features/demo-mode/samples';
import { getDemoModeConfig } from '@/features/demo-mode/config';
import { ensureSqlSchema, sql } from '@/features/persistence/sql-client';

export type DemoCleanupResult =
  | {
      cleaned: false;
      reason:
        | 'demo-disabled'
        | 'already-cleaned-today'
        | 'database-capacity-not-configured'
        | 'below-cleanup-threshold'
        | 'not-enough-surveys';
      deletedUsageEvents: number;
      cutoff: string;
    }
  | {
      cleaned: true;
      reason: 'database-capacity';
      deletedSurveys: number;
      deletedUsageEvents: number;
      cutoff: string;
      surveyCount: number;
      databaseSizeBytes: number;
    };

const LAST_CLEANUP_KEY = 'last_cleanup_utc_day';
const DAY_MS = 24 * 60 * 60 * 1000;
let lastCleanedUtcDay: string | null = null;
let cleanupInProgress: Promise<DemoCleanupResult> | null = null;

export function resetDemoCleanupCacheForTests() {
  lastCleanedUtcDay = null;
  cleanupInProgress = null;
}

function toUtcDay(now: Date) {
  return now.toISOString().slice(0, 10);
}

function toCutoff(now: Date, ttlDays: number) {
  return new Date(now.getTime() - ttlDays * DAY_MS).toISOString();
}

async function getDatabaseSizeBytes() {
  const result = await sql<{ bytes: string | number }>('select pg_database_size(current_database()) as bytes');
  const bytes = Number(result.rows[0]?.bytes ?? 0);
  return Number.isFinite(bytes) ? bytes : null;
}

async function markCleanupCompleted(today: string, now: Date) {
  await sql(
    `
      insert into wenjuan_demo_maintenance (key, value, updated_at)
      values ($1, $2, $3::timestamptz)
      on conflict (key) do update set
        value = excluded.value,
        updated_at = excluded.updated_at
    `,
    [LAST_CLEANUP_KEY, today, now.toISOString()]
  );
}

export async function runDemoDataCleanupIfNeeded(now = new Date()): Promise<DemoCleanupResult> {
  const config = getDemoModeConfig();
  const cutoff = toCutoff(now, config.dataTtlDays);
  if (!config.enabled) {
    return { cleaned: false, reason: 'demo-disabled', deletedUsageEvents: 0, cutoff };
  }

  const today = toUtcDay(now);
  // Concurrent cold requests must not each delete a batch of surveys.
  while (cleanupInProgress) {
    await cleanupInProgress;
  }
  if (lastCleanedUtcDay === today) {
    return { cleaned: false, reason: 'already-cleaned-today', deletedUsageEvents: 0, cutoff };
  }

  cleanupInProgress = checkAndCleanDemoData(now, today, cutoff, config);
  try {
    const result = await cleanupInProgress;
    lastCleanedUtcDay = today;
    return result;
  } finally {
    cleanupInProgress = null;
  }
}

async function checkAndCleanDemoData(
  now: Date,
  today: string,
  cutoff: string,
  config: ReturnType<typeof getDemoModeConfig>
): Promise<DemoCleanupResult> {
  await ensureSqlSchema();
  const previous = await sql<{ value: string }>(
    'select value from wenjuan_demo_maintenance where key = $1 limit 1',
    [LAST_CLEANUP_KEY]
  );

  if (previous.rows[0]?.value === today) {
    return { cleaned: false, reason: 'already-cleaned-today', deletedUsageEvents: 0, cutoff };
  }

  const deletedUsageEvents = await sql(
    'delete from wenjuan_demo_usage_events where created_at < $1::timestamptz',
    [cutoff]
  );

  if (!config.dbMaxBytes) {
    await markCleanupCompleted(today, now);
    return {
      cleaned: false,
      reason: 'database-capacity-not-configured',
      deletedUsageEvents: deletedUsageEvents.rowCount ?? 0,
      cutoff
    };
  }

  const databaseSizeBytes = await getDatabaseSizeBytes();
  if (databaseSizeBytes === null || databaseSizeBytes / config.dbMaxBytes < config.dbUsageCleanupThreshold) {
    await markCleanupCompleted(today, now);
    return {
      cleaned: false,
      reason: 'below-cleanup-threshold',
      deletedUsageEvents: deletedUsageEvents.rowCount ?? 0,
      cutoff
    };
  }

  const surveyCountResult = await sql<{ count: string | number }>(
    'select count(*) as count from wenjuan_surveys where owner_visitor_id is null or owner_visitor_id <> $1',
    [DEMO_SAMPLE_OWNER_ID]
  );
  const surveyCount = Number(surveyCountResult.rows[0]?.count ?? 0);
  if (!Number.isFinite(surveyCount) || surveyCount <= config.minSurveysBeforeCleanup) {
    await markCleanupCompleted(today, now);
    return {
      cleaned: false,
      reason: 'not-enough-surveys',
      deletedUsageEvents: deletedUsageEvents.rowCount ?? 0,
      cutoff
    };
  }

  const maxDeletable = Math.max(0, surveyCount - config.minSurveysToKeep);
  if (maxDeletable === 0) {
    await markCleanupCompleted(today, now);
    return {
      cleaned: false,
      reason: 'not-enough-surveys',
      deletedUsageEvents: deletedUsageEvents.rowCount ?? 0,
      cutoff
    };
  }

  const deleteCount = Math.min(maxDeletable, Math.max(1, Math.ceil(maxDeletable * config.cleanupBatchRatio)));
  const candidates = await sql<{ survey_id: string }>(
    `
      select survey_id
      from wenjuan_surveys
      where owner_visitor_id is null or owner_visitor_id <> $2
      order by created_at asc, survey_id asc
      limit $1
    `,
    [deleteCount, DEMO_SAMPLE_OWNER_ID]
  );
  const candidateIds = candidates.rows.map((row) => row.survey_id);
  const candidatePlaceholders = candidateIds.map((_, index) => `$${index + 1}`).join(', ');
  const deletedSurveys = await sql<{ survey_id: string }>(
    `delete from wenjuan_surveys where survey_id in (${candidatePlaceholders}) returning survey_id`,
    candidateIds
  );

  await markCleanupCompleted(today, now);

  return {
    cleaned: true,
    reason: 'database-capacity',
    deletedSurveys: deletedSurveys.rowCount ?? deletedSurveys.rows.length,
    deletedUsageEvents: deletedUsageEvents.rowCount ?? 0,
    cutoff,
    surveyCount,
    databaseSizeBytes
  };
}
