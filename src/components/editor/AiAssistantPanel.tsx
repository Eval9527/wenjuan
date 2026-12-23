'use client';

import { useEffect, useRef, useState } from 'react';
import {
  aiDraftChangeSetSchema,
  changeOperationSchema,
  type AiConversationTurn,
  type AiDraftChangeSet,
  type ChangeOperation
} from '@/features/ai-assistant/types';
import { AiChangePreview, blockDisplayText, describeOperationBriefly } from '@/components/editor/AiChangePreview';
import { useEditorStore } from './editor-store-context';

const QUICK_PROMPTS = [
  {
    label: '活动报名',
    prompt: '生成一个活动报名问卷，包含标题、姓名填写、单选参与场次'
  },
  {
    label: '满意度回访',
    prompt: '生成一个满意度回访问卷，包含标题、单选满意度、多选改进方向'
  },
  {
    label: '线索收集',
    prompt: '生成一个销售线索收集问卷，包含标题、姓名填写、单选需求类型'
  }
] as const;

function GlobalSurveySettings({ readOnly = false }: { readOnly?: boolean }) {
  const surveyTitle = useEditorStore((state) => state.survey.title);
  const surveyDescription = useEditorStore((state) => state.survey.description ?? '');
  const submitLabel = useEditorStore((state) => state.survey.settings.submitLabel);
  const updateSurveyTitle = useEditorStore((state) => state.updateSurveyTitle);
  const updateSurveySettings = useEditorStore((state) => state.updateSurveySettings);
  const [draftTitle, setDraftTitle] = useState(surveyTitle);
  const [draftDescription, setDraftDescription] = useState(surveyDescription);
  const [draftSubmitLabel, setDraftSubmitLabel] = useState(submitLabel);
  const [isComposingTitle, setIsComposingTitle] = useState(false);
  const [isComposingDescription, setIsComposingDescription] = useState(false);
  const [isComposingSubmitLabel, setIsComposingSubmitLabel] = useState(false);

  useEffect(() => {
    if (!isComposingTitle) {
      setDraftTitle(surveyTitle);
    }
  }, [isComposingTitle, surveyTitle]);

  useEffect(() => {
    if (!isComposingDescription) {
      setDraftDescription(surveyDescription);
    }
  }, [isComposingDescription, surveyDescription]);

  useEffect(() => {
    if (!isComposingSubmitLabel) {
      setDraftSubmitLabel(submitLabel);
    }
  }, [isComposingSubmitLabel, submitLabel]);

  function commitTitle(nextTitle: string) {
    const normalizedTitle = nextTitle.trim();

    if (!readOnly && normalizedTitle && normalizedTitle !== surveyTitle) {
      updateSurveyTitle(normalizedTitle);
    }
  }

  function commitDescription(nextDescription: string) {
    if (readOnly) {
      return;
    }

    const normalizedNext = nextDescription.trim() ? nextDescription : null;
    const normalizedCurrent = surveyDescription.trim() ? surveyDescription : null;
    if (normalizedNext !== normalizedCurrent) {
      updateSurveySettings({ description: normalizedNext });
    }
  }

  function commitSubmitLabel(nextSubmitLabel: string) {
    const normalizedLabel = nextSubmitLabel.trim();

    if (!readOnly && normalizedLabel && normalizedLabel !== submitLabel) {
      updateSurveySettings({ submitLabel: normalizedLabel });
    }
  }

  return (
    <div className="ai-global-settings ui-panel-soft p-4">
      <div className="space-y-1">
        <strong className="text-[15px] leading-6 text-[#101828]">问卷设置</strong>
        <p className="m-0 text-xs leading-5 text-[#667085]">
          这里设置整份问卷标题、说明和提交按钮文案，不会同步修改画布里的标题组件。
        </p>
      </div>
      <label className="ui-field mt-3">
        <span className="ui-field-label">全局问卷标题</span>
        <input
          aria-label="全局问卷标题"
          className="ui-input"
          disabled={readOnly}
          onBlur={(event) => {
            if (!event.target.value.trim()) {
              setDraftTitle(surveyTitle);
              return;
            }
            commitTitle(event.target.value);
          }}
          onChange={(event) => {
            setDraftTitle(event.target.value);
            if (!isComposingTitle) {
              commitTitle(event.target.value);
            }
          }}
          onCompositionEnd={(event) => {
            setIsComposingTitle(false);
            setDraftTitle(event.currentTarget.value);
            commitTitle(event.currentTarget.value);
          }}
          onCompositionStart={() => setIsComposingTitle(true)}
          placeholder="输入问卷标题"
          type="text"
          value={draftTitle}
        />
      </label>
      <label className="ui-field mt-3">
        <span className="ui-field-label">问卷说明</span>
        <textarea
          aria-label="问卷说明"
          className="ui-textarea"
          disabled={readOnly}
          onBlur={(event) => commitDescription(event.target.value)}
          onChange={(event) => {
            setDraftDescription(event.target.value);
            if (!isComposingDescription) {
              commitDescription(event.target.value);
            }
          }}
          onCompositionEnd={(event) => {
            setIsComposingDescription(false);
            setDraftDescription(event.currentTarget.value);
            commitDescription(event.currentTarget.value);
          }}
          onCompositionStart={() => setIsComposingDescription(true)}
          placeholder="可选：向填写者说明问卷目的、预计耗时等"
          rows={2}
          value={draftDescription}
        />
      </label>
      <label className="ui-field mt-3">
        <span className="ui-field-label">提交按钮文案</span>
        <input
          aria-label="提交按钮文案"
          className="ui-input"
          disabled={readOnly}
          onBlur={(event) => {
            if (!event.target.value.trim()) {
              setDraftSubmitLabel(submitLabel);
              return;
            }
            commitSubmitLabel(event.target.value);
          }}
          onChange={(event) => {
            setDraftSubmitLabel(event.target.value);
            if (!isComposingSubmitLabel) {
              commitSubmitLabel(event.target.value);
            }
          }}
          onCompositionEnd={(event) => {
            setIsComposingSubmitLabel(false);
            setDraftSubmitLabel(event.currentTarget.value);
            commitSubmitLabel(event.currentTarget.value);
          }}
          onCompositionStart={() => setIsComposingSubmitLabel(true)}
          placeholder="例如：提交问卷"
          type="text"
          value={draftSubmitLabel}
        />
      </label>
    </div>
  );
}

const AI_GENERATION_ERROR_MESSAGE = 'AI 暂时没能生成修改建议，请稍后重试或换个说法。';
const AI_GENERATION_ABORTED_MESSAGE = '已中断生成，当前问卷没有变化。';

type AiModelOption = {
  id: string;
  alias: string;
  providerAlias: string;
  primary: boolean;
};

type AiModelOptionsResponse = {
  mode: 'configured' | 'builtin-only';
  defaultSelection: string;
  showSelector: boolean;
  models: AiModelOption[];
};

class AiRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiRequestError';
  }
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError';
}

function isAiModelOptionsResponse(value: unknown): value is AiModelOptionsResponse {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const payload = value as Partial<AiModelOptionsResponse>;
  return (payload.mode === 'configured' || payload.mode === 'builtin-only') &&
    typeof payload.defaultSelection === 'string' &&
    typeof payload.showSelector === 'boolean' &&
    Array.isArray(payload.models);
}

function isSafeUserFacingAiError(message: string) {
  return !/(本地\s*AI|openai-compatible|localhost|127\.0\.0\.1|https?:\/\/|api[_ -]?key|stack|trace)/i.test(message);
}

async function readAiErrorMessage(response: Response) {
  try {
    const payload = await response.json();
    const message = typeof payload?.error === 'string' ? payload.error.trim() : '';
    if (message && isSafeUserFacingAiError(message)) {
      return message;
    }
  } catch {
    // Keep the generic message below.
  }

  return AI_GENERATION_ERROR_MESSAGE;
}

type ChangeSetStreamHandlers = {
  onOperation: (operation: ChangeOperation) => void;
  onRestart: () => void;
};

// The endpoint streams newline-delimited JSON events while a tool-calling model
// works, and falls back to a single JSON change set otherwise.
async function readChangeSetResponse(response: Response, handlers: ChangeSetStreamHandlers) {
  if (!response.body || !response.headers.get('content-type')?.includes('ndjson')) {
    return aiDraftChangeSetSchema.parse(await response.json());
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let changeSet: AiDraftChangeSet | null = null;

  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });

    const lines = buffer.split('\n');
    buffer = done ? '' : (lines.pop() ?? '');

    for (const line of lines) {
      if (!line.trim()) continue;

      const event = JSON.parse(line);
      if (event.type === 'operation') {
        const operation = changeOperationSchema.safeParse(event.operation);
        if (operation.success) handlers.onOperation(operation.data);
      } else if (event.type === 'restart') {
        handlers.onRestart();
      } else if (event.type === 'done') {
        changeSet = aiDraftChangeSetSchema.parse(event.changeSet);
      } else if (event.type === 'error') {
        const message = typeof event.error === 'string' ? event.error.trim() : '';
        throw new AiRequestError(message && isSafeUserFacingAiError(message) ? message : AI_GENERATION_ERROR_MESSAGE);
      }
    }

    if (done) break;
  }

  if (!changeSet) {
    throw new AiRequestError(AI_GENERATION_ERROR_MESSAGE);
  }

  return changeSet;
}

function clearEditorUrlParams(paramNames: string[]) {
  if (typeof window === 'undefined' || !paramNames.length) {
    return;
  }

  const url = new URL(window.location.href);
  let changed = false;

  for (const paramName of paramNames) {
    if (url.searchParams.has(paramName)) {
      url.searchParams.delete(paramName);
      changed = true;
    }
  }

  if (changed) {
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }
}

const MAX_CONVERSATION_TURNS = 6;

export function AiAssistantPanel({
  initialPrompt,
  externalPrompt = null,
  onExternalPromptConsumed,
  readOnly = false,
  readOnlyMessage = '当前问卷已经收集到答卷，AI 改卷能力暂时关闭，避免直接覆盖已在收集中的版本。',
  isGenerating = false,
  onGenerationStateChange
}: {
  initialPrompt?: string;
  externalPrompt?: { id: number; prompt: string } | null;
  onExternalPromptConsumed?: () => void;
  readOnly?: boolean;
  readOnlyMessage?: string;
  isGenerating?: boolean;
  onGenerationStateChange?: (isGenerating: boolean) => void;
}) {
  const survey = useEditorStore((state) => state.survey);
  const pendingChangeSet = useEditorStore((state) => state.pendingChangeSet);
  const setPendingChangeSet = useEditorStore((state) => state.setPendingChangeSet);
  const discardPendingChangeSet = useEditorStore((state) => state.discardPendingChangeSet);
  const applyPendingChangeSet = useEditorStore((state) => state.applyPendingChangeSet);
  const applyChangeSet = useEditorStore((state) => state.applyChangeSet);
  const normalizedInitialPrompt = initialPrompt?.trim() ?? '';
  const [prompt, setPrompt] = useState(normalizedInitialPrompt);
  const [conversationHistory, setConversationHistory] = useState<AiConversationTurn[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [liveOperations, setLiveOperations] = useState<string[]>([]);
  const [modelOptions, setModelOptions] = useState<AiModelOptionsResponse | null>(null);
  const [modelSelection, setModelSelection] = useState('auto');
  const abortControllerRef = useRef<AbortController | null>(null);
  const hasAutoRequestedRef = useRef(false);
  const lastExternalPromptIdRef = useRef<number | null>(null);
  const interactionDisabled = readOnly || isLoading || isGenerating;
  const showModelSelector = Boolean(modelOptions?.showSelector && modelOptions.models.length >= 2);
  const conversationRounds = Math.ceil(conversationHistory.length / 2);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let mounted = true;

    async function loadModelOptions() {
      try {
        const response = await fetch('/api/ai/models');
        if (!response.ok) {
          return;
        }

        const payload = await response.json();
        if (!mounted || !isAiModelOptionsResponse(payload)) {
          return;
        }

        setModelOptions(payload);
        setModelSelection(payload.defaultSelection || 'auto');
      } catch {
        // The selector is progressive enhancement; generation can still proceed.
      }
    }

    void loadModelOptions();

    return () => {
      mounted = false;
    };
  }, []);

  const requestChangesRef = useRef(requestChanges);
  requestChangesRef.current = requestChanges;

  useEffect(() => {
    const nextPrompt = initialPrompt?.trim();

    if (!nextPrompt || readOnly || hasAutoRequestedRef.current) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (hasAutoRequestedRef.current) {
        return;
      }

      hasAutoRequestedRef.current = true;
      setPrompt(nextPrompt);
      void requestChangesRef.current(nextPrompt, { clearAiPromptFromUrl: true });
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [initialPrompt, readOnly]);

  const onExternalPromptConsumedRef = useRef(onExternalPromptConsumed);
  onExternalPromptConsumedRef.current = onExternalPromptConsumed;

  useEffect(() => {
    const nextPrompt = externalPrompt?.prompt.trim();

    if (!externalPrompt || !nextPrompt || readOnly || lastExternalPromptIdRef.current === externalPrompt.id) {
      return;
    }

    const targetId = externalPrompt.id;
    const timer = window.setTimeout(() => {
      if (lastExternalPromptIdRef.current === targetId) {
        return;
      }

      lastExternalPromptIdRef.current = targetId;
      setPrompt(nextPrompt);
      void requestChangesRef.current(nextPrompt);
      onExternalPromptConsumedRef.current?.();
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [externalPrompt, readOnly]);

  async function requestChanges(
    nextPrompt = prompt,
    options: {
      clearAiPromptFromUrl?: boolean;
    } = {}
  ) {
    if (readOnly || isLoading || isGenerating) {
      return;
    }

    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    setIsLoading(true);
    onGenerationStateChange?.(true);
    setError(null);
    setNotice(null);
    setLiveOperations([]);

    const blockLabels = new Map(survey.blocks.map((block) => [block.id, blockDisplayText(block)]));

    try {
      const response = await fetch('/api/ai/changes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          prompt: nextPrompt,
          currentDocument: survey,
          modelSelection,
          stream: true,
          ...(conversationHistory.length > 0 ? { history: conversationHistory } : {})
        }),
        signal: abortController.signal
      });

      if (!response.ok) {
        throw new AiRequestError(await readAiErrorMessage(response));
      }

      const payload = await readChangeSetResponse(response, {
        onOperation: (operation) => {
          if (operation.type === 'addBlock') {
            blockLabels.set(operation.block.id, blockDisplayText(operation.block));
          }
          const description = describeOperationBriefly(operation, blockLabels);
          setLiveOperations((current) => [...current, description]);
        },
        onRestart: () => setLiveOperations([])
      });
      setNotice(payload.notice ?? null);
      const trimmedPrompt = nextPrompt.trim();
      if (trimmedPrompt && payload.summary.trim()) {
        setConversationHistory((current) => [
          ...current,
          { role: 'user' as const, content: trimmedPrompt },
          { role: 'assistant' as const, content: payload.summary.trim() }
        ].slice(-MAX_CONVERSATION_TURNS));
      }
      if (survey.blocks.length === 0) {
        applyChangeSet(payload);
      } else {
        setPendingChangeSet(payload);
      }

      if (options.clearAiPromptFromUrl) {
        clearEditorUrlParams(['aiPrompt']);
      }
    } catch (requestError) {
      setError(
        isAbortError(requestError)
          ? AI_GENERATION_ABORTED_MESSAGE
          : requestError instanceof AiRequestError
            ? requestError.message
            : AI_GENERATION_ERROR_MESSAGE
      );
    } finally {
      if (abortControllerRef.current === abortController) {
        abortControllerRef.current = null;
      }
      setIsLoading(false);
      setLiveOperations([]);
      onGenerationStateChange?.(false);
    }
  }

  function cancelGeneration() {
    abortControllerRef.current?.abort();
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="space-y-2">
        <h3 className="ui-section-title text-[18px] flex items-center gap-2">
          <span aria-hidden="true" className="ai-title-icon">
            AI
          </span>
          <span>AI 助手</span>
        </h3>
        <p className="m-0 text-sm leading-6 text-[#667085]">直接描述你想生成或修改的问卷内容，先看变更预览，再决定是否应用。</p>
      </div>

      {readOnly ? (
        <div className="ui-panel-soft border-[#fed7aa] bg-[#fff7ed] p-4 text-sm leading-6 text-[#9a3412]">
          {readOnlyMessage}
        </div>
      ) : null}

      <GlobalSurveySettings readOnly={readOnly || isLoading || isGenerating} />

      <div className="ui-panel-soft p-4">
        <div className="space-y-1">
          <strong className="text-[15px] leading-6 text-[#101828]">快速开始</strong>
          <p className="m-0 text-xs leading-5 text-[#667085]">点一个示例填入指令，再用下方按钮生成修改建议。</p>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {QUICK_PROMPTS.map((item) => (
            <button
              className="ui-btn ui-btn-secondary"
              disabled={interactionDisabled}
              key={item.label}
              onClick={() => setPrompt(item.prompt)}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>


      {conversationHistory.length > 0 ? (
        <div
          className="flex flex-col gap-2 rounded-xl border border-[#4f46e5]/18 bg-[#eef2ff]/45 p-3"
          data-testid="ai-conversation-context"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[#4338ca]">
            <span className="font-[600]">本轮对话上下文（{conversationRounds} 轮）</span>
            <button
              className="font-[600] text-[#4338ca] underline-offset-2 hover:underline disabled:opacity-50"
              disabled={interactionDisabled}
              onClick={() => setConversationHistory([])}
              type="button"
            >
              清空上下文
            </button>
          </div>
          <div className="flex max-h-36 flex-col gap-1.5 overflow-y-auto pr-0.5">
            {conversationHistory
              .filter((turn) => turn.role === 'user')
              .map((turn, index) => (
                <div
                  className="self-end max-w-[95%] rounded-lg bg-[#18181b] px-2.5 py-1.5 text-xs leading-5 text-white"
                  key={`user-${index}`}
                >
                  {turn.content}
                </div>
              ))}
          </div>
        </div>
      ) : null}

      <label className="ui-field">
        <div className="flex items-center justify-between gap-2">
          <span className="ui-field-label">AI 指令</span>
          <span className="text-[11px] text-[#9b9a94]">⌘ + Enter 生成</span>
        </div>
        <textarea
          aria-label="AI prompt"
          className="ui-textarea"
          disabled={interactionDisabled}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && prompt.trim() && !interactionDisabled) {
              event.preventDefault();
              void requestChanges();
            }
          }}
          placeholder="例如：生成一个用户满意度问卷，先给我一个标题、姓名填写、满意度评分和改进方向多选。"
          rows={5}
          value={prompt}
        />
      </label>

      {showModelSelector ? (
        <label className="ui-field ai-model-selector">
          <span className="ui-field-label">AI 模型</span>
          <select
            aria-label="AI 模型"
            className="ui-select"
            disabled={interactionDisabled}
            onChange={(event) => setModelSelection(event.target.value)}
            value={modelSelection}
          >
            <option value="auto">auto 模式</option>
            {modelOptions?.models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.alias} · {model.providerAlias}
              </option>
            ))}
          </select>
          <span className="text-xs leading-5 text-[#667085]">
            auto 模式会优先使用主模型，超时后自动切换备用模型。
          </span>
        </label>
      ) : null}

      <button
        aria-label={isLoading ? '生成中' : '生成修改建议'}
        className={[
          'ui-btn ui-btn-primary w-full ai-generate-button',
          isLoading ? 'ai-generate-button--loading' : ''
        ].join(' ')}
        disabled={!prompt.trim() || interactionDisabled}
        onClick={() => requestChanges()}
        type="button"
      >
        <span className="flex items-center justify-center gap-2">
          {isLoading ? (
            <span aria-hidden="true" className="home-loading-dot home-loading-dot--light" />
          ) : (
            <svg
              aria-hidden="true"
              className="ai-button-spark"
              fill="none"
              height="15"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              viewBox="0 0 24 24"
              width="15"
            >
              <path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3Z" />
            </svg>
          )}
          {isLoading ? '正在推演修改...' : '生成修改建议'}
        </span>
      </button>

      {isLoading || isGenerating ? (
        <div className="ai-generation-hint" role="status">
          <div className="flex items-start gap-2.5">
            <span
              aria-hidden="true"
              className="mt-1.5 inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-[#4f46e5]"
            />
            <div className="space-y-0.5">
              <p className="m-0 text-xs font-[600] leading-5 text-[#141413]">
                {survey.blocks.length === 0
                  ? '当前问卷为空，生成完成后会直接放到画布里。'
                  : '这一步不会直接修改问卷，生成后会先给你预览。'}
              </p>
              <p className="m-0 text-[11.5px] leading-5 text-[#6b6b66]">如果觉得等太久，可以中断后换个说法再试。</p>
            </div>
          </div>
          {liveOperations.length ? (
            <div className="space-y-1.5 rounded-lg border border-black/6 bg-white/80 p-2.5" data-testid="ai-live-operations">
              <p className="m-0 text-xs font-[600] leading-5 text-[#4338ca]">AI 已给出 {liveOperations.length} 条修改</p>
              <ol aria-label="AI 正在生成的修改" className="m-0 max-h-40 list-decimal space-y-1 overflow-auto pl-4 text-xs leading-5 text-[#44443f]">
                {liveOperations.map((description, index) => (
                  <li key={`${index}-${description}`}>{description}</li>
                ))}
              </ol>
            </div>
          ) : null}
          <button className="ui-btn ui-btn-secondary w-full" onClick={cancelGeneration} type="button">
            中断生成
          </button>
        </div>
      ) : null}

      {error ? <p className="m-0 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-sm text-[#b42318]">{error}</p> : null}
      {notice ? (
        <div className="ui-panel-soft border-[#c7d2fe] bg-[#eef2ff]/60 p-3 text-sm leading-6 text-[#4338ca]">
          {notice}
        </div>
      ) : null}
      {pendingChangeSet ? (
        <div
          aria-labelledby="ai-change-preview-title"
          aria-modal="true"
          className="editor-ai-modal-backdrop"
          role="dialog"
        >
          <div className="editor-ai-modal">
            <AiChangePreview
              changeSet={pendingChangeSet}
              currentDocument={survey}
              onApply={applyPendingChangeSet}
              onDiscard={discardPendingChangeSet}
            />
          </div>
        </div>
      ) : null}
    </section>
  );
}
