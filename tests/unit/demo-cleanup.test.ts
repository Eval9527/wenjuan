import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useSqlTestDatabase } from '../helpers/sql-test-db';
import { runDemoDataCleanupIfNeeded } from '@/features/demo-mode/cleanup';
import { demoSampleCatalog, ensureDemoSamples } from '@/features/demo-mode/samples';
import { sql } from '@/features/persistence/sql-client';
import { getLatestSurveyDraft, saveSurveyDraft } from '@/features/persistence/repository';
import { createEmptySurvey } from '@/features/survey-schema/factories';

const DEMO_ENV_KEYS = [
  'WENJUAN_DEMO_MODE',
  'WENJUAN_DEMO_DATA_TTL_DAYS',
  'WENJUAN_DEMO_DB_MAX_BYTES',
  'WENJUAN_DEMO_MIN_SURVEYS_BEFORE_CLEANUP',
  'WENJUAN_DEMO_MIN_SURVEYS_TO_KEEP',
  'WENJUAN_DEMO_CLEANUP_BATCH_RATIO'
] as const;

describe('demo data cleanup', () => {
  useSqlTestDatabase();

  beforeEach(() => {
    process.env.WENJUAN_DEMO_MODE = 'true';
    process.env.WENJUAN_DEMO_DATA_TTL_DAYS = '1';
  });

  afterEach(() => {
    for (const key of DEMO_ENV_KEYS) {
      delete process.env[key];
    }
  });

  it('keeps old surveys when the database is below its capacity threshold', async () => {
    await saveSurveyDraft({ surveyId: 'old-survey', version: 1, document: createEmptySurvey({ id: 'old-survey' }) });
    await sql(
      `update wenjuan_surveys set created_at = $2::timestamptz, updated_at = $2::timestamptz where survey_id = $1`,
      ['old-survey', '2026-05-20T00:00:00.000Z']
    );
    await sql(
      `insert into wenjuan_demo_usage_events (event_type, visitor_id, ip_hash, survey_id, created_at)
       values ($1, $2, $3, $4, $5::timestamptz), ($6, $7, $8, $9, $10::timestamptz)`,
      [
        'ai',
        'vis_old',
        'ip_old',
        'old-survey',
        '2026-05-20T00:00:00.000Z',
        'ai',
        'vis_fresh',
        'ip_fresh',
        'old-survey',
        '2026-05-22T00:00:00.000Z'
      ]
    );

    process.env.WENJUAN_DEMO_DB_MAX_BYTES = '1000000000';
    const firstRun = await runDemoDataCleanupIfNeeded(new Date('2026-05-22T12:00:00.000Z'));

    expect(firstRun).toMatchObject({ cleaned: false, reason: 'below-cleanup-threshold', deletedUsageEvents: 1 });
    expect(await getLatestSurveyDraft('old-survey')).not.toBeNull();
  });

  it('deletes the oldest batch only after capacity and survey-count thresholds are reached', async () => {
    process.env.WENJUAN_DEMO_DB_MAX_BYTES = '500000000';
    process.env.WENJUAN_DEMO_MIN_SURVEYS_BEFORE_CLEANUP = '2';
    process.env.WENJUAN_DEMO_MIN_SURVEYS_TO_KEEP = '1';
    process.env.WENJUAN_DEMO_CLEANUP_BATCH_RATIO = '0.5';

    await saveSurveyDraft({ surveyId: 'old-survey', version: 1, document: createEmptySurvey({ id: 'old-survey' }) });
    await saveSurveyDraft({ surveyId: 'middle-survey', version: 1, document: createEmptySurvey({ id: 'middle-survey' }) });
    await saveSurveyDraft({ surveyId: 'fresh-survey', version: 1, document: createEmptySurvey({ id: 'fresh-survey' }) });
    await sql(
      `update wenjuan_surveys set created_at = $2::timestamptz, updated_at = $2::timestamptz where survey_id = $1`,
      ['old-survey', '2026-05-20T00:00:00.000Z']
    );
    await sql(
      `update wenjuan_surveys set created_at = $2::timestamptz, updated_at = $2::timestamptz where survey_id = $1`,
      ['middle-survey', '2026-05-21T00:00:00.000Z']
    );

    const firstRun = await runDemoDataCleanupIfNeeded(new Date('2026-05-22T12:00:00.000Z'));

    expect(firstRun).toMatchObject({
      cleaned: true,
      reason: 'database-capacity',
      deletedSurveys: 1,
      surveyCount: 3,
      databaseSizeBytes: 450000000
    });
    expect(await getLatestSurveyDraft('old-survey')).toBeNull();
    expect(await getLatestSurveyDraft('middle-survey')).not.toBeNull();
    expect(await getLatestSurveyDraft('fresh-survey')).not.toBeNull();

    const secondRunSameDay = await runDemoDataCleanupIfNeeded(new Date('2026-05-22T13:00:00.000Z'));
    expect(secondRunSameDay).toMatchObject({ cleaned: false, reason: 'already-cleaned-today' });

    const nextDayRun = await runDemoDataCleanupIfNeeded(new Date('2026-05-23T00:00:00.000Z'));
    expect(nextDayRun).toMatchObject({ cleaned: false, reason: 'not-enough-surveys' });
    expect(await getLatestSurveyDraft('middle-survey')).not.toBeNull();
    expect(await getLatestSurveyDraft('fresh-survey')).not.toBeNull();
  });

  it('never counts or deletes the shared sample surveys', async () => {
    process.env.WENJUAN_DEMO_DB_MAX_BYTES = '500000000';
    process.env.WENJUAN_DEMO_MIN_SURVEYS_BEFORE_CLEANUP = '1';
    process.env.WENJUAN_DEMO_MIN_SURVEYS_TO_KEEP = '1';
    process.env.WENJUAN_DEMO_CLEANUP_BATCH_RATIO = '1';

    await ensureDemoSamples();
    await saveSurveyDraft({ surveyId: 'old-survey', version: 1, document: createEmptySurvey({ id: 'old-survey' }) });
    await saveSurveyDraft({ surveyId: 'fresh-survey', version: 1, document: createEmptySurvey({ id: 'fresh-survey' }) });
    await sql(`update wenjuan_surveys set created_at = $1::timestamptz where survey_id <> 'fresh-survey'`, [
      '2026-05-20T00:00:00.000Z'
    ]);

    const run = await runDemoDataCleanupIfNeeded(new Date('2026-05-22T12:00:00.000Z'));

    expect(run).toMatchObject({ cleaned: true, deletedSurveys: 1, surveyCount: 2 });
    expect(await getLatestSurveyDraft('old-survey')).toBeNull();
    for (const sample of demoSampleCatalog) {
      expect(await getLatestSurveyDraft(sample.surveyId)).not.toBeNull();
    }
  });
});
