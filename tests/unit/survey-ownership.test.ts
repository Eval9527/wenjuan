// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSqlTestDatabase } from '../helpers/sql-test-db';
import { GET as listSurveys, POST as createSurvey } from '@/app/api/surveys/route';
import { GET as getSurvey, PATCH as patchSurvey, PUT as putSurvey } from '@/app/api/surveys/[surveyId]/route';
import { POST as copySurvey } from '@/app/api/surveys/[surveyId]/copy/route';
import { POST as publishSurvey } from '@/app/api/surveys/[surveyId]/publish/route';
import { GET as getResponses, POST as postResponse } from '@/app/api/surveys/[surveyId]/responses/route';
import { listSurveysInScope } from '@/features/demo-mode/access';
import { buildSignedVisitorCookieValue, DEMO_VISITOR_COOKIE_NAME } from '@/features/demo-mode/visitor';
import { getLatestSurveyDraft, saveSurveyDraft, type SurveyListItem } from '@/features/persistence/repository';
import * as sqlClient from '@/features/persistence/sql-client';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import { middleware } from '@/middleware';

const DEMO_ENV_KEYS = [
  'WENJUAN_DEMO_MODE',
  'WENJUAN_DEMO_VISITOR_SECRET',
  'WENJUAN_DEMO_IP_HASH_SECRET',
  'WENJUAN_DEMO_MAX_SURVEYS_PER_VISITOR'
] as const;

const ALICE = 'vis_alice';
const BOB = 'vis_bob';

function requestAs(visitorId: string | null, path: string, init: { method?: string; body?: unknown } = {}) {
  return new Request(`http://localhost${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      'cf-connecting-ip': '203.0.113.10',
      ...(visitorId ? { cookie: `${DEMO_VISITOR_COOKIE_NAME}=${buildSignedVisitorCookieValue(visitorId)}` } : {})
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body)
  });
}

function paramsFor(surveyId: string) {
  return { params: Promise.resolve({ surveyId }) };
}

async function createSurveyAs(visitorId: string) {
  const response = await createSurvey(requestAs(visitorId, '/api/surveys', { method: 'POST', body: {} }));
  const payload = await response.json();
  return payload.surveyId as string;
}

describe('demo survey ownership', () => {
  useSqlTestDatabase();

  beforeEach(() => {
    process.env.WENJUAN_DEMO_MODE = 'true';
    process.env.WENJUAN_DEMO_VISITOR_SECRET = 'visitor-secret-for-ownership-tests';
    process.env.WENJUAN_DEMO_IP_HASH_SECRET = 'ip-secret-for-ownership-tests';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const key of DEMO_ENV_KEYS) {
      delete process.env[key];
    }
  });

  it('lists only the surveys created by the current visitor', async () => {
    const aliceSurvey = await createSurveyAs(ALICE);
    await createSurveyAs(BOB);
    await saveSurveyDraft({ surveyId: 'legacy', version: 1, document: createEmptySurvey({ id: 'legacy' }) });

    const payload = await (await listSurveys(requestAs(ALICE, '/api/surveys'))).json();
    const ownIds = (surveys: SurveyListItem[]) =>
      surveys.filter((survey) => !survey.isSample).map((survey) => survey.surveyId);

    expect(ownIds(payload.surveys)).toEqual([aliceSurvey]);
    expect(ownIds(await listSurveysInScope({ isolated: true, visitorId: null }))).toEqual([]);
  });

  it('blocks other visitors from reading, editing, publishing, copying and viewing responses', async () => {
    const surveyId = await createSurveyAs(ALICE);
    const document = { ...createEmptySurvey({ id: surveyId }), title: '被篡改' };

    const responses = await Promise.all([
      getSurvey(requestAs(BOB, `/api/surveys/${surveyId}`), paramsFor(surveyId)),
      putSurvey(requestAs(BOB, `/api/surveys/${surveyId}`, { method: 'PUT', body: { document } }), paramsFor(surveyId)),
      publishSurvey(requestAs(BOB, `/api/surveys/${surveyId}/publish`, { method: 'POST' }), paramsFor(surveyId)),
      copySurvey(requestAs(BOB, `/api/surveys/${surveyId}/copy`, { method: 'POST' }), paramsFor(surveyId)),
      getResponses(requestAs(BOB, `/api/surveys/${surveyId}/responses`), paramsFor(surveyId)),
      getSurvey(requestAs(null, `/api/surveys/${surveyId}`), paramsFor(surveyId))
    ]);

    expect(responses.map((response) => response.status)).toEqual([403, 403, 403, 403, 403, 403]);
    expect((await getLatestSurveyDraft(surveyId))?.document.title).not.toBe('被篡改');
  });

  it('lets the owner manage the survey while anyone can submit a response without redundant queries', async () => {
    const surveyId = await createSurveyAs(ALICE);
    const document = { ...createEmptySurvey({ id: surveyId }), title: '活动报名表' };
    const query = vi.spyOn(sqlClient, 'sql');

    const saved = await putSurvey(
      requestAs(ALICE, `/api/surveys/${surveyId}`, { method: 'PUT', body: { document } }),
      paramsFor(surveyId)
    );
    expect(query).toHaveBeenCalledTimes(2);
    query.mockClear();
    const published = await publishSurvey(
      requestAs(ALICE, `/api/surveys/${surveyId}/publish`, { method: 'POST' }),
      paramsFor(surveyId)
    );
    expect(query).toHaveBeenCalledTimes(2);
    query.mockClear();
    const submitted = await postResponse(
      requestAs(BOB, `/api/surveys/${surveyId}/responses`, { method: 'POST', body: { answers: {} } }),
      paramsFor(surveyId)
    );
    expect(await submitted.json()).toMatchObject({ responseCount: 1 });
    expect(query).toHaveBeenCalledTimes(4);
    expect(query.mock.calls.some(([text]) => /select[^;]*answers/i.test(text))).toBe(false);
    query.mockClear();
    const copied = await copySurvey(
      requestAs(ALICE, `/api/surveys/${surveyId}/copy`, { method: 'POST' }),
      paramsFor(surveyId)
    );
    expect(query).toHaveBeenCalledTimes(4);
    query.mockClear();
    const closed = await patchSurvey(
      requestAs(ALICE, `/api/surveys/${surveyId}`, { method: 'PATCH', body: { closed: true } }),
      paramsFor(surveyId)
    );
    expect(closed.status).toBe(200);
    expect(query).toHaveBeenCalledTimes(2);
    const list = await (await listSurveys(requestAs(ALICE, '/api/surveys'))).json();

    expect([saved.status, published.status, submitted.status, copied.status]).toEqual([200, 200, 200, 201]);
    expect(list.surveys.filter((survey: SurveyListItem) => !survey.isSample)).toHaveLength(2);
  });

  it('assigns ownership and applies the creation quota when the editor saves a new survey', async () => {
    process.env.WENJUAN_DEMO_MAX_SURVEYS_PER_VISITOR = '1';
    const put = (surveyId: string) =>
      putSurvey(
        requestAs(ALICE, `/api/surveys/${surveyId}`, {
          method: 'PUT',
          body: { document: createEmptySurvey({ id: surveyId }) }
        }),
        paramsFor(surveyId)
      );

    expect((await put('wj-first')).status).toBe(200);
    expect((await put('wj-first')).status).toBe(200);
    expect((await put('wj-second')).status).toBe(429);
    expect((await getSurvey(requestAs(BOB, '/api/surveys/wj-first'), paramsFor('wj-first'))).status).toBe(403);
  });

  it('refuses to recreate an existing survey id and rejects invalid documents', async () => {
    const surveyId = await createSurveyAs(ALICE);

    const recreated = await createSurvey(requestAs(BOB, '/api/surveys', { method: 'POST', body: { surveyId } }));
    const invalid = await putSurvey(
      requestAs(ALICE, `/api/surveys/${surveyId}`, { method: 'PUT', body: { document: { title: '' } } }),
      paramsFor(surveyId)
    );

    expect(recreated.status).toBe(409);
    expect(invalid.status).toBe(400);
  });

  it('rejects answers that do not match the published snapshot', async () => {
    const surveyId = await createSurveyAs(ALICE);
    await publishSurvey(requestAs(ALICE, `/api/surveys/${surveyId}/publish`, { method: 'POST' }), paramsFor(surveyId));

    const response = await postResponse(
      requestAs(BOB, `/api/surveys/${surveyId}/responses`, { method: 'POST', body: { answers: { ghost: 'x' } } }),
      paramsFor(surveyId)
    );

    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe('INVALID_ANSWERS');
  });

  it('issues a signed visitor cookie from middleware and forwards it to the page render', async () => {
    const response = await middleware(new NextRequest('https://demo.example/new'));

    expect(response.headers.get('set-cookie')).toContain(`${DEMO_VISITOR_COOKIE_NAME}=vis_`);
    expect(response.headers.get('x-middleware-request-cookie')).toContain(`${DEMO_VISITOR_COOKIE_NAME}=vis_`);

    const known = new NextRequest('https://demo.example/', {
      headers: { cookie: `${DEMO_VISITOR_COOKIE_NAME}=${buildSignedVisitorCookieValue(ALICE)}` }
    });
    expect((await middleware(known)).headers.get('set-cookie')).toBeNull();
  });
});

describe('private deployments', () => {
  useSqlTestDatabase();

  it('keeps every survey manageable when demo mode is off', async () => {
    await saveSurveyDraft({ surveyId: 'legacy', version: 1, document: createEmptySurvey({ id: 'legacy' }) });

    const list = await (await listSurveys(requestAs(null, '/api/surveys'))).json();
    const detail = await getSurvey(requestAs(null, '/api/surveys/legacy'), paramsFor('legacy'));

    expect(list.surveys).toHaveLength(1);
    expect(detail.status).toBe(200);
    expect((await middleware(new NextRequest('https://demo.example/'))).headers.get('set-cookie')).toBeNull();
  });
});
