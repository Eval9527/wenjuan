// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalAiError } from '@/features/ai-assistant/local-ai';
import type { AiModelCandidate } from '@/features/ai-assistant/model-config';
import { buildToolChangeSet, type AiProgressEvent } from '@/features/ai-assistant/tool-session';
import { streamToolCalls } from '@/features/ai-assistant/tool-stream';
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
    expect(body).toMatchObject({ stream: true, model: 'test-model' });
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
