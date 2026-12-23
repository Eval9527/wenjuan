import { z } from 'zod';
import {
  aiConversationTurnSchema,
  aiDraftChangeSetSchema,
  type AiConversationTurn,
  type AiDraftChangeSet
} from '@/features/ai-assistant/types';
import { buildLocalAiChangeSet, LocalAiError } from '@/features/ai-assistant/local-ai';
import { getAiModelCandidates, type AiModelCandidate } from '@/features/ai-assistant/model-config';
import { buildMockChangeSet } from '@/features/ai-assistant/mock-change-set';
import { buildToolChangeSet, type AiProgressEvent } from '@/features/ai-assistant/tool-session';
import { getDemoRequestContext, jsonWithDemoContext } from '@/features/demo-mode/http';
import { assertAiQuota, DemoQuotaExceededError, recordAiUsage } from '@/features/demo-mode/quota';
import { surveyDocumentSchema, type SurveyDocument } from '@/features/survey-schema/schema';

const BUILTIN_NO_MODEL_NOTICE = '当前未配置 AI 模型，这是内置生成器生成的。';
const BUILTIN_QUOTA_NOTICE = 'AI 使用超过了演示站限制，这是内置生成器生成的。';
const GENERIC_AI_ERROR_MESSAGE = 'AI 暂时没能生成修改建议，请稍后重试或换个说法。';
const AUTO_TIMEOUT_ERROR_MESSAGE = 'auto 模式连续切换模型仍超时，请稍后重试或选择具体模型。';
const SINGLE_TIMEOUT_ERROR_MESSAGE = '当前模型响应超时，可以切换到 auto 模式或稍后重试。';
const AUTO_MODEL_TIMEOUT_MS = 30_000;
const SINGLE_MODEL_TIMEOUT_MS = 60_000;
const AUTO_MAX_MODEL_SWITCHES = 3;
const MAX_HISTORY_TURNS = 8;
const conversationHistorySchema = z.array(aiConversationTurnSchema);

// Sent while a streamed request is running. `restart` tells the client to drop the
// operations received so far because another model is taking over.
type AiStreamEvent =
  | AiProgressEvent
  | { type: 'restart' }
  | { type: 'done'; changeSet: AiDraftChangeSet }
  | { type: 'error'; error: string; status: number; code?: string };

type ProgressListener = (event: AiProgressEvent | { type: 'restart' }) => void;

class AiRouteError extends Error {
  constructor(public status: number, public userMessage: string) {
    super(userMessage);
    this.name = 'AiRouteError';
  }
}

function buildFallbackChangeSet(prompt: string, currentDocument: SurveyDocument, notice: string): AiDraftChangeSet {
  return {
    ...buildMockChangeSet(prompt, currentDocument),
    source: 'builtin',
    notice
  };
}

function parseModelSelection(body: unknown) {
  if (!body || typeof body !== 'object' || !('modelSelection' in body)) {
    return 'auto';
  }

  const value = (body as { modelSelection?: unknown }).modelSelection;
  return typeof value === 'string' && value.trim() ? value.trim() : 'auto';
}

function parseHistory(body: unknown): AiConversationTurn[] | undefined {
  if (!body || typeof body !== 'object' || !('history' in body)) {
    return undefined;
  }

  const parsed = conversationHistorySchema.safeParse((body as { history?: unknown }).history);
  if (!parsed.success || parsed.data.length === 0) {
    return undefined;
  }

  return parsed.data.slice(-MAX_HISTORY_TURNS);
}

function attachAiMetadata(changeSet: AiDraftChangeSet, candidate: AiModelCandidate, timedOutModels: string[] = []): AiDraftChangeSet {
  return {
    ...changeSet,
    source: 'ai',
    modelAlias: candidate.alias,
    ...(timedOutModels.length > 0 ? { timedOutModels } : {})
  };
}

async function callCandidate({
  prompt,
  currentDocument,
  candidate,
  timeoutMs,
  history,
  signal,
  onEvent
}: {
  prompt: string;
  currentDocument: SurveyDocument;
  candidate: AiModelCandidate;
  timeoutMs: number;
  history?: AiConversationTurn[];
  signal: AbortSignal;
  onEvent?: ProgressListener;
}) {
  if (!candidate.toolCalling) {
    const changeSet = await buildLocalAiChangeSet({
      prompt,
      currentDocument,
      candidate,
      timeoutMs,
      signal,
      ...(history?.length ? { history } : {})
    });
    if (!changeSet) {
      throw new AiRouteError(502, GENERIC_AI_ERROR_MESSAGE);
    }

    return changeSet;
  }

  let hasEmitted = false;

  try {
    return await buildToolChangeSet({
      prompt,
      currentDocument,
      candidate,
      timeoutMs,
      signal,
      ...(history?.length ? { history } : {}),
      onEvent: (event) => {
        hasEmitted = true;
        onEvent?.(event);
      }
    });
  } catch (error) {
    if (hasEmitted) {
      onEvent?.({ type: 'restart' });
    }

    throw error;
  }
}

async function buildExplicitModelChangeSet({
  prompt,
  currentDocument,
  candidate,
  history,
  signal,
  onEvent
}: {
  prompt: string;
  currentDocument: SurveyDocument;
  candidate: AiModelCandidate;
  history?: AiConversationTurn[];
  signal: AbortSignal;
  onEvent?: ProgressListener;
}) {
  try {
    const changeSet = await callCandidate({
      prompt,
      currentDocument,
      candidate,
      timeoutMs: candidate.singleTimeoutMs ?? SINGLE_MODEL_TIMEOUT_MS,
      history,
      signal,
      onEvent
    });
    return attachAiMetadata(changeSet, candidate);
  } catch (error) {
    if (error instanceof LocalAiError && error.code === 'timeout') {
      throw new AiRouteError(504, SINGLE_TIMEOUT_ERROR_MESSAGE);
    }

    if (error instanceof LocalAiError && error.code === 'aborted') {
      throw new AiRouteError(499, 'AI 生成已中断。');
    }

    if (error instanceof LocalAiError) {
      throw new AiRouteError(502, GENERIC_AI_ERROR_MESSAGE);
    }

    throw error;
  }
}

async function buildAutoModelChangeSet({
  prompt,
  currentDocument,
  candidates,
  history,
  signal,
  onEvent
}: {
  prompt: string;
  currentDocument: SurveyDocument;
  candidates: AiModelCandidate[];
  history?: AiConversationTurn[];
  signal: AbortSignal;
  onEvent?: ProgressListener;
}) {
  const timedOutModels: string[] = [];
  const attempts = candidates.slice(0, AUTO_MAX_MODEL_SWITCHES + 1);
  let hasNonTimeoutFailure = false;

  for (const candidate of attempts) {
    try {
      const changeSet = await callCandidate({
        prompt,
        currentDocument,
        candidate,
        timeoutMs: candidate.autoTimeoutMs ?? AUTO_MODEL_TIMEOUT_MS,
        history,
        signal,
        onEvent
      });
      return attachAiMetadata(changeSet, candidate, timedOutModels);
    } catch (error) {
      if (error instanceof LocalAiError && error.code === 'timeout') {
        timedOutModels.push(candidate.alias);
        continue;
      }

      if (error instanceof LocalAiError && error.code === 'aborted') {
        throw new AiRouteError(499, 'AI 生成已中断。');
      }

      if (error instanceof LocalAiError) {
        hasNonTimeoutFailure = true;
        continue;
      }

      throw error;
    }
  }

  throw new AiRouteError(
    hasNonTimeoutFailure ? 502 : 504,
    hasNonTimeoutFailure ? GENERIC_AI_ERROR_MESSAGE : AUTO_TIMEOUT_ERROR_MESSAGE
  );
}

async function buildAiChangeSet({
  prompt,
  currentDocument,
  modelSelection,
  history,
  signal,
  onEvent
}: {
  prompt: string;
  currentDocument: SurveyDocument;
  modelSelection: string;
  history?: AiConversationTurn[];
  signal: AbortSignal;
  onEvent?: ProgressListener;
}) {
  const candidates = getAiModelCandidates();

  if (candidates.length === 0) {
    return buildFallbackChangeSet(prompt, currentDocument, BUILTIN_NO_MODEL_NOTICE);
  }

  const shouldUseAuto = candidates.length >= 2 && modelSelection === 'auto';
  if (shouldUseAuto) {
    return buildAutoModelChangeSet({ prompt, currentDocument, candidates, history, signal, onEvent });
  }

  const candidate = modelSelection === 'auto'
    ? candidates[0]
    : candidates.find((item) => item.id === modelSelection);

  if (!candidate) {
    throw new AiRouteError(400, '请选择一个可用的 AI 模型。');
  }

  return buildExplicitModelChangeSet({ prompt, currentDocument, candidate, history, signal, onEvent });
}

function toErrorPayload(error: unknown): { error: string; status: number; code?: string } | null {
  if (error instanceof AiRouteError) {
    return { error: error.userMessage, status: error.status };
  }

  if (error instanceof DemoQuotaExceededError) {
    return { error: error.userMessage, status: error.status, code: error.code };
  }

  if (error instanceof LocalAiError) {
    return error.code === 'timeout'
      ? { error: SINGLE_TIMEOUT_ERROR_MESSAGE, status: 504 }
      : { error: GENERIC_AI_ERROR_MESSAGE, status: 502 };
  }

  return null;
}

export async function POST(request: Request) {
  const demoContext = await getDemoRequestContext(request);
  const body = await request.json();
  const prompt = typeof body.prompt === 'string' ? body.prompt : '';
  const currentDocument: SurveyDocument = surveyDocumentSchema.parse(body.currentDocument);
  const modelSelection = parseModelSelection(body);
  const history = parseHistory(body);

  async function run(onEvent?: ProgressListener): Promise<AiDraftChangeSet> {
    if (getAiModelCandidates().length === 0) {
      return buildFallbackChangeSet(prompt, currentDocument, BUILTIN_NO_MODEL_NOTICE);
    }

    try {
      if (demoContext) {
        await assertAiQuota({ store: demoContext.store, ipHash: demoContext.ipHash });
      }
    } catch (error) {
      if (error instanceof DemoQuotaExceededError && error.code === 'AI_DAILY_LIMIT') {
        return buildFallbackChangeSet(prompt, currentDocument, BUILTIN_QUOTA_NOTICE);
      }

      throw error;
    }

    const changeSet = await buildAiChangeSet({
      prompt,
      currentDocument,
      modelSelection,
      history,
      signal: request.signal,
      onEvent
    });

    if (changeSet.source !== 'builtin' && demoContext) {
      await recordAiUsage({
        store: demoContext.store,
        visitorId: demoContext.visitorId,
        ipHash: demoContext.ipHash
      });
    }

    return changeSet;
  }

  if (body.stream === true) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: AiStreamEvent) => {
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
          } catch {
            // The client went away; the upstream request is aborted through request.signal.
          }
        };

        try {
          const changeSet = aiDraftChangeSetSchema.parse(await run(send));
          send({ type: 'done', changeSet });
        } catch (error) {
          send({ type: 'error', ...(toErrorPayload(error) ?? { error: GENERIC_AI_ERROR_MESSAGE, status: 500 }) });
        } finally {
          try {
            controller.close();
          } catch {
            // Already closed by a disconnect.
          }
        }
      }
    });
    const headers = new Headers({
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no'
    });

    if (demoContext?.setCookie) {
      headers.append('Set-Cookie', demoContext.setCookie);
    }

    return new Response(stream, { headers });
  }

  try {
    return jsonWithDemoContext(aiDraftChangeSetSchema.parse(await run()), undefined, demoContext);
  } catch (error) {
    const payload = toErrorPayload(error);
    if (!payload) {
      throw error;
    }

    const { status, ...errorBody } = payload;
    return jsonWithDemoContext(errorBody, { status }, demoContext);
  }
}
