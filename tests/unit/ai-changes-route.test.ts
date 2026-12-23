import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { POST } from '@/app/api/ai/changes/route';
import { setAiModelCatalogForTests } from '@/features/ai-assistant/model-config';
import { blockTypes } from '@/features/block-library/definitions';
import type { SurveyDocument } from '@/features/survey-schema/schema';
import type { AiModelCatalog } from '@/features/ai-assistant/model-catalog';

const AI_ENV_KEYS = [
  'WENJUAN_AI_DEBUG',
  'TEST_LOCAL_AI_KEY'
] as const;
let originalEnv: Partial<Record<(typeof AI_ENV_KEYS)[number], string>>;

function createDocument(): SurveyDocument {
  return {
    id: 'demo',
    title: '未命名问卷',
    blocks: [],
    settings: { submitLabel: '提交' },
    meta: {
      version: 1,
      createdAt: '2026-04-13T00:00:00.000Z',
      updatedAt: '2026-04-13T00:00:00.000Z'
    }
  };
}

function createRequest(
  prompt: string,
  currentDocument = createDocument(),
  options: { focusBlockId?: unknown; referencedBlocks?: unknown; stream?: boolean } = {}
) {
  return new Request('http://localhost/api/ai/changes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, currentDocument, ...options })
  });
}

function createRequestWithModelSelection(prompt: string, modelSelection: string, currentDocument = createDocument()) {
  return new Request('http://localhost/api/ai/changes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, currentDocument, modelSelection })
  });
}

function setAiCatalog(catalog: AiModelCatalog, apiKey = 'test-local-key') {
  setAiModelCatalogForTests(catalog);
  process.env.TEST_LOCAL_AI_KEY = apiKey;
}

function setLocalAiConfig() {
  setAiCatalog([
    {
      id: 'local',
      alias: '本地服务',
      api: 'openai-completions',
      baseUrl: 'http://localhost:4000/v1',
      apiKeyEnv: 'TEST_LOCAL_AI_KEY',
      models: [{ id: 'mimo-v2.5', alias: 'mimo-v2.5', primary: true }]
    }
  ]);
}

function buildCompletion(content: unknown) {
  return {
    ok: true,
    json: async () => ({
      choices: [
        {
          message: {
            content: JSON.stringify(content)
          }
        }
      ]
    })
  } as Response;
}

describe('POST /api/ai/changes', () => {
  beforeEach(() => {
    setAiModelCatalogForTests([]);
    originalEnv = {};
    for (const key of AI_ENV_KEYS) {
      originalEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const key of AI_ENV_KEYS) {
      if (originalEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalEnv[key];
      }
    }
    setAiModelCatalogForTests(null);
    vi.restoreAllMocks();
  });

  it.each([
    ['  block-target  ', 'block-target'],
    ['block-deleted', undefined],
    ['   ', undefined],
    [42, undefined]
  ])('passes only a valid focus (%s) to the draft model without changing the visible prompt', async (focusBlockId, expected) => {
    setLocalAiConfig();
    const document = createDocument();
    document.blocks = [{ id: 'block-target', type: 'input', label: '姓名' }];
    const prompt = '润色这道题';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(buildCompletion({
      summary: expected ? '润色了 block-target 的文案' : '润色了题目文案',
      title: document.title,
      blocks: [{ ...document.blocks[0], label: '您的姓名' }]
    }));

    const response = await POST(createRequest(prompt, document, { focusBlockId }));
    expect(response.status).toBe(200);
    const changeSet = await response.json();
    expect(changeSet.userIntent).toBe(prompt);
    expect(changeSet.summary).toBe(expected ? '修改 1 个题目' : '润色了题目文案');
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    const input = JSON.parse(body.messages.at(-1).content);
    expect(input.prompt).toBe(prompt);
    expect(input.focusedBlockId).toBe(expected);
  });

  it('rejects malformed or excessive references before starting a model request', async () => {
    setLocalAiConfig();
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    for (const referencedBlocks of [[{ id: 'a', label: '' }], Array(11).fill({ id: 'a', label: '题目' })]) {
      const response = await POST(createRequest('编辑', createDocument(), { referencedBlocks }));
      expect(response.status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('normalizes professional fields, references and temporary condition ids in a full draft', async () => {
    setLocalAiConfig();
    const document = createDocument();
    document.blocks = [{ id: 'block-date', type: 'date', label: '到访日期', placeholder: '请选择' }];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(buildCompletion({
      summary: '已修改 block-date',
      blocks: [
        { type: 'date', existingId: 'block-date', label: '首次到访日期' },
        { type: 'nps', id: 'score', label: '是否推荐', minLabel: '不会', maxLabel: '一定会' },
        {
          type: 'number', label: '购买数量', min: 0, max: 20, unit: '件',
          visibleWhen: { blockId: 'score', operator: 'equals', value: '10' }
        }
      ]
    }));
    const reference = { id: 'block-date', label: '到访日期' };
    const response = await POST(createRequest('完善问卷', document, {
      referencedBlocks: [reference, { id: 'stale', label: '旧题' }]
    }));
    expect(response.status).toBe(200);
    const input = JSON.parse(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).messages.at(-1).content);
    expect(input.referencedBlocks).toEqual([reference]);
    const payload = await response.json();
    expect(payload.summary).not.toContain('block-date');
    const [date, score, number] = payload.nextDocument.blocks;
    expect(date).toMatchObject({ id: 'block-date', type: 'date', placeholder: '请选择', label: '首次到访日期' });
    expect(score).toMatchObject({ type: 'nps', minLabel: '不会', maxLabel: '一定会' });
    expect(number).toMatchObject({
      type: 'number', min: 0, max: 20, unit: '件',
      visibleWhen: { blockId: score.id, operator: 'equals', value: '10' }
    });
  });

  it('keeps focus and references across automatic fallback from Google drafts to streaming tool calls', async () => {
    setAiCatalog([
      {
        id: 'google', api: 'google-generate-content', baseUrl: 'https://google.example/v1',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY', models: [{ id: 'draft', primary: true }]
      },
      {
        id: 'tools', api: 'openai-completions', baseUrl: 'https://tools.example/v1',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY', models: [{ id: 'tool-model', toolCalling: true }]
      }
    ]);
    const document = createDocument();
    document.blocks = [
      { id: 'block-first', type: 'input', label: '姓名' },
      { id: 'block-target', type: 'input', label: '姓名' }
    ];
    const prompt = '润色这道题';
    const call = {
      index: 0,
      function: { name: 'update_block', arguments: JSON.stringify({ blockId: 'block-target', label: '您的姓名' }) }
    };
    const event = { choices: [{ delta: { tool_calls: [call] } }] };
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(`data: ${JSON.stringify(event)}\n\n`));

    const referencedBlocks = document.blocks.map(({ id }) => ({ id, label: '姓名' }));
    const response = await POST(createRequest(prompt, document, {
      focusBlockId: ' block-target ', referencedBlocks, stream: true
    }));
    const events = (await response.text()).trim().split('\n').map((line) => JSON.parse(line));
    const [draft, tools] = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    const context = { referencedBlocks, focusedBlockId: 'block-target' };
    expect(JSON.parse(draft.contents.at(-1).parts[0].text)).toMatchObject({ prompt, ...context });
    expect(JSON.parse(tools.messages.at(-1).content)).toMatchObject({ instruction: prompt, ...context });
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      changeSet: {
        userIntent: prompt,
        nextDocument: { blocks: [document.blocks[0], { id: 'block-target', label: '您的姓名' }] }
      }
    });
  });

  it('calls the configured local OpenAI-compatible model and converts its JSON draft into a preview changeset', async () => {
    setLocalAiConfig();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: '```json\n{"summary":"AI 生成活动报名问卷","title":"活动报名表","blocks":[{"type":"title","label":"活动报名表","level":1},{"type":"input","label":"姓名","required":true,"placeholder":"请输入姓名"},{"type":"singleChoice","label":"参与场次","options":["上午场","下午场"]}]}\n```'
            }
          }
        ]
      })
    } as Response);

    const response = await POST(createRequest('生成一个活动报名问卷，包含姓名和参与场次'));
    const payload = await response.json();

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-local-key',
          'Content-Type': 'application/json'
        })
      })
    );
    const requestBody = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(requestBody.model).toBe('mimo-v2.5');
    expect(requestBody.stream).toBe(false);
    expect(requestBody.messages[1].content).toContain('生成一个活动报名问卷');
    expect(requestBody.messages[1].content).toContain('currentDocument');

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      basedOnVersion: 1,
      userIntent: '生成一个活动报名问卷，包含姓名和参与场次',
      summary: 'AI 生成活动报名问卷'
    });
    expect(payload.nextDocument).toMatchObject({
      id: 'demo',
      title: '活动报名表',
      settings: { submitLabel: '提交' },
      meta: { version: 2 }
    });
    expect(payload.nextDocument.blocks).toHaveLength(3);
    expect(payload.nextDocument.blocks[0]).toMatchObject({
      type: 'title',
      label: '活动报名表',
      align: 'center'
    });
    expect(payload.nextDocument.blocks[1]).toMatchObject({
      type: 'input',
      label: '姓名',
      required: true,
      placeholder: '请输入姓名'
    });
    expect(payload.nextDocument.blocks[2]).toMatchObject({
      type: 'singleChoice',
      label: '参与场次',
      options: [
        expect.objectContaining({ text: '上午场' }),
        expect.objectContaining({ text: '下午场' })
      ]
    });
    expect(payload.operations.map((operation: { type: string }) => operation.type)).toEqual([
      'updateSurvey',
      'addBlock',
      'addBlock',
      'addBlock'
    ]);
    expect(payload.operations[0]).toEqual({ type: 'updateSurvey', changes: { title: '活动报名表' } });
  });

  it('loads model providers from the TypeScript catalog and sends custom headers', async () => {
    setAiCatalog([
      {
        id: 'hermes',
        alias: 'Hermes 本地',
        api: 'openai-completions',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        baseUrl: 'http://localhost:4000/v1',
        headers: {
          'User-Agent': 'Wenjuan Demo',
          'X-Client': 'wenjuan'
        },
        models: [
          { id: 'mimo-v2.5', alias: 'Mimo 主模型', primary: true }
        ]
      }
    ], 'catalog-local-key');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(buildCompletion({
      summary: 'AI 生成问卷',
      title: 'AI 配置文件问卷',
      blocks: [{ type: 'title', label: 'AI 配置文件问卷', level: 1 }]
    }));

    const response = await POST(createRequest('生成一个问卷'));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.modelAlias).toBe('Mimo 主模型');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/v1/chat/completions',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer catalog-local-key',
          'Content-Type': 'application/json',
          'User-Agent': 'Wenjuan Demo',
          'X-Client': 'wenjuan'
        })
      })
    );
  });

  it('calls Google generateContent and converts its candidate text into a preview changeset', async () => {
    setAiCatalog([
      {
        id: 'google',
        alias: 'Google AI',
        api: 'google-generate-content',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        models: [
          { id: 'gemini-3.1-flash-lite', alias: 'Gemini 3.1 Flash-Lite', primary: true }
        ]
      }
    ], 'google-api-key');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  thought: true,
                  text: '这里是不会进入最终 JSON 的思考内容。'
                },
                {
                  text: JSON.stringify({
                    summary: 'Gemini 生成问卷',
                    title: '用户反馈',
                    blocks: [{ type: 'title', label: '用户反馈', level: 1 }]
                  })
                }
              ]
            }
          }
        ]
      })
    } as Response);

    const response = await POST(createRequest('生成用户反馈问卷'));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.modelAlias).toBe('Gemini 3.1 Flash-Lite');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          'X-goog-api-key': 'google-api-key'
        })
      })
    );
    const requestInit = fetchMock.mock.calls[0][1] as RequestInit;
    expect(requestInit.headers).not.toHaveProperty('Authorization');
    const requestBody = JSON.parse(String(requestInit.body));
    expect(requestBody.systemInstruction.parts[0].text).toContain('问卷设计助手');
    expect(requestBody.contents[0].parts[0].text).toContain('生成用户反馈问卷');
    expect(requestBody.generationConfig).toMatchObject({
      temperature: 0.2,
      maxOutputTokens: 8_192,
      thinkingConfig: {
        thinkingLevel: 'minimal'
      },
      responseMimeType: 'application/json',
      responseJsonSchema: {
        type: 'object',
        required: ['blocks'],
        properties: {
          blocks: {
            type: 'array',
            minItems: 1,
            items: {
              required: ['type'],
              properties: {
                type: {
                  enum: [...blockTypes]
                },
                options: {
                  type: 'array'
                }
              }
            }
          }
        }
      }
    });
  });


  it('adds a visible title block for generated empty surveys when the AI only returns a global title', async () => {
    setLocalAiConfig();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'AI 生成线索收集问卷',
                title: '线索收集表',
                blocks: [
                  { type: 'input', label: '姓名', placeholder: '请输入姓名' }
                ]
              })
            }
          }
        ]
      })
    } as Response);

    const response = await POST(createRequest('生成一个线索收集问卷'));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.nextDocument.blocks).toHaveLength(2);
    expect(payload.nextDocument.blocks[0]).toMatchObject({
      type: 'title',
      label: '线索收集表',
      level: 1,
      align: 'center'
    });
    expect(payload.nextDocument.blocks[1]).toMatchObject({
      type: 'input',
      label: '姓名'
    });
  });

  it('keeps the deterministic demo generator when local AI config is absent', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    const response = await POST(createRequest('增加一个手机号填写框'));
    const payload = await response.json();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(payload.source).toBe('builtin');
    expect(payload.notice).toBe('当前未配置 AI 模型，这是内置生成器生成的。');
    expect(payload.summary).toBe('新增 1 个手机号填写题');
    expect(payload.nextDocument.blocks.at(-1)).toMatchObject({
      type: 'input',
      label: '手机号',
      placeholder: '请输入手机号'
    });
  });


  it('writes safe development logs for local ai calls when debug logging is enabled', async () => {
    setLocalAiConfig();
    process.env.WENJUAN_AI_DEBUG = '1';
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'AI 生成调研问卷',
                title: '调研问卷',
                blocks: [
                  { type: 'title', label: '调研问卷', level: 1 },
                  { type: 'input', label: '姓名' }
                ]
              })
            }
          }
        ]
      })
    } as Response);

    const response = await POST(createRequest('生成一个调研问卷'));

    expect(response.status).toBe(200);
    expect(infoSpy).toHaveBeenCalledWith('[wenjuan-ai]', expect.objectContaining({
      event: 'request',
      model: 'mimo-v2.5',
      documentId: 'demo',
      documentVersion: 1,
      blockCount: 0
    }));
    expect(infoSpy).toHaveBeenCalledWith('[wenjuan-ai]', expect.objectContaining({
      event: 'success',
      model: 'mimo-v2.5',
      operationCount: expect.any(Number),
      durationMs: expect.any(Number)
    }));
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain('test-local-key');
  });

  it('does not fall back to the deterministic generator when a configured local AI returns invalid JSON', async () => {
    setLocalAiConfig();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: '我无法按 JSON 输出。'
            }
          }
        ]
      })
    } as Response);

    const response = await POST(createRequest('生成一个满意度问卷'));
    const payload = await response.json();

    expect(response.status).toBe(502);
    expect(payload).toEqual({
      error: 'AI 暂时没能生成修改建议，请稍后重试或换个说法。'
    });
  });

  it('uses auto mode by default, times out each model after 30s, and switches models up to three times', async () => {
    vi.useFakeTimers();
    setAiCatalog([
      {
        id: 'local',
        alias: '本地服务',
        baseUrl: 'http://localhost:4000/v1',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        models: [
          { id: 'main', alias: '主模型', primary: true },
          { id: 'backup-a', alias: '备用 A' },
          { id: 'backup-b', alias: '备用 B' },
          { id: 'backup-c', alias: '备用 C' }
        ]
      }
    ]);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((_, init) => {
      const body = JSON.parse(String((init as RequestInit).body));

      if (body.model === 'backup-c') {
        return Promise.resolve(buildCompletion({
          summary: '备用模型生成问卷',
          title: '自动切换成功',
          blocks: [{ type: 'title', label: '自动切换成功', level: 1 }]
        }));
      }

      return new Promise<Response>((_, reject) => {
        (init as RequestInit).signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });

    const responsePromise = POST(createRequest('生成一个问卷'));
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    const response = await responsePromise;
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls.map((call) => JSON.parse(String(call[1]?.body)).model)).toEqual([
      'main',
      'backup-a',
      'backup-b',
      'backup-c'
    ]);
    expect(payload.summary).toBe('备用模型生成问卷');
    expect(payload.modelAlias).toBe('备用 C');
    expect(payload.timedOutModels).toEqual(['主模型', '备用 A', '备用 B']);
  });

  it('switches to the next model in auto mode when the primary provider returns an upstream error', async () => {
    setAiCatalog([
      {
        id: 'google',
        alias: 'Google AI',
        api: 'google-generate-content',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        models: [
          { id: 'retired-model', alias: '已下线模型', primary: true }
        ]
      },
      {
        id: 'bigmodel',
        alias: '智谱 AI',
        api: 'openai-completions',
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        models: [
          { id: 'glm-4-flash-250414', alias: 'GLM 备用' }
        ]
      }
    ]);
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'model retired' } }), { status: 404 }))
      .mockResolvedValueOnce(buildCompletion({
        summary: 'GLM 自动接管',
        title: '备用模型问卷',
        blocks: [{ type: 'title', label: '备用模型问卷', level: 1 }]
      }));

    const response = await POST(createRequest('生成一个问卷'));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.modelAlias).toBe('GLM 备用');
    expect(payload.summary).toBe('GLM 自动接管');
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models/retired-model:generateContent',
      'https://open.bigmodel.cn/api/paas/v4/chat/completions'
    ]);
  });

  it('switches to the next model in auto mode when the primary response is invalid', async () => {
    setAiCatalog([
      {
        id: 'primary',
        alias: '主服务',
        baseUrl: 'https://primary.example.test/v1',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        models: [{ id: 'primary', alias: '主模型', primary: true }]
      },
      {
        id: 'backup',
        alias: '备用服务',
        baseUrl: 'https://backup.example.test/v1',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        models: [{ id: 'backup', alias: '备用模型' }]
      }
    ]);
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(buildCompletion('不是 JSON'))
      .mockResolvedValueOnce(buildCompletion({
        summary: '备用模型接管',
        title: '有效问卷',
        blocks: [{ type: 'title', label: '有效问卷', level: 1 }]
      }));

    const response = await POST(createRequest('生成一个问卷'));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.modelAlias).toBe('备用模型');
    expect(payload.summary).toBe('备用模型接管');
  });

  it('returns an auto-mode timeout message after three model switches still time out', async () => {
    vi.useFakeTimers();
    setAiCatalog([
      {
        id: 'local',
        alias: '本地服务',
        baseUrl: 'http://localhost:4000/v1',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        models: [
          { id: 'main', alias: '主模型', primary: true },
          { id: 'backup-a', alias: '备用 A' },
          { id: 'backup-b', alias: '备用 B' },
          { id: 'backup-c', alias: '备用 C' },
          { id: 'backup-d', alias: '备用 D' }
        ]
      }
    ]);
    vi.spyOn(globalThis, 'fetch').mockImplementation((_, init) => new Promise<Response>((_, reject) => {
      (init as RequestInit).signal?.addEventListener('abort', () => {
        reject(new DOMException('Aborted', 'AbortError'));
      });
    }));

    const responsePromise = POST(createRequestWithModelSelection('生成一个问卷', 'auto'));
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    const response = await responsePromise;
    const payload = await response.json();

    expect(response.status).toBe(504);
    expect(payload).toEqual({
      error: 'auto 模式连续切换模型仍超时，请稍后重试或选择具体模型。'
    });
  });

  it('uses a 60s timeout for an explicitly selected model and suggests auto mode on timeout', async () => {
    vi.useFakeTimers();
    setAiCatalog([
      {
        id: 'local',
        alias: '本地服务',
        baseUrl: 'http://localhost:4000/v1',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        models: [
          { id: 'main', alias: '主模型', primary: true },
          { id: 'backup', alias: '备用模型' }
        ]
      }
    ]);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((_, init) => new Promise<Response>((_, reject) => {
      (init as RequestInit).signal?.addEventListener('abort', () => {
        reject(new DOMException('Aborted', 'AbortError'));
      });
    }));

    const responsePromise = POST(createRequestWithModelSelection('生成一个问卷', 'local:backup'));
    await vi.advanceTimersByTimeAsync(59_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    const response = await responsePromise;
    const payload = await response.json();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(504);
    expect(payload).toEqual({
      error: '当前模型响应超时，可以切换到 auto 模式或稍后重试。'
    });
  });

  it('uses model timeout settings from the TypeScript catalog when provided', async () => {
    vi.useFakeTimers();
    setAiCatalog([
      {
        id: 'local',
        alias: '本地服务',
        baseUrl: 'http://localhost:4000/v1',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        models: [
          { id: 'main', alias: '主模型', primary: true },
          { id: 'backup', alias: '备用模型', singleTimeoutMs: 5_000 }
        ]
      }
    ]);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((_, init) => new Promise<Response>((_, reject) => {
      (init as RequestInit).signal?.addEventListener('abort', () => {
        reject(new DOMException('Aborted', 'AbortError'));
      });
    }));

    const responsePromise = POST(createRequestWithModelSelection('生成一个问卷', 'local:backup'));
    await vi.advanceTimersByTimeAsync(4_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    const response = await responsePromise;

    expect(response.status).toBe(504);
  });
});
