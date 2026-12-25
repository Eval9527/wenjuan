// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveServerComponent } from '../helpers/render-rsc';
import { useSqlTestDatabase } from '../helpers/sql-test-db';
import { GET as listSurveys } from '@/app/api/surveys/route';
import { GET as getSurvey, PUT as putSurvey } from '@/app/api/surveys/[surveyId]/route';
import { POST as copySurvey } from '@/app/api/surveys/[surveyId]/copy/route';
import { POST as publishSurvey } from '@/app/api/surveys/[surveyId]/publish/route';
import { GET as getResponses, POST as postResponse } from '@/app/api/surveys/[surveyId]/responses/route';
import { listSurveysInScope } from '@/features/demo-mode/access';
import { ensureDemoSamples, resetDemoSamplesForTests } from '@/features/demo-mode/samples';
import { buildSignedVisitorCookieValue, DEMO_VISITOR_COOKIE_NAME } from '@/features/demo-mode/visitor';
import { getPublishedSurvey, listSurveyResponses, type SurveyListItem } from '@/features/persistence/repository';
import type { SurveyDocument } from '@/features/survey-schema/schema';

const cookieValues = vi.hoisted(() => new Map<string, string>());

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieValues.has(name) ? { value: cookieValues.get(name) } : undefined)
  })
}));

const DEMO_ENV_KEYS = [
  'WENJUAN_DEMO_MODE',
  'WENJUAN_DEMO_VISITOR_SECRET',
  'WENJUAN_DEMO_IP_HASH_SECRET',
  'WENJUAN_DEMO_MAX_RESPONSES_PER_SURVEY'
] as const;

const COLLECTING = 'wj-sample01';
const FULL = 'wj-sample02';
const DRAFT = 'wj-sample04';

function requestAs(visitorId: string, path: string, init: { method?: string; body?: unknown; ip?: string } = {}) {
  return new Request(`http://localhost${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      'cf-connecting-ip': init.ip ?? '203.0.113.10',
      cookie: `${DEMO_VISITOR_COOKIE_NAME}=${buildSignedVisitorCookieValue(visitorId)}`
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body)
  });
}

function paramsFor(surveyId: string) {
  return { params: Promise.resolve({ surveyId }) };
}

function answerEverything(document: SurveyDocument, text: string) {
  return Object.fromEntries(
    document.blocks.flatMap((block): Array<[string, string | string[]]> => {
      if (block.type === 'input') return [[block.id, text]];
      if (block.type === 'singleChoice') return [[block.id, block.options[0].text]];
      if (block.type === 'multiChoice') return [[block.id, [block.options[0].text]]];
      return [];
    })
  );
}

describe('demo sample surveys', () => {
  useSqlTestDatabase();

  beforeEach(() => {
    process.env.WENJUAN_DEMO_MODE = 'true';
    process.env.WENJUAN_DEMO_VISITOR_SECRET = 'visitor-secret-for-sample-tests';
    process.env.WENJUAN_DEMO_IP_HASH_SECRET = 'ip-secret-for-sample-tests';
    cookieValues.clear();
  });

  afterEach(() => {
    for (const key of DEMO_ENV_KEYS) {
      delete process.env[key];
    }
  });

  it('shows every first-time visitor samples in each collection state', async () => {
    const payload = await (await listSurveys(requestAs('vis_new', '/api/surveys'))).json();

    expect(
      payload.surveys.map((survey: SurveyListItem) => ({
        id: survey.surveyId,
        sample: survey.isSample,
        published: Boolean(survey.publishedVersion),
        responses: survey.responseCount
      }))
    ).toEqual([
      { id: COLLECTING, sample: true, published: true, responses: 18 },
      { id: FULL, sample: true, published: true, responses: 50 },
      { id: 'wj-sample03', sample: true, published: true, responses: 3 },
      { id: DRAFT, sample: true, published: false, responses: 0 }
    ]);
  });

  it('does not reseed or duplicate samples that already exist', async () => {
    await ensureDemoSamples();
    const before = await getPublishedSurvey(COLLECTING);

    resetDemoSamplesForTests();
    await ensureDemoSamples();

    expect(await getPublishedSurvey(COLLECTING)).toEqual(before);
    expect(await listSurveyResponses(FULL)).toHaveLength(50);
    expect(await listSurveysInScope({ isolated: true, visitorId: null })).toHaveLength(4);
  });

  it('lets anyone open and copy a sample but nobody modify it', async () => {
    const detail = await getSurvey(requestAs('vis_new', `/api/surveys/${DRAFT}`), paramsFor(DRAFT));
    const detailPayload = await detail.json();
    const edited = await putSurvey(
      requestAs('vis_new', `/api/surveys/${DRAFT}`, { method: 'PUT', body: { document: detailPayload.document } }),
      paramsFor(DRAFT)
    );
    const published = await publishSurvey(
      requestAs('vis_new', `/api/surveys/${DRAFT}/publish`, { method: 'POST' }),
      paramsFor(DRAFT)
    );
    const copied = await copySurvey(requestAs('vis_new', `/api/surveys/${FULL}/copy`, { method: 'POST' }), paramsFor(FULL));
    const copyId = (await copied.json()).surveyId as string;
    const ownCopy = await getSurvey(requestAs('vis_new', `/api/surveys/${copyId}`), paramsFor(copyId));

    expect(detail.status).toBe(200);
    expect(detailPayload.readOnly).toBe(true);
    expect([edited.status, published.status]).toEqual([403, 403]);
    expect((await edited.json()).code).toBe('SAMPLE_READ_ONLY');
    expect(copied.status).toBe(201);
    expect(await ownCopy.json()).toMatchObject({ readOnly: false, published: null, responseCount: 0 });
    expect((await getSurvey(requestAs('vis_other', `/api/surveys/${copyId}`), paramsFor(copyId))).status).toBe(403);
  });

  it('closes a full sample and keeps a collecting sample open by rolling off old responses', async () => {
    process.env.WENJUAN_DEMO_MAX_RESPONSES_PER_SURVEY = '20';
    await ensureDemoSamples();
    const submit = async (surveyId: string, index: number) => {
      const document = (await getPublishedSurvey(surveyId))!.document;
      return postResponse(
        requestAs(`vis_r${index}`, `/api/surveys/${surveyId}/responses`, {
          method: 'POST',
          body: { answers: answerEverything(document, `真实答复 ${index}`) },
          ip: `203.0.113.${index + 20}`
        }),
        paramsFor(surveyId)
      );
    };

    expect(await listSurveyResponses(FULL)).toHaveLength(20);
    expect((await submit(FULL, 0)).status).toBe(429);

    const statuses = [];
    for (let index = 1; index <= 4; index += 1) {
      statuses.push((await submit(COLLECTING, index)).status);
    }
    const responses = await listSurveyResponses(COLLECTING);

    expect(statuses).toEqual([200, 200, 200, 200]);
    expect(responses).toHaveLength(19);
    expect(JSON.stringify(responses[0].answers)).toContain('真实答复 4');
  });

  it('never exposes free-text answers of a sample through the API or the data page', async () => {
    await ensureDemoSamples();
    const document = (await getPublishedSurvey(COLLECTING))!.document;
    await postResponse(
      requestAs('vis_writer', `/api/surveys/${COLLECTING}/responses`, {
        method: 'POST',
        body: { answers: answerEverything(document, '不应公开的文本') }
      }),
      paramsFor(COLLECTING)
    );

    const api = await getResponses(
      requestAs('vis_reader', `/api/surveys/${COLLECTING}/responses?limit=20`),
      paramsFor(COLLECTING)
    );
    const apiBody = JSON.stringify(await api.json());

    cookieValues.set(DEMO_VISITOR_COOKIE_NAME, buildSignedVisitorCookieValue('vis_reader'));
    const { default: SurveyDataPage } = await import('@/app/surveys/[surveyId]/data/page');
    const page = await resolveServerComponent(SurveyDataPage(paramsFor(COLLECTING)));
    const html = renderToStaticMarkup(page);
    const props = JSON.stringify(page);

    expect(api.status).toBe(200);
    expect(apiBody).not.toContain('不应公开的文本');
    expect(apiBody).not.toContain('示例答复');
    expect(props).not.toContain('不应公开的文本');
    expect(props).not.toContain('示例答复');
    expect(html).toContain('共 19 份答卷');
    expect(html).toContain('文本答复只统计数量');
    expect(html).not.toContain('不应公开的文本');
    expect(html).not.toContain('示例答复');
  });

  it('shows a closed notice instead of the form when a survey is full', async () => {
    cookieValues.clear();
    const { default: FillSurveyPage } = await import('@/app/f/[surveyId]/page');
    const fullHtml = renderToStaticMarkup(await resolveServerComponent(FillSurveyPage({ params: Promise.resolve({ surveyId: FULL }) })));
    const openHtml = renderToStaticMarkup(await resolveServerComponent(FillSurveyPage({ params: Promise.resolve({ surveyId: COLLECTING }) })));

    expect(fullHtml).toContain('已收满答卷');
    expect(fullHtml).not.toContain('<form');
    expect(openHtml).toContain('<form');
  });
});

describe('private deployments', () => {
  useSqlTestDatabase();

  it('never seeds sample surveys when demo mode is off', async () => {
    await ensureDemoSamples();

    expect(await listSurveysInScope({ isolated: false })).toEqual([]);
  });
});
