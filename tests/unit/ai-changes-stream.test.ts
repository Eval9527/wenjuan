// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/ai/changes/route';
import { setAiModelCatalogForTests } from '@/features/ai-assistant/model-config';
import type { SurveyDocument } from '@/features/survey-schema/schema';

function createDocument(): SurveyDocument {
  return {
    id: 'demo',
    title: '未命名问卷',
    blocks: [{ id: 'name', type: 'input', label: '姓名' }],
    settings: { submitLabel: '提交' },
    meta: { version: 4, createdAt: '2026-04-13T00:00:00.000Z', updatedAt: '2026-04-13T00:00:00.000Z' }
  };
}

function createRequest(body: Record<string, unknown>) {
  return new Request('http://localhost/api/ai/changes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentDocument: createDocument(), ...body })
  });
}

function toolCallStream(calls: Array<[string, object]>, options: { failAfter?: number } = {}) {
  const encoder = new TextEncoder();
  let index = 0;

  // One event per pull, so an error injected midway arrives after the earlier events were read.
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (options.failAfter === index) {
          controller.error(new Error('socket hang up'));
          return;
        }

        if (index >= calls.length) {
          controller.close();
          return;
        }

        const [name, args] = calls[index];
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({
              choices: [{ delta: { tool_calls: [{ index, function: { name, arguments: JSON.stringify(args) } }] } }]
            })}\n\n`
          )
        );
        index += 1;
      }
    })
  );
}

function draftCompletion(content: unknown) {
  return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(content) } }] }) } as Response;
}

async function readEvents(response: Response) {
  return (await response.text())
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

describe('POST /api/ai/changes with tool-calling models', () => {
  beforeEach(() => {
    process.env.TEST_LOCAL_AI_KEY = 'test-key';
    setAiModelCatalogForTests([
      {
        id: 'tools',
        alias: '工具模型服务',
        api: 'openai-completions',
        baseUrl: 'http://tools.example/v1',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        models: [{ id: 'tool-model', alias: '工具模型', primary: true, toolCalling: true }]
      },
      {
        id: 'draft',
        alias: '草稿模型服务',
        api: 'openai-completions',
        baseUrl: 'http://draft.example/v1',
        apiKeyEnv: 'TEST_LOCAL_AI_KEY',
        models: [{ id: 'draft-model', alias: '草稿模型' }]
      }
    ]);
  });

  afterEach(() => {
    delete process.env.TEST_LOCAL_AI_KEY;
    setAiModelCatalogForTests(null);
    vi.restoreAllMocks();
  });

  it('streams each operation and finishes with the change set', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      toolCallStream([
        ['update_block', { blockId: 'name', required: true }],
        ['remove_block', { blockId: 'ghost' }],
        ['add_block', { type: 'input', label: '手机号', afterBlockId: 'name' }]
      ])
    );

    const response = await POST(createRequest({ prompt: '姓名必填并加手机号', stream: true }));
    const events = await readEvents(response);

    expect(response.headers.get('content-type')).toContain('application/x-ndjson');
    expect(events.map((event) => event.type)).toEqual(['operation', 'rejected', 'operation', 'done']);
    expect(events[0].operation).toEqual({ type: 'updateBlock', blockId: 'name', changes: { required: true } });
    expect(events[3].changeSet).toMatchObject({
      basedOnVersion: 4,
      source: 'ai',
      modelAlias: '工具模型',
      rejectedCount: 1,
      nextDocument: { meta: { version: 5 }, blocks: [{ id: 'name', required: true }, { label: '手机号' }] }
    });
    expect(events[3].changeSet.operations).toEqual([events[0].operation, events[2].operation]);
  });

  it('returns the same change set as plain JSON when streaming is not requested', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      toolCallStream([['update_survey', { title: '活动报名表' }]])
    );

    const response = await POST(createRequest({ prompt: '改标题' }));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.operations).toEqual([{ type: 'updateSurvey', changes: { title: '活动报名表' } }]);
    expect(payload.nextDocument.title).toBe('活动报名表');
  });

  it('tells the client to restart when a model fails midway and another takes over', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).startsWith('http://tools.example')) {
        return toolCallStream(
          [
            ['update_block', { blockId: 'name', required: true }],
            ['add_block', { type: 'input', label: '永远到不了' }]
          ],
          { failAfter: 1 }
        );
      }

      return draftCompletion({ summary: '改为手机号', blocks: [{ existingId: 'name', type: 'input', label: '手机号' }] });
    });

    const events = await readEvents(await POST(createRequest({ prompt: '把姓名改成手机号', stream: true })));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(events.map((event) => event.type)).toEqual(['operation', 'restart', 'done']);
    expect(events[2].changeSet).toMatchObject({
      modelAlias: '草稿模型',
      operations: [{ type: 'updateBlock', blockId: 'name', changes: { label: '手机号' } }]
    });
  });

  it('ends the stream with an error event when every model fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('down', { status: 500 }));

    const response = await POST(createRequest({ prompt: '改标题', stream: true }));
    const events = await readEvents(response);

    expect(response.status).toBe(200);
    expect(events).toEqual([
      { type: 'error', error: 'AI 暂时没能生成修改建议，请稍后重试或换个说法。', status: 502 }
    ]);
  });
});
