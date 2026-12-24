import { googleConversation, LocalAiError, recentConversation } from './local-ai';
import type { AiModelCandidate } from './model-config';
import type { AiConversationTurn, AiReferencedBlock } from './types';
import { buildToolSystemPrompt, buildToolUserPrompt, surveyToolDefinitions, type ToolCall } from './tools';
import type { SurveyDocument } from '@/features/survey-schema/schema';

type StreamInput = {
  candidate: AiModelCandidate;
  prompt: string;
  focusBlockId?: string;
  referencedBlocks?: AiReferencedBlock[];
  history?: AiConversationTurn[];
  currentDocument: SurveyDocument;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
};

function buildRequest({ candidate, prompt, currentDocument, history, focusBlockId, referencedBlocks }: StreamInput) {
  const system = buildToolSystemPrompt();
  const user = buildToolUserPrompt(prompt, currentDocument, focusBlockId, referencedBlocks);

  if (candidate.api === 'google-generate-content') {
    return {
      url: `${candidate.baseUrl}/models/${encodeURIComponent(candidate.model)}:streamGenerateContent?alt=sse`,
      headers: { ...candidate.headers, 'Content-Type': 'application/json', 'X-goog-api-key': candidate.apiKey },
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: [...googleConversation(history), { role: 'user', parts: [{ text: user }] }],
        tools: [{ functionDeclarations: surveyToolDefinitions }],
        toolConfig: { functionCallingConfig: { mode: 'ANY' } },
        generationConfig: { temperature: 0.2, maxOutputTokens: 8_192, thinkingConfig: { thinkingLevel: 'minimal' } }
      }
    };
  }

  return {
    url: `${candidate.baseUrl}/chat/completions`,
    headers: { ...candidate.headers, 'Content-Type': 'application/json', Authorization: `Bearer ${candidate.apiKey}` },
    body: {
      model: candidate.model,
      stream: true,
      temperature: 0.2,
      messages: [
        { role: 'system', content: system },
        ...recentConversation(history),
        { role: 'user', content: user }
      ],
      tools: surveyToolDefinitions.map((definition) => ({ type: 'function', function: definition })),
      tool_choice: 'required'
    }
  };
}

async function* readServerSentEvents(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });

      const lines = buffer.split('\n');
      buffer = done ? '' : (lines.pop() ?? '');

      for (const line of lines) {
        const data = line.startsWith('data:') ? line.slice(5).trim() : '';
        if (!data || data === '[DONE]') continue;

        try {
          yield JSON.parse(data) as unknown;
        } catch {
          // A malformed event is skipped; the calls around it are still usable.
        }
      }

      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}

function parseArguments(raw: string): unknown {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return undefined;
  }
}

type GoogleEvent = {
  candidates?: Array<{ content?: { parts?: Array<{ functionCall?: { name?: string; args?: unknown } }> } }>;
};

async function* readGoogleToolCalls(body: ReadableStream<Uint8Array>): AsyncGenerator<ToolCall> {
  for await (const event of readServerSentEvents(body)) {
    for (const part of (event as GoogleEvent).candidates?.[0]?.content?.parts ?? []) {
      if (part.functionCall?.name) {
        yield { name: part.functionCall.name, args: part.functionCall.args ?? {} };
      }
    }
  }
}

type OpenAiEvent = {
  choices?: Array<{
    delta?: { tool_calls?: Array<{ index?: number; function?: { name?: string; arguments?: string } }> };
  }>;
};

// OpenAI-compatible providers may split one call's arguments across events. A call
// is emitted as soon as its arguments form complete JSON (a complete JSON value can
// never be the prefix of a longer one), or when the next call starts or the stream ends.
async function* readOpenAiToolCalls(body: ReadableStream<Uint8Array>): AsyncGenerator<ToolCall> {
  type PendingCall = { index: number; name: string; args: string };
  let pending = null as PendingCall | null;
  let emittedIndex = -1;

  for await (const event of readServerSentEvents(body)) {
    for (const delta of (event as OpenAiEvent).choices?.[0]?.delta?.tool_calls ?? []) {
      const index: number = delta.index ?? pending?.index ?? emittedIndex + 1;

      if (index === emittedIndex) {
        continue;
      }

      if (pending && pending.index !== index) {
        yield { name: pending.name, args: parseArguments(pending.args) };
        pending = null;
      }

      pending ??= { index, name: '', args: '' };
      pending.name += delta.function?.name ?? '';
      pending.args += delta.function?.arguments ?? '';

      const args = pending.args.trim() ? parseArguments(pending.args) : undefined;
      if (pending.name && args !== undefined) {
        yield { name: pending.name, args };
        emittedIndex = index;
        pending = null;
      }
    }
  }

  if (pending) {
    yield { name: pending.name, args: parseArguments(pending.args) };
  }
}

// Streams the tool calls a model makes for one instruction, in the order it makes them.
export async function* streamToolCalls(input: StreamInput): AsyncGenerator<ToolCall> {
  const { candidate, timeoutMs, fetchImpl = fetch, signal } = input;
  const controller = new AbortController();
  const abortUpstream = () => controller.abort();

  if (signal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener('abort', abortUpstream, { once: true });
  }
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const request = buildRequest(input);
    const response = await fetchImpl(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: controller.signal
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new LocalAiError(
        `AI 服务返回 ${response.status}${detail ? `：${detail.slice(0, 200)}` : ''}`,
        'upstream-error'
      );
    }

    if (!response.body) {
      throw new LocalAiError('AI 服务没有返回流式内容', 'upstream-error');
    }

    yield* candidate.api === 'google-generate-content'
      ? readGoogleToolCalls(response.body)
      : readOpenAiToolCalls(response.body);
  } catch (error) {
    if (error instanceof LocalAiError) {
      throw error;
    }

    if (controller.signal.aborted) {
      throw new LocalAiError(
        signal?.aborted ? 'AI 请求已中断' : 'AI 请求超时',
        signal?.aborted ? 'aborted' : 'timeout'
      );
    }

    throw new LocalAiError(error instanceof Error ? error.message : 'AI 调用失败', 'unknown');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abortUpstream);
  }
}
