// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/surveys/[surveyId]/responses/export/route';
import { DEMO_VISITOR_COOKIE_NAME, buildSignedVisitorCookieValue } from '@/features/demo-mode/visitor';
import { publishSurveyDraft, saveSurveyDraft, setSurveyCollectionClosed, submitSurveyResponse } from '@/features/persistence/repository';
import { setSqlPoolForTests } from '@/features/persistence/sql-client';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import { useSqlTestDatabase } from '../helpers/sql-test-db';

function download(surveyId: string, visitorId?: string) {
  const request = new Request(`http://localhost/api/surveys/${surveyId}/responses/export`, {
    headers: visitorId ? { cookie: `${DEMO_VISITOR_COOKIE_NAME}=${buildSignedVisitorCookieValue(visitorId)}` } : {}
  });
  return GET(request, { params: Promise.resolve({ surveyId }) });
}

describe('CSV export route', () => {
  useSqlTestDatabase();

  beforeEach(() => {
    vi.stubEnv('WENJUAN_DEMO_MODE', 'true');
    vi.stubEnv('WENJUAN_DEMO_VISITOR_SECRET', crypto.randomUUID());
    vi.stubEnv('WENJUAN_DEMO_IP_HASH_SECRET', crypto.randomUUID());
  });

  afterEach(() => vi.unstubAllEnvs());

  it('exports the published snapshot and all owner answers, including after collection closes', async () => {
    const surveyId = 'demo';
    const document = {
      ...createEmptySurvey({ id: surveyId }),
      title: '活动报名表',
      blocks: [{ id: 'name', type: 'input' as const, label: '姓名' }]
    };
    await saveSurveyDraft({ surveyId, version: 1, document, ownerVisitorId: 'vis_owner' });
    await publishSurveyDraft(surveyId);
    await submitSurveyResponse(surveyId, { name: '王小明' });
    await setSurveyCollectionClosed(surveyId, true);
    await saveSurveyDraft({ surveyId, version: 2, document: { ...document, title: '新版', blocks: [] } });

    expect((await download(surveyId, 'vis_other')).status).toBe(403);
    const response = await download(surveyId, 'vis_owner');
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Content-Disposition')).toBe(
      `attachment; filename="responses.csv"; filename*=UTF-8''${encodeURIComponent('活动报名表-答卷数据.csv')}`
    );
    const csv = await response.text();
    expect(csv).toContain('提交时间,姓名');
    expect(csv).toContain('王小明');
  });

  it('exports all sample rows with free text hidden for a new visitor', async () => {
    const response = await download('wj-sample01');
    expect(response.status).toBe(200);
    expect(response.headers.has('Set-Cookie')).toBe(true);
    const csv = await response.text();
    expect(csv.split('\r\n')).toHaveLength(19);
    expect(csv).toContain('（已隐藏）');
    expect(csv).not.toContain('示例答复');
  });

  it('returns 404 for missing or unpublished surveys', async () => {
    expect((await download('missing')).status).toBe(404);
    expect((await download('wj-sample04')).status).toBe(404);
  });

  it('returns 503 when the database is unavailable', async () => {
    vi.stubEnv('WENJUAN_DEMO_MODE', 'false');
    setSqlPoolForTests({ query: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')) });
    const response = await download('demo');
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: 'DATABASE_UNAVAILABLE' });
  });
});
