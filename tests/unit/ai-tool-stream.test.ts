// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLocalAiChangeSet, LocalAiError } from '@/features/ai-assistant/local-ai';
import type { AiModelCandidate } from '@/features/ai-assistant/model-config';
import { buildToolChangeSet, type AiProgressEvent } from '@/features/ai-assistant/tool-session';
import { streamToolCalls } from '@/features/ai-assistant/tool-stream';
import type { AiConversationTurn } from '@/features/ai-assistant/types';
import { blockTypes } from '@/features/block-library/definitions';
import { applyOperations } from '@/features/editor-core/operations';
import { createEmptySurvey } from '@/features/survey-schema/factories';

function candidate(api: AiModelCandidate['api']): AiModelCandidate {
  return {
    id: 'test:model',
    alias: '测试模型',
    providerAlias: '测试',
    api,
    baseUrl: 'https://ai.example/v1',
    apiKey: 'test-key',
    headers: {},
    model: 'test-model',
    primary: true,
    toolCalling: true
  };
}

// Splits the payload at arbitrary byte offsets to prove parsing does not depend on chunking.
function sseResponse(events: unknown[], chunkSize = 37) {
  const bytes = new TextEncoder().encode(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n');

  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (let offset = 0; offset < bytes.length; offset += chunkSize) {
          controller.enqueue(bytes.slice(offset, offset + chunkSize));
        }
        controller.close();
      }
    })
  );
}

async function collect(input: Parameters<typeof streamToolCalls>[0]) {
  const calls = [];
  for await (const call of streamToolCalls(input)) {
    calls.push(call);
  }
  return calls;
}

const document = createEmptySurvey({ id: 'demo' });

describe('streamToolCalls', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads function calls from a Google streamGenerateContent response', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      sseResponse([
        { candidates: [{ content: { parts: [{ functionCall: { name: 'update_survey', args: { title: '咖啡店调查' } } }] } }] },
        {
          candidates: [
            {
              content: {
                parts: [
                  { text: '思考', thought: true },
                  { functionCall: { name: 'add_block', args: { type: 'title', label: '咖啡店调查' } } }
                ]
              }
            }
          ]
        }
      ])
    );

    const calls = await collect({ candidate: candidate('google-generate-content'), prompt: '生成', currentDocument: document, timeoutMs: 1000, fetchImpl });
    const [url, init] = fetchImpl.mock.calls[0];
    const body = JSON.parse(init.body);

    expect(calls).toEqual([
      { name: 'update_survey', args: { title: '咖啡店调查' } },
      { name: 'add_block', args: { type: 'title', label: '咖啡店调查' } }
    ]);
    expect(url).toBe('https://ai.example/v1/models/test-model:streamGenerateContent?alt=sse');
    expect(init.headers['X-goog-api-key']).toBe('test-key');
    expect(body.tools[0].functionDeclarations).toHaveLength(5);
    expect(body.toolConfig.functionCallingConfig.mode).toBe('ANY');
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: expect.stringContaining('生成') }] }]);
  });

  it('assembles OpenAI-compatible tool calls whose arguments arrive in fragments', async () => {
    const delta = (tool: object) => ({ choices: [{ delta: { tool_calls: [tool] } }] });
    const fetchImpl = vi.fn().mockResolvedValue(
      sseResponse([
        delta({ index: 0, function: { name: 'add_block', arguments: '{"type":"inp' } }),
        delta({ index: 0, function: { arguments: 'ut","label":"姓名"}' } }),
        delta({ index: 1, function: { name: 'remove_block', arguments: '{"blockId":"b1"}' } }),
        delta({ index: 2, function: { name: 'update_block', arguments: '{not json' } })
      ])
    );

    const calls = await collect({ candidate: candidate('openai-completions'), prompt: '修改', currentDocument: document, timeoutMs: 1000, fetchImpl });
    const [url, init] = fetchImpl.mock.calls[0];
    const body = JSON.parse(init.body);

    expect(calls).toEqual([
      { name: 'add_block', args: { type: 'input', label: '姓名' } },
      { name: 'remove_block', args: { blockId: 'b1' } },
      { name: 'update_block', args: undefined }
    ]);
    expect(url).toBe('https://ai.example/v1/chat/completions');
    expect(init.headers.Authorization).toBe('Bearer test-key');
    expect(body).toMatchObject({ stream: true, model: 'test-model', tool_choice: 'required' });
    expect(body.messages.map((message: AiConversationTurn) => message.role)).toEqual(['system', 'user']);
    expect(body.tools[0]).toMatchObject({ type: 'function', function: { name: 'update_block' } });
  });

  it('reports upstream failures and timeouts with the codes the fallback chain relies on', async () => {
    const failing = vi.fn().mockResolvedValue(new Response('quota exceeded', { status: 429 }));
    await expect(
      collect({ candidate: candidate('openai-completions'), prompt: 'x', currentDocument: document, timeoutMs: 1000, fetchImpl: failing })
    ).rejects.toMatchObject({ code: 'upstream-error' });

    const hanging = vi.fn(
      (_url: unknown, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        })
    );
    await expect(
      collect({ candidate: candidate('openai-completions'), prompt: 'x', currentDocument: document, timeoutMs: 20, fetchImpl: hanging as unknown as typeof fetch })
    ).rejects.toMatchObject({ code: 'timeout' });
  });
});

describe('conversation context', () => {
  it.each([
    ['openai-completions', 'tools'],
    ['google-generate-content', 'tools'],
    ['openai-completions', 'draft'],
    ['google-generate-content', 'draft']
  ] as const)('sends only the last eight bounded messages to %s via %s', async (api, mode) => {
    const history: AiConversationTurn[] = Array.from({ length: 10 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: index === 9 ? '文'.repeat(1200) : `消息 ${index}`
    }));
    const google = api === 'google-generate-content';
    const draft = JSON.stringify({ blocks: [{ type: 'rating', label: '体验' }] });
    const call = { name: 'add_block', args: { type: 'rating', label: '体验' } };
    const toolEvent = google
      ? { candidates: [{ content: { parts: [{ functionCall: call }] } }] }
      : { choices: [{ delta: { tool_calls: [{ function: { name: call.name, arguments: JSON.stringify(call.args) } }] } }] };
    const draftResponse = google
      ? { candidates: [{ content: { parts: [{ text: draft }] } }] }
      : { choices: [{ message: { content: draft } }] };
    const fetchImpl = vi.fn().mockResolvedValue(mode === 'tools' ? sseResponse([toolEvent]) : Response.json(draftResponse));
    const input = { prompt: '再加一道评分题', history, currentDocument: document, candidate: candidate(api), timeoutMs: 1000, fetchImpl };
    const result = mode === 'tools' ? await buildToolChangeSet(input) : await buildLocalAiChangeSet(input);
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(result?.nextDocument.blocks).toMatchObject([{ type: 'rating', maxRating: 5 }]);
    const recent = history.slice(2);
    recent[7] = { role: 'assistant', content: '文'.repeat(1000) };
    expect(history[9].content).toHaveLength(1200);
    if (google) {
      expect(body.contents).toEqual([
        ...recent.map(({ role, content }) => ({ role: role === 'user' ? 'user' : 'model', parts: [{ text: content }] })),
        { role: 'user', parts: [{ text: expect.stringContaining(input.prompt) }] }
      ]);
      if (mode === 'draft') {
        expect(body.generationConfig.responseJsonSchema.properties.blocks.items.properties).toMatchObject({
          type: { enum: blockTypes },
          maxRating: { type: 'integer', minimum: 3, maximum: 10 }
        });
      }
    } else {
      expect(body.messages).toEqual([
        { role: 'system', content: expect.any(String) },
        ...recent,
        { role: 'user', content: expect.stringContaining(input.prompt) }
      ]);
    }
  });
});

describe('whole-draft question types', () => {
  it('keeps existing fields and option ids, updates scores and creates new question types', async () => {
    const currentDocument = {
      ...document,
      blocks: [
        { id: 'score', type: 'rating' as const, label: '评分', maxRating: 7, required: true },
        { id: 'comment', type: 'textarea' as const, label: '建议', placeholder: '具体建议' },
        { id: 'city', type: 'select' as const, label: '城市', options: [{ id: 'sh', text: '上海' }], placeholder: '请选择城市' }
      ]
    };
    const blocks = [
      { type: 'rating', existingId: 'score', maxRating: 10 },
      { type: 'textarea', id: 'comment', required: true },
      { type: 'select', id: 'city', options: ['北京', '上海'] },
      { type: 'textarea', label: '反馈', description: '请详细说明', placeholder: '反馈内容' },
      { type: 'select', label: '场次', options: ['上午', '下午'] },
      { type: 'rating', label: '推荐度', maxRating: 3 }
    ];
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: JSON.stringify({ blocks }) } }] }));
    const changeSet = await buildLocalAiChangeSet({
      prompt: '调整反馈问卷', currentDocument, candidate: candidate('openai-completions'), fetchImpl
    });
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.messages).toHaveLength(2);
    expect(JSON.parse(body.messages[1].content).constraints.allowedBlockTypes).toEqual(blockTypes);
    expect(changeSet?.nextDocument.blocks).toMatchObject([
      { ...currentDocument.blocks[0], maxRating: 10 },
      { ...currentDocument.blocks[1], required: true },
      { ...currentDocument.blocks[2], options: [{ text: '北京' }, { id: 'sh', text: '上海' }] },
      blocks[3],
      { type: 'select', label: '场次', options: [{ text: '上午' }, { text: '下午' }] },
      blocks[5]
    ]);
    expect(changeSet?.operations).toContainEqual({ type: 'updateBlock', blockId: 'score', changes: { maxRating: 10 } });
  });

  it.each([2, 5.5, 11])('rejects invalid draft rating limit %s', async (maxRating) => {
    const content = JSON.stringify({ blocks: [{ type: 'rating', label: '评分', maxRating }] });
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content } }] }));
    await expect(buildLocalAiChangeSet({
      prompt: '加评分', currentDocument: document, candidate: candidate('openai-completions'), fetchImpl
    })).rejects.toMatchObject({ code: 'invalid-response' });
  });
});

describe('buildToolChangeSet', () => {
  it('emits each operation as it arrives and builds a change set that reproduces its preview', async () => {
    const delta = (index: number, name: string, args: object) => ({
      choices: [{ delta: { tool_calls: [{ index, function: { name, arguments: JSON.stringify(args) } }] } }]
    });
    const fetchImpl = vi.fn().mockResolvedValue(
      sseResponse([
        delta(0, 'update_survey', { title: '咖啡店调查' }),
        delta(1, 'add_block', { type: 'title', label: '咖啡店调查' }),
        delta(2, 'remove_block', { blockId: 'ghost' }),
        delta(3, 'add_block', { type: 'singleChoice', label: '到店频率', options: ['每天', '每周'] })
      ])
    );
    const events: AiProgressEvent[] = [];

    const changeSet = await buildToolChangeSet({
      prompt: '生成咖啡店调查',
      currentDocument: document,
      candidate: candidate('openai-completions'),
      timeoutMs: 1000,
      fetchImpl,
      onEvent: (event) => events.push(event)
    });
    const applied = applyOperations(document, changeSet.operations);

    expect(events.map((event) => event.type)).toEqual(['operation', 'operation', 'rejected', 'operation']);
    expect(changeSet).toMatchObject({
      basedOnVersion: 1,
      userIntent: '生成咖啡店调查',
      summary: '新增 2 个题目，更新问卷设置',
      rejectedCount: 1,
      notice: 'AI 给出的 1 条修改无效，已自动忽略。'
    });
    expect(applied.ok && { ...applied.document, meta: changeSet.nextDocument.meta }).toEqual(changeSet.nextDocument);
  });

  it('fails when the model produces no usable operation', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(sseResponse([{ choices: [{ delta: { content: '好的' } }] }]));

    await expect(
      buildToolChangeSet({
        prompt: 'x',
        currentDocument: document,
        candidate: candidate('openai-completions'),
        timeoutMs: 1000,
        fetchImpl
      })
    ).rejects.toBeInstanceOf(LocalAiError);
  });
});
