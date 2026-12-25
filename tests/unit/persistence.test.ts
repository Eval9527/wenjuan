import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSqlTestDatabase } from '../helpers/sql-test-db';
import { GET as getSurvey } from '@/app/api/surveys/[surveyId]/route';
import { listSurveysInScope } from '@/features/demo-mode/access';
import { DEMO_SAMPLE_OWNER_ID } from '@/features/demo-mode/samples';
import * as sqlClient from '@/features/persistence/sql-client';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import {
  countSurveyResponses,
  duplicateSurvey,
  getPublishedSurvey,
  getPublishedSurveyWithMeta,
  getLatestSurveyDraft,
  getSurveyMeta,
  getSurveyWorkspaceSnapshot,
  listSurveyDrafts,
  listSurveyDraftsByOwners,
  listSurveyResponses,
  publishSurveyDraft,
  setSurveyCollectionClosed,
  submitSurveyResponse,
  saveSurveyDraft
} from '@/features/persistence/repository';

describe('survey repository', () => {
  useSqlTestDatabase();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads metadata, a frozen publication with totals, or a count in one query each', async () => {
    const surveyId = 'demo';
    expect(await getSurveyMeta(surveyId)).toBeNull();
    expect(await getPublishedSurveyWithMeta(surveyId)).toBeNull();
    expect(await countSurveyResponses(surveyId)).toBe(0);
    const document = createEmptySurvey({ id: surveyId });
    await saveSurveyDraft({ surveyId, version: 1, document, ownerVisitorId: 'alice' });
    expect(await getSurveyMeta(surveyId)).toEqual({
      surveyId, ownerVisitorId: 'alice', publishedVersion: null, closedAt: null
    });
    expect(await getPublishedSurveyWithMeta(surveyId)).toEqual({
      ownerVisitorId: 'alice', published: null, responseCount: 0
    });

    const published = await publishSurveyDraft(surveyId);
    const query = vi.spyOn(sqlClient, 'sql');
    await submitSurveyResponse(surveyId, {}, { published });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain('insert into wenjuan_responses');

    const closed = await setSurveyCollectionClosed(surveyId, true);
    await expect(submitSurveyResponse(surveyId, {}, { published })).rejects.toMatchObject({ code: 'SURVEY_CLOSED' });
    await saveSurveyDraft({ surveyId, version: 2, document: { ...document, title: '草稿' } });
    expect((await duplicateSurvey(surveyId)).document.title).toBe(`${document.title} 副本`);

    query.mockClear();
    expect(await getSurveyMeta(surveyId)).toEqual({
      surveyId, ownerVisitorId: 'alice', publishedVersion: 1, closedAt: closed?.closedAt
    });
    expect(await getPublishedSurveyWithMeta(surveyId)).toEqual({
      ownerVisitorId: 'alice', published: { ...published, closedAt: closed?.closedAt }, responseCount: 1
    });
    expect(await countSurveyResponses(surveyId)).toBe(1);
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[0][0]).not.toContain('document');
    expect(query.mock.calls[1][0]).not.toMatch(/draft_document|answers/);
    expect(query.mock.calls[2][0]).toContain('count(*)');
  });

  it('loads ownership, the draft, a frozen publication and only the response count in one query', async () => {
    expect(await getSurveyWorkspaceSnapshot('missing')).toBeNull();
    const document = createEmptySurvey({ id: 'demo' });
    const first = await saveSurveyDraft({ surveyId: 'demo', version: 1, document, ownerVisitorId: 'alice' });
    expect(await getSurveyWorkspaceSnapshot('demo')).toEqual({
      draft: first, ownerVisitorId: 'alice', published: null, responseCount: 0
    });

    const published = await publishSurveyDraft('demo');
    await submitSurveyResponse('demo', { name: '答卷内容' });
    await submitSurveyResponse('demo', {});
    const closed = await setSurveyCollectionClosed('demo', true);
    const draft = await saveSurveyDraft({
      surveyId: 'demo',
      version: 2,
      document: { ...document, title: '更新后的草稿', meta: { ...document.meta, version: 2 } }
    });
    const query = vi.spyOn(sqlClient, 'sql');
    expect(await getSurveyWorkspaceSnapshot('demo')).toEqual({
      draft, ownerVisitorId: 'alice', published: { ...published, closedAt: closed?.closedAt }, responseCount: 2
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).not.toContain('answers');

    query.mockClear();
    const result = await getSurvey(new Request('http://localhost/api/surveys/demo'), {
      params: Promise.resolve({ surveyId: 'demo' })
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(await result.json()).toEqual({
      ...draft,
      published: { document, publishedAt: published.publishedAt, version: 1 },
      responseCount: 2,
      readOnly: false
    });
  });

  it('fetches visitors and samples together while keeping owner ids out of the scoped result', async () => {
    for (const [surveyId, ownerVisitorId] of [
      ['wj-sample02', DEMO_SAMPLE_OWNER_ID], ['wj-sample01', DEMO_SAMPLE_OWNER_ID], ['mine', 'alice'], ['other', 'bob']
    ]) {
      await saveSurveyDraft({ surveyId, ownerVisitorId, version: 1, document: createEmptySurvey({ id: surveyId }) });
    }
    expect(await listSurveyDraftsByOwners([])).toEqual([]);
    expect(await listSurveyDraftsByOwners(['alice'])).toEqual([
      expect.objectContaining({ surveyId: 'mine', ownerVisitorId: 'alice' })
    ]);
    const query = vi.spyOn(sqlClient, 'sql');
    const scoped = await listSurveysInScope({ isolated: true, visitorId: 'alice' });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][1]).toEqual([['alice', DEMO_SAMPLE_OWNER_ID]]);
    expect(scoped.map((item) => item.surveyId)).toEqual(['mine', 'wj-sample01', 'wj-sample02']);
    expect(scoped.map((item) => Boolean(item.isSample))).toEqual([false, true, true]);
    for (const item of scoped) expect(item).not.toHaveProperty('ownerVisitorId');
  });

  it('persists a survey draft version', async () => {
    const document = createEmptySurvey({ id: 'demo' });

    const saved = await saveSurveyDraft({
      surveyId: 'demo',
      version: 1,
      document
    });

    expect(saved.version).toBe(1);

    const latest = await getLatestSurveyDraft('demo');

    expect(latest?.version).toBe(1);
    expect(latest?.document).toEqual(document);
  });

  it('returns the latest draft and survey summaries', async () => {
    const initial = createEmptySurvey({ id: 'demo' });
    const updated = {
      ...initial,
      title: '活动报名表',
      meta: {
        ...initial.meta,
        version: 2
      }
    };

    await saveSurveyDraft({
      surveyId: 'demo',
      version: 1,
      document: initial
    });
    await saveSurveyDraft({
      surveyId: 'demo',
      version: 2,
      document: updated
    });

    const latest = await getLatestSurveyDraft('demo');
    const surveys = await listSurveyDrafts();

    expect(latest?.version).toBe(2);
    expect(latest?.document.title).toBe('活动报名表');
    expect(surveys).toEqual([
      expect.objectContaining({
        surveyId: 'demo',
        title: '活动报名表',
        currentVersion: 2
      })
    ]);
  });

  it('publishes a snapshot and keeps the public version stable until republish', async () => {
    const initial = createEmptySurvey({ id: 'demo' });
    const updated = {
      ...initial,
      title: '活动报名表',
      meta: {
        ...initial.meta,
        version: 2
      }
    };

    await saveSurveyDraft({
      surveyId: 'demo',
      version: 1,
      document: initial
    });

    const firstPublish = await publishSurveyDraft('demo');
    expect(firstPublish.version).toBe(1);
    expect((await getPublishedSurvey('demo'))?.document.title).toBe('未命名问卷');

    await saveSurveyDraft({
      surveyId: 'demo',
      version: 2,
      document: updated
    });

    expect((await getLatestSurveyDraft('demo'))?.version).toBe(2);
    expect((await getPublishedSurvey('demo'))?.version).toBe(1);

    const secondPublish = await publishSurveyDraft('demo');
    const surveys = await listSurveyDrafts();

    expect(secondPublish.version).toBe(2);
    expect((await getPublishedSurvey('demo'))?.document.title).toBe('活动报名表');
    expect(surveys).toEqual([
      expect.objectContaining({
        surveyId: 'demo',
        currentVersion: 2,
        publishedVersion: 2
      })
    ]);
  });

  it('stores submitted responses for published surveys and exposes response count', async () => {
    const survey = {
      ...createEmptySurvey({ id: 'demo' }),
      title: '活动报名表',
      blocks: [
        { id: 'title-1', type: 'title' as const, label: '活动报名表', level: 1 as const },
        { id: 'input-1', type: 'input' as const, label: '姓名', placeholder: '请输入姓名' }
      ]
    };

    await saveSurveyDraft({
      surveyId: 'demo',
      version: 1,
      document: survey
    });
    await publishSurveyDraft('demo');

    const response = await submitSurveyResponse('demo', {
      'input-1': '张三'
    });

    const responses = await listSurveyResponses('demo');
    const surveys = await listSurveyDrafts();

    expect(response.answers).toEqual({
      'input-1': '张三'
    });
    expect(response.version).toBe(1);
    expect(responses).toHaveLength(1);
    expect(responses[0]?.answers).toEqual({
      'input-1': '张三'
    });
    expect(surveys).toEqual([
      expect.objectContaining({
        surveyId: 'demo',
        responseCount: 1
      })
    ]);
  });
});
