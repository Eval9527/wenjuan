import { summarizeOperations } from './change-set';
import { LocalAiError } from './local-ai';
import type { AiModelCandidate } from './model-config';
import { streamToolCalls } from './tool-stream';
import { createToolCallInterpreter } from './tools';
import { aiDraftChangeSetSchema, type AiConversationTurn, type AiDraftChangeSet, type AiReferencedBlock } from './types';
import type { SurveyOperation } from '@/features/editor-core/operations';
import type { SurveyDocument } from '@/features/survey-schema/schema';

export type AiProgressEvent =
  | { type: 'operation'; operation: SurveyOperation }
  | { type: 'rejected'; tool: string; error: string };

// Runs one instruction against a tool-calling model: every tool call becomes an
// operation as soon as it arrives, and the finished batch becomes the change set.
export async function buildToolChangeSet({
  prompt,
  focusBlockId,
  referencedBlocks,
  history,
  currentDocument,
  candidate,
  timeoutMs,
  fetchImpl,
  signal,
  onEvent
}: {
  prompt: string;
  focusBlockId?: string;
  referencedBlocks?: AiReferencedBlock[];
  history?: AiConversationTurn[];
  currentDocument: SurveyDocument;
  candidate: AiModelCandidate;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  onEvent?: (event: AiProgressEvent) => void;
}): Promise<AiDraftChangeSet> {
  const interpreter = createToolCallInterpreter(currentDocument);
  let rejectedCount = 0;

  const debugEnabled = ['1', 'true', 'yes', 'on'].includes((process.env.WENJUAN_AI_DEBUG ?? '').trim().toLowerCase());
  const rejectedReasons: string[] = [];

  const calls = streamToolCalls({
    candidate, prompt, focusBlockId, referencedBlocks, history, currentDocument, timeoutMs, fetchImpl, signal
  });
  for await (const call of calls) {
    const result = interpreter.interpret(call);

    if (result.ok) {
      onEvent?.({ type: 'operation', operation: result.operation });
    } else {
      rejectedCount += 1;
      rejectedReasons.push(`${call.name}: ${result.error}`);
      if (debugEnabled) {
        console.warn('[wenjuan-ai] rejected tool call:', {
          model: candidate.model,
          tool: call.name,
          error: result.error,
          args: call.args
        });
      }
      onEvent?.({ type: 'rejected', tool: call.name, error: result.error });
    }
  }

  if (interpreter.operations.length === 0) {
    if (debugEnabled) {
      console.warn('[wenjuan-ai] no valid operations produced:', {
        model: candidate.model,
        prompt: prompt.slice(0, 200),
        rejectedCount,
        rejectedReasons
      });
    }
    throw new LocalAiError('AI 没有生成任何可应用的问卷修改', 'no-changes');
  }

  return aiDraftChangeSetSchema.parse({
    id: `change-${crypto.randomUUID()}`,
    basedOnVersion: currentDocument.meta.version,
    userIntent: prompt,
    summary: summarizeOperations(interpreter.operations),
    operations: interpreter.operations,
    nextDocument: {
      ...interpreter.document,
      meta: {
        ...currentDocument.meta,
        version: currentDocument.meta.version + 1,
        updatedAt: new Date().toISOString()
      }
    },
    ...(rejectedCount > 0
      ? { rejectedCount, notice: `AI 给出的 ${rejectedCount} 条修改无效，已自动忽略。` }
      : {})
  });
}
