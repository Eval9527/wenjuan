import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSqlTestDatabase } from '../helpers/sql-test-db';
import { POST } from '@/app/api/ai/analyze/route';
import { POST as createSurvey } from '@/app/api/surveys/route';
import { setAiModelCatalogForTests } from '@/features/ai-assistant/model-config';
import type { AiModelCatalog } from '@/features/ai-assistant/model-catalog';
import { buildSignedVisitorCookieValue, DEMO_VISITOR_COOKIE_NAME } from '@/features/demo-mode/visitor';
import { DEMO_SAMPLE_OWNER_ID } from '@/features/demo-mode/samples';
import { publishSurveyDraft, saveSurveyDraft, submitSurveyResponse } from '@/features/persistence/repository';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import type { SurveyDocument } from '@/features/survey-schema/schema';

const TEST_ENV_KEYS = [
  'TEST_LOCAL_AI_KEY',
  'WENJUAN_DEMO_MODE',
  'WENJUAN_DEMO_VISITOR_SECRET',
  'WENJUAN_DEMO_IP_HASH_SECRET',
  'WENJUAN_DEMO_AI_DAILY_LIMIT_PER_IP'
] as const;

const ALICE = 'vis_alice';
const BOB = 'vis_bob';

function setAiCatalog(catalog: AiModelCatalog, apiKey = 'test-local-key') {
  setAiModelCatalogForTests(catalog);
  process.env.TEST_LOCAL_AI_KEY = apiKey;
}

function setOpenAiCatalog() {
  setAiCatalog([
    {
      id: 'local',
      alias: '本地服务',
      api: 'openai-completions',
      baseUrl: 'http://localhost:4000/v1',
      apiKeyEnv: 'TEST_LOCAL_AI_KEY',
      models: [{ id: 'mimo-v2.5', alias: 'Mimo 分析模型', primary: true }]
    }
  ]);
}

function createDemoRequest(visitorId: string | null, body: unknown) {
  return new Request('http://localhost/api/ai/analyze', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'cf-connecting-ip': '203.0.113.20',
      ...(visitorId ? { cookie: `${DEMO_VISITOR_COOKIE_NAME}=${buildSignedVisitorCookieValue(visitorId)}` } : {})
    },
    body: JSON.stringify(body)
  });
}

function createRichSurvey(surveyId: string): SurveyDocument {
  return {
    ...createEmptySurvey({ id: surveyId }),
    title: '产品体验调研',
    blocks: [
      { id: 'title-1', type: 'title', label: '产品体验调研', level: 1 },
      {
        id: 'rating-1',
        type: 'rating',
        label: '整体满意度',
        maxRating: 5
      },
      {
        id: 'single-1',
        type: 'singleChoice',
        label: '最常使用的功能',
        options: [
          { id: 'opt-ai', text: 'AI 建卷' },
          { id: 'opt-data', text: '数据看板' }
        ]
      },
      {
        id: 'textarea-1',
        type: 'textarea',
        label: '改进建议'
      }
    ]
  };
}

describe('POST /api/ai/analyze', () => {
  useSqlTestDatabase();

  beforeEach(() => {
    setAiModelCatalogForTests([]);
    for (const key of TEST_ENV_KEYS) {
      delete process.env[key];
    }
  });

  afterEach(() => {
    setAiModelCatalogForTests(null);
    vi.restoreAllMocks();
    for (const key of TEST_ENV_KEYS) {
      delete process.env[key];
    }
  });

  it('returns 404 for missing survey and 403 when another visitor accesses a private demo survey', async () => {
    process.env.WENJUAN_DEMO_MODE = 'true';
    process.env.WENJUAN_DEMO_VISITOR_SECRET = 'visitor-secret-analyze';
    process.env.WENJUAN_DEMO_IP_HASH_SECRET = 'ip-secret-analyze';

    const missing = await POST(createDemoRequest(ALICE, { surveyId: 'does-not-exist' }));
    expect(missing.status).toBe(404);

    const created = await createSurvey(
      new Request('http://localhost/api/surveys', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'cf-connecting-ip': '203.0.113.20',
          cookie: `${DEMO_VISITOR_COOKIE_NAME}=${buildSignedVisitorCookieValue(ALICE)}`
        },
        body: JSON.stringify({})
      })
    );
    const { surveyId } = (await created.json()) as { surveyId: string };

    const denied = await POST(createDemoRequest(BOB, { surveyId }));
    expect(denied.status).toBe(403);
  });

  it('returns 400 when survey is unpublished or has no responses yet', async () => {
    const survey = createRichSurvey('survey-empty');
    await saveSurveyDraft({ surveyId: survey.id, version: 1, document: survey });

    const unpublished = await POST(
      new Request('http://localhost/api/ai/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ surveyId: survey.id })
      })
    );
    expect(unpublished.status).toBe(400);

    await publishSurveyDraft(survey.id);

    const emptyResponses = await POST(
      new Request('http://localhost/api/ai/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ surveyId: survey.id })
      })
    );
    expect(emptyResponses.status).toBe(400);
    expect(await emptyResponses.json()).toEqual({
      error: '暂时还没有收到答卷，收集答卷后再生成 AI 洞察。'
    });
  });

  it('falls back to deterministic builtin insights when no AI model is configured', async () => {
    const survey = createRichSurvey('survey-builtin');
    await saveSurveyDraft({ surveyId: survey.id, version: 1, document: survey });
    await publishSurveyDraft(survey.id);
    await submitSurveyResponse(survey.id, {
      'rating-1': '5',
      'single-1': 'AI 建卷',
      'textarea-1': '希望能增加更多模板'
    });
    await submitSurveyResponse(survey.id, {
      'rating-1': '3',
      'single-1': 'AI 建卷',
      'textarea-1': '移动端填写体验不错'
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const response = await POST(
      new Request('http://localhost/api/ai/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ surveyId: survey.id })
      })
    );
    const payload = await response.json();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(payload.source).toBe('builtin');
    expect(payload.analyzedResponseCount).toBe(2);
    expect(payload.notice).toContain('未配置 AI 模型');
    expect(payload.headline).toContain('4.0');
    expect(payload.keyFindings.some((item: string) => item.includes('AI 建卷'))).toBe(true);
    expect(payload.openTextThemes[0]).toMatchObject({ count: 2 });
    expect(payload.recommendations.length).toBeGreaterThan(0);
  });

  it('redacts open-text answers for public demo sample surveys before calling the AI model', async () => {
    process.env.WENJUAN_DEMO_MODE = 'true';
    process.env.WENJUAN_DEMO_VISITOR_SECRET = 'visitor-secret-analyze';
    process.env.WENJUAN_DEMO_IP_HASH_SECRET = 'ip-secret-analyze';
    setOpenAiCatalog();

    const survey = createRichSurvey('sample-redaction-test');
    await saveSurveyDraft({
      surveyId: survey.id,
      version: 1,
      document: survey,
      ownerVisitorId: DEMO_SAMPLE_OWNER_ID
    });
    await publishSurveyDraft(survey.id);
    await submitSurveyResponse(survey.id, {
      'rating-1': '5',
      'single-1': 'AI 建卷',
      'textarea-1': '机密隐私电话 13800009999'
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                headline: '示例问卷整体满意度 5.0 分',
                summary: 'AI 建卷获得 100% 选择。',
                keyFindings: ['整体满意度均分 5.0 / 5'],
                openTextThemes: [],
                recommendations: ['继续优化示例问卷']
              })
            }
          }
        ]
      })
    } as Response);

    const response = await POST(createDemoRequest(BOB, { surveyId: survey.id }));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.source).toBe('ai');
    expect(payload.modelAlias).toBe('Mimo 分析模型');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    const userMessage = String(requestBody.messages[1].content);
    expect(userMessage).not.toContain('机密隐私电话');
    expect(userMessage).not.toContain('13800009999');
    expect(userMessage).toContain('"textHidden": true');
  });

  it('parses fenced JSON from an OpenAI-compatible model and falls back to builtin after demo daily quota is exceeded', async () => {
    process.env.WENJUAN_DEMO_MODE = 'true';
    process.env.WENJUAN_DEMO_VISITOR_SECRET = 'visitor-secret-analyze';
    process.env.WENJUAN_DEMO_IP_HASH_SECRET = 'ip-secret-analyze';
    process.env.WENJUAN_DEMO_AI_DAILY_LIMIT_PER_IP = '1';
    setOpenAiCatalog();

    const survey = createRichSurvey('survey-quota-test');
    await saveSurveyDraft({
      surveyId: survey.id,
      version: 1,
      document: survey,
      ownerVisitorId: ALICE
    });
    await publishSurveyDraft(survey.id);
    await submitSurveyResponse(survey.id, {
      'rating-1': '4',
      'single-1': '数据看板',
      'textarea-1': '希望导出格式更丰富'
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: '```json\n{"headline":"数据看板最受关注","summary":"整体满意度达到 4.0 分，受访者关注导出能力。","keyFindings":["数据看板占比 100%"],"openTextThemes":[{"theme":"导出能力","summary":"受访者希望支持更多导出格式","count":1}],"recommendations":["优先增强报表导出能力"]}\n```'
            }
          }
        ]
      })
    } as Response);

    const first = await POST(createDemoRequest(ALICE, { surveyId: survey.id }));
    const firstPayload = await first.json();
    expect(first.status).toBe(200);
    expect(firstPayload).toMatchObject({
      source: 'ai',
      modelAlias: 'Mimo 分析模型',
      headline: '数据看板最受关注',
      analyzedResponseCount: 1,
      openTextThemes: [{ theme: '导出能力', summary: '受访者希望支持更多导出格式', count: 1 }]
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const sentBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(sentBody.messages[1].content).toContain('希望导出格式更丰富');

    const second = await POST(createDemoRequest(ALICE, { surveyId: survey.id }));
    const secondPayload = await second.json();
    expect(second.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(secondPayload.source).toBe('builtin');
    expect(secondPayload.notice).toContain('演示站限制');
  });

  it('supports Google generateContent and returns a friendly error when all configured models fail', async () => {
    setAiCatalog([
      {
        id: 'google',
        alias: 'Google AI',
        api: 'google-generate-content',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        models: [{ id: 'gemini-3.1-flash-lite', alias: 'Gemini 洞察', primary: true }]
      }
    ], 'google-key');

    const survey = createRichSurvey('survey-google-test');
    await saveSurveyDraft({ surveyId: survey.id, version: 1, document: survey });
    await publishSurveyDraft(survey.id);
    await submitSurveyResponse(survey.id, {
      'rating-1': '5',
      'single-1': 'AI 建卷',
      'textarea-1': '体验很流畅'
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'ignore thought' },
                  {
                    text: JSON.stringify({
                      headline: 'Gemini 识别到高满意度',
                      summary: '整体评分 5.0 分。',
                      keyFindings: ['全部受访者选择 AI 建卷'],
                      openTextThemes: [{ theme: '体验评价', summary: '整体流畅', count: 1 }],
                      recommendations: ['保持现有生成速度']
                    })
                  }
                ]
              }
            }
          ]
        })
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: '不是合法的 JSON 响应' }]
              }
            }
          ]
        })
      } as Response);

    const okRes = await POST(
      new Request('http://localhost/api/ai/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ surveyId: survey.id })
      })
    );
    const okPayload = await okRes.json();

    expect(okRes.status).toBe(200);
    expect(okPayload.modelAlias).toBe('Gemini 洞察');
    expect(okPayload.headline).toBe('Gemini 识别到高满意度');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-goog-api-key': 'google-key'
        })
      })
    );

    const failRes = await POST(
      new Request('http://localhost/api/ai/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ surveyId: survey.id })
      })
    );
    const failPayload = await failRes.json();

    expect(failRes.status).toBe(502);
    expect(failPayload.error).toBe('AI 暂时没能生成答卷洞察，请稍后重试。');
  });
});
