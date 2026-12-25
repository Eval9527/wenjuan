import { randomUUID } from 'node:crypto';
import { ensureSqlSchema, sql } from '@/features/persistence/sql-client';
import type { SurveyResponseRecord, SurveyResponseValue } from '@/features/persistence/contracts';
import type { ChoiceOption, SurveyBlock, SurveyDocument } from '@/features/survey-schema/schema';

export type SurveyDraftRecord = {
  surveyId: string;
  version: number;
  document: SurveyDocument;
  savedAt: string;
};

export type PublishedSurveyRecord = {
  surveyId: string;
  version: number;
  document: SurveyDocument;
  publishedAt: string;
  closedAt?: string | null;
};

export type SurveyWorkspaceSnapshot = {
  ownerVisitorId: string | null;
  draft: SurveyDraftRecord;
  published: PublishedSurveyRecord | null;
  responseCount: number;
};

type DraftRow = {
  survey_id: string;
  current_version: number;
  draft_document: SurveyDocument;
  updated_at: Date | string;
};

type PublishedRow = {
  survey_id: string;
  published_version: number | null;
  published_document: SurveyDocument | null;
  published_at: Date | string | null;
  closed_at: Date | string | null;
};

export type SurveyListItem = {
  surveyId: string;
  title: string;
  currentVersion: number;
  updatedAt: string;
  publishedVersion: number | null;
  publishedAt: string | null;
  closedAt?: string | null;
  responseCount: number;
  isSample?: boolean;
};

export const SURVEY_CLOSED_CODE = 'SURVEY_CLOSED';
export const SURVEY_CLOSED_MESSAGE = '这份问卷已停止收集，暂不再接收新答卷。';

export class SurveyCollectionClosedError extends Error {
  readonly code = SURVEY_CLOSED_CODE;

  constructor(message = SURVEY_CLOSED_MESSAGE) {
    super(message);
    this.name = 'SurveyCollectionClosedError';
  }
}

function createShortSurveyId() {
  return `wj-${randomUUID().replace(/-/g, '').slice(0, 8)}`;
}

function cloneOption(option: ChoiceOption): ChoiceOption {
  return {
    ...option,
    id: `option-${randomUUID()}`
  };
}

function cloneBlock(block: SurveyBlock): SurveyBlock {
  const cloned = {
    ...block,
    id: `block-${randomUUID()}`
  };

  if ('options' in cloned) {
    return {
      ...cloned,
      options: cloned.options.map(cloneOption)
    };
  }

  return cloned;
}

function toIsoString(value: Date | string) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function saveSurveyDraft(input: {
  surveyId: string;
  version: number;
  document: SurveyDocument;
  ownerVisitorId?: string | null;
}): Promise<SurveyDraftRecord> {
  await ensureSqlSchema();

  const savedAt = new Date().toISOString();
  await sql(
    `
      insert into wenjuan_surveys (survey_id, title, current_version, draft_document, updated_at, created_at, owner_visitor_id)
      values ($1, $2, $3, $4::jsonb, $5::timestamptz, $5::timestamptz, $6)
      on conflict (survey_id) do update set
        title = excluded.title,
        current_version = greatest(wenjuan_surveys.current_version, excluded.current_version),
        draft_document = excluded.draft_document,
        updated_at = excluded.updated_at
    `,
    [
      input.surveyId,
      input.document.title,
      input.version,
      JSON.stringify(input.document),
      savedAt,
      input.ownerVisitorId ?? null
    ]
  );

  return {
    surveyId: input.surveyId,
    version: input.version,
    document: input.document,
    savedAt
  };
}

export async function getSurveyOwnership(surveyId: string): Promise<{ ownerVisitorId: string | null } | null> {
  await ensureSqlSchema();

  const result = await sql<{ owner_visitor_id: string | null }>(
    `
      select owner_visitor_id
      from wenjuan_surveys
      where survey_id = $1
      limit 1
    `,
    [surveyId]
  );
  const row = result.rows[0];

  return row ? { ownerVisitorId: row.owner_visitor_id ?? null } : null;
}

export async function getSurveyMeta(surveyId: string) {
  await ensureSqlSchema();
  const result = await sql<{
    survey_id: string;
    owner_visitor_id: string | null;
    published_version: number | null;
    closed_at: Date | string | null;
  }>(
    `select survey_id, owner_visitor_id, published_version, closed_at
     from wenjuan_surveys where survey_id = $1`,
    [surveyId]
  );
  const row = result.rows[0];
  if (!row) return null;

  return {
    surveyId: row.survey_id,
    ownerVisitorId: row.owner_visitor_id,
    publishedVersion: row.published_version,
    closedAt: row.closed_at ? toIsoString(row.closed_at) : null
  };
}

function toDraftRecord(row: DraftRow): SurveyDraftRecord {
  return {
    surveyId: row.survey_id,
    version: row.current_version,
    document: row.draft_document,
    savedAt: toIsoString(row.updated_at)
  };
}

function toPublishedRecord(row: PublishedRow | undefined): PublishedSurveyRecord | null {
  if (!row?.published_version || !row.published_document || !row.published_at) {
    return null;
  }

  return {
    surveyId: row.survey_id,
    version: row.published_version,
    document: row.published_document,
    publishedAt: toIsoString(row.published_at),
    closedAt: row.closed_at ? toIsoString(row.closed_at) : null
  };
}

export async function getLatestSurveyDraft(surveyId: string): Promise<SurveyDraftRecord | null> {
  await ensureSqlSchema();
  const result = await sql<DraftRow>(
    `
      select survey_id, current_version, draft_document, updated_at
      from wenjuan_surveys
      where survey_id = $1
      limit 1
    `,
    [surveyId]
  );
  const row = result.rows[0];
  return row ? toDraftRecord(row) : null;
}

export async function getPublishedSurvey(surveyId: string): Promise<PublishedSurveyRecord | null> {
  await ensureSqlSchema();
  const result = await sql<PublishedRow>(
    `
      select survey_id, published_version, published_document, published_at, closed_at
      from wenjuan_surveys
      where survey_id = $1
      limit 1
    `,
    [surveyId]
  );
  return toPublishedRecord(result.rows[0]);
}

export async function getPublishedSurveyWithMeta(surveyId: string) {
  await ensureSqlSchema();
  const result = await sql<PublishedRow & {
    owner_visitor_id: string | null;
    response_count: string | number;
  }>(
    `
      select s.survey_id, s.owner_visitor_id, s.published_version, s.published_document, s.published_at, s.closed_at,
             coalesce(r.response_count, 0) as response_count
      from wenjuan_surveys s
      left join (
        select survey_id, count(*) as response_count
        from wenjuan_responses
        where survey_id = $1
        group by survey_id
      ) r on r.survey_id = s.survey_id
      where s.survey_id = $1
    `,
    [surveyId]
  );
  const row = result.rows[0];
  if (!row) return null;

  return {
    ownerVisitorId: row.owner_visitor_id,
    published: toPublishedRecord(row),
    responseCount: Number(row.response_count)
  };
}

export async function getSurveyWorkspaceSnapshot(surveyId: string): Promise<SurveyWorkspaceSnapshot | null> {
  await ensureSqlSchema();
  // pg-mem requires explicit grouping for every projected survey column.
  const result = await sql<DraftRow & PublishedRow & {
    owner_visitor_id: string | null;
    response_count: string | number;
  }>(
    `
      select s.survey_id, s.owner_visitor_id, s.current_version, s.draft_document, s.updated_at,
             s.published_version, s.published_document, s.published_at, s.closed_at,
             count(r.response_id) as response_count
      from wenjuan_surveys s
      left join wenjuan_responses r on r.survey_id = s.survey_id
      where s.survey_id = $1
      group by s.survey_id, s.owner_visitor_id, s.current_version, s.draft_document, s.updated_at,
               s.published_version, s.published_document, s.published_at, s.closed_at
    `,
    [surveyId]
  );
  const row = result.rows[0];
  if (!row) return null;

  return {
    ownerVisitorId: row.owner_visitor_id,
    draft: toDraftRecord(row),
    published: toPublishedRecord(row),
    responseCount: Number(row.response_count)
  };
}

export async function publishSurveyDraft(surveyId: string): Promise<PublishedSurveyRecord> {
  await ensureSqlSchema();
  const publishedAt = new Date().toISOString();
  const result = await sql<{ published_version: number; published_document: SurveyDocument }>(
    `
      update wenjuan_surveys
      set title = draft_document ->> 'title',
          published_version = current_version,
          published_document = draft_document,
          published_at = $2::timestamptz
      where survey_id = $1
      returning published_version, published_document
    `,
    [surveyId, publishedAt]
  );
  const row = result.rows[0];
  if (!row) throw new Error('Survey draft not found');

  return {
    surveyId,
    version: row.published_version,
    document: row.published_document,
    publishedAt
  };
}

export async function getSurveyCopySource(surveyId: string) {
  await ensureSqlSchema();
  const result = await sql<{ owner_visitor_id: string | null; document: SurveyDocument }>(
    `
      select owner_visitor_id, coalesce(published_document, draft_document) as document
      from wenjuan_surveys
      where survey_id = $1
      limit 1
    `,
    [surveyId]
  );
  const row = result.rows[0];
  return row ? { ownerVisitorId: row.owner_visitor_id, document: row.document } : null;
}

export async function duplicateSurvey(
  surveyId: string,
  options: { ownerVisitorId?: string | null } = {}
): Promise<SurveyDraftRecord> {
  const source = await getSurveyCopySource(surveyId);
  if (!source) throw new Error('Survey draft not found');
  return duplicateSurveyDocument(source.document, options.ownerVisitorId ?? null);
}

export async function duplicateSurveyDocument(source: SurveyDocument, ownerVisitorId: string | null) {
  const now = new Date().toISOString();
  const nextSurveyId = createShortSurveyId();
  const document: SurveyDocument = {
    ...source,
    id: nextSurveyId,
    title: `${source.title} 副本`,
    blocks: source.blocks.map(cloneBlock),
    meta: {
      version: 1,
      createdAt: now,
      updatedAt: now
    }
  };

  return saveSurveyDraft({
    surveyId: nextSurveyId,
    version: document.meta.version,
    document,
    ownerVisitorId
  });
}

export async function deleteSurvey(surveyId: string): Promise<boolean> {
  await ensureSqlSchema();

  const result = await sql<{ survey_id: string }>(
    `
      delete from wenjuan_surveys
      where survey_id = $1
      returning survey_id
    `,
    [surveyId]
  );

  return (result.rowCount ?? result.rows.length) > 0;
}

export async function setSurveyCollectionClosed(
  surveyId: string,
  closed: boolean
): Promise<{ surveyId: string; closedAt: string | null } | null> {
  await ensureSqlSchema();

  const result = await sql<{ survey_id: string; closed_at: Date | string | null }>(
    closed
      ? `
          update wenjuan_surveys
          set closed_at = now()
          where survey_id = $1
            and published_version is not null
          returning survey_id, closed_at
        `
      : `
          update wenjuan_surveys
          set closed_at = null
          where survey_id = $1
            and published_version is not null
          returning survey_id, closed_at
        `,
    [surveyId]
  );
  const row = result.rows[0];

  if (!row) {
    return null;
  }

  return {
    surveyId: row.survey_id,
    closedAt: row.closed_at ? toIsoString(row.closed_at) : null
  };
}

export async function submitSurveyResponse(
  surveyId: string,
  answers: Record<string, SurveyResponseValue>,
  options?: { published?: PublishedSurveyRecord }
): Promise<SurveyResponseRecord> {
  await ensureSqlSchema();

  const published = options?.published ?? await getPublishedSurvey(surveyId);
  if (!published || published.surveyId !== surveyId) {
    throw new Error('Published survey not found');
  }

  if (published.closedAt) {
    throw new SurveyCollectionClosedError();
  }

  const response: SurveyResponseRecord = {
    id: `resp-${randomUUID()}`,
    surveyId,
    version: published.version,
    answers,
    submittedAt: new Date().toISOString()
  };

  // Collection may close while the caller validates answers and checks quotas.
  const inserted = await sql(
    `
      insert into wenjuan_responses (response_id, survey_id, version, answers, submitted_at)
      select $1, survey_id, published_version, $4::jsonb, $5::timestamptz
      from wenjuan_surveys
      where survey_id = $2 and published_version = $3 and closed_at is null
      returning response_id
    `,
    [response.id, response.surveyId, response.version, JSON.stringify(response.answers), response.submittedAt]
  );
  if (!inserted.rows.length) {
    const meta = await getSurveyMeta(surveyId);
    if (meta?.closedAt) throw new SurveyCollectionClosedError();
    throw new Error('Published survey not found');
  }

  return response;
}

export async function insertSeedSurveyResponses(
  surveyId: string,
  version: number,
  responses: Array<{ id: string; answers: Record<string, SurveyResponseValue>; submittedAt: string }>
) {
  if (!responses.length) {
    return;
  }

  await ensureSqlSchema();

  const values = responses
    .map((_, index) => `($${index * 3 + 3}, $1, $2, $${index * 3 + 4}::jsonb, $${index * 3 + 5}::timestamptz)`)
    .join(', ');

  await sql(
    `
      insert into wenjuan_responses (response_id, survey_id, version, answers, submitted_at)
      values ${values}
      on conflict (response_id) do nothing
    `,
    [
      surveyId,
      version,
      ...responses.flatMap((response) => [response.id, JSON.stringify(response.answers), response.submittedAt])
    ]
  );
}

export async function deleteSurveyResponses(responseIds: string[]) {
  if (!responseIds.length) {
    return;
  }

  await ensureSqlSchema();

  const placeholders = responseIds.map((_, index) => `$${index + 1}`).join(', ');
  await sql(`delete from wenjuan_responses where response_id in (${placeholders})`, responseIds);
}

export async function countSurveyResponses(surveyId: string): Promise<number> {
  await ensureSqlSchema();
  const result = await sql<{ count: string | number }>(
    'select count(*) as count from wenjuan_responses where survey_id = $1',
    [surveyId]
  );
  return Number(result.rows[0].count);
}

export async function listSurveyResponses(surveyId: string): Promise<SurveyResponseRecord[]> {
  return querySurveyResponses(surveyId);
}

export async function listRecentSurveyResponses(surveyId: string, limit: number): Promise<SurveyResponseRecord[]> {
  return querySurveyResponses(surveyId, limit);
}

async function querySurveyResponses(surveyId: string, limit?: number): Promise<SurveyResponseRecord[]> {
  await ensureSqlSchema();

  const result = await sql<{
    response_id: string;
    survey_id: string;
    version: number;
    answers: Record<string, SurveyResponseValue>;
    submitted_at: Date | string;
  }>(
    `
      select response_id, survey_id, version, answers, submitted_at
      from wenjuan_responses
      where survey_id = $1
      order by submitted_at desc
      ${limit === undefined ? '' : 'limit $2'}
    `,
    limit === undefined ? [surveyId] : [surveyId, limit]
  );

  return result.rows.map((row) => ({
    id: row.response_id,
    surveyId: row.survey_id,
    version: row.version,
    answers: row.answers,
    submittedAt: toIsoString(row.submitted_at)
  }));
}

type SurveyListRow = {
  survey_id: string;
  owner_visitor_id: string | null;
  title: string;
  current_version: number;
  updated_at: Date | string;
  published_version: number | null;
  published_at: Date | string | null;
  closed_at: Date | string | null;
  response_count: string | number;
};

async function querySurveyDrafts(ownerVisitorIds?: string[]) {
  await ensureSqlSchema();

  // Explicit boolean comparison avoids pg-mem treating an indexed ANY array as one scalar.
  const result = await sql<SurveyListRow>(
    `
    select
      surveys.survey_id,
      surveys.owner_visitor_id,
      surveys.title,
      surveys.current_version,
      surveys.updated_at,
      surveys.published_version,
      surveys.published_at,
      surveys.closed_at,
      count(responses.response_id) as response_count
    from wenjuan_surveys surveys
    left join wenjuan_responses responses on responses.survey_id = surveys.survey_id
    ${ownerVisitorIds ? 'where (surveys.owner_visitor_id = any($1::text[])) = true' : ''}
    group by surveys.survey_id, surveys.owner_visitor_id, surveys.title, surveys.current_version, surveys.updated_at,
             surveys.published_version, surveys.published_at, surveys.closed_at
    order by surveys.updated_at desc
  `,
    ownerVisitorIds ? [ownerVisitorIds] : []
  );

  return result.rows;
}

function toSurveyListItem(row: SurveyListRow): SurveyListItem {
  return {
    surveyId: row.survey_id,
    title: row.title,
    currentVersion: row.current_version,
    updatedAt: toIsoString(row.updated_at),
    publishedVersion: row.published_version,
    publishedAt: row.published_at ? toIsoString(row.published_at) : null,
    closedAt: row.closed_at ? toIsoString(row.closed_at) : null,
    responseCount: Number(row.response_count)
  };
}

export async function listSurveyDraftsByOwners(
  ownerVisitorIds: string[]
): Promise<Array<SurveyListItem & { ownerVisitorId: string | null }>> {
  if (!ownerVisitorIds.length) return [];
  const rows = await querySurveyDrafts(ownerVisitorIds);
  return rows.map((row) => ({ ...toSurveyListItem(row), ownerVisitorId: row.owner_visitor_id }));
}

export async function listSurveyDrafts(options: { ownerVisitorId?: string } = {}): Promise<SurveyListItem[]> {
  const rows = await querySurveyDrafts(options.ownerVisitorId === undefined ? undefined : [options.ownerVisitorId]);
  return rows.map(toSurveyListItem);
}
