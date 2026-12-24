'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AiBlockMentionPicker, type BlockReferenceTag } from '@/components/editor/AiBlockMentionPicker';
import { BlockTypeIcon } from '@/components/editor/BlockTypeIcon';
import { useShortcutModifier } from '@/hooks/useShortcutModifier';
import {
  aiDraftChangeSetSchema,
  changeOperationSchema,
  type AiConversationTurn,
  type AiDraftChangeSet,
  type ChangeOperation
} from '@/features/ai-assistant/types';
import { AiChangePreview, blockDisplayText, describeOperationBriefly } from '@/components/editor/AiChangePreview';
import { getBlockDisplayText } from '@/features/block-library/definitions';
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
        <strong className="text-[14.5px] leading-6 text-[#161615]">问卷设置</strong>
        <p className="m-0 text-xs leading-5 text-[#6e6d68]">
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

class AiRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiRequestError';
  }
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError';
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
  onGenerationStateChange,
  onNotify
}: {
  initialPrompt?: string;
  externalPrompt?: { id: number; prompt: string; focusBlockId?: string } | null;
  onExternalPromptConsumed?: () => void;
  readOnly?: boolean;
  readOnlyMessage?: string;
  isGenerating?: boolean;
  onGenerationStateChange?: (isGenerating: boolean) => void;
  onNotify?: (message: string) => void;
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
  const [referencedBlockIds, setReferencedBlockIds] = useState<string[]>([]);
  const [mentionPickerOpen, setMentionPickerOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [mentionRange, setMentionRange] = useState<{ start: number; end: number } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeTone, setNoticeTone] = useState<'info' | 'warning'>('info');
  const [liveOperations, setLiveOperations] = useState<string[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const hasAutoRequestedRef = useRef(false);
  const lastExternalPromptIdRef = useRef<number | null>(null);
  const shortcutModifier = useShortcutModifier();
  const interactionDisabled = readOnly || isLoading || isGenerating;
  const conversationRounds = Math.ceil(conversationHistory.length / 2);

  const referencedTags = useMemo<BlockReferenceTag[]>(() => {
    const idSet = new Set(referencedBlockIds);
    return survey.blocks
      .map((block, index) => ({
        id: block.id,
        label: getBlockDisplayText(block),
        type: block.type,
        index: index + 1
      }))
      .filter((item) => idSet.has(item.id));
  }, [referencedBlockIds, survey.blocks]);

  const selectedRefIdSet = useMemo(() => new Set(referencedTags.map((tag) => tag.id)), [referencedTags]);

  function attachReferenceBlock(blockId: string) {
    setReferencedBlockIds((current) => (current.includes(blockId) ? current : [...current, blockId]));
  }

  function removeReferenceBlock(blockId: string) {
    setReferencedBlockIds((current) => current.filter((id) => id !== blockId));
  }

  function handlePromptChange(nextValue: string, caretPosition?: number | null) {
    setPrompt(nextValue);

    const caret = typeof caretPosition === 'number' ? caretPosition : nextValue.length;
    const beforeCaret = nextValue.slice(0, caret);
    const match = beforeCaret.match(/(?:^|\s)([@#])([^\s@#]{0,20})$/);

    if (match && survey.blocks.length > 0) {
      const triggerToken = match[1] + match[2];
      const start = caret - triggerToken.length;
      setMentionRange({ start, end: caret });
      setMentionQuery(match[2]);
      setMentionPickerOpen(true);
    } else if (mentionRange) {
      setMentionPickerOpen(false);
      setMentionRange(null);
      setMentionQuery('');
    }
  }

  function handleSelectMentionTag(tag: BlockReferenceTag) {
    attachReferenceBlock(tag.id);
    const displayTag = `#${tag.label} `;

    if (mentionRange) {
      const nextValue = `${prompt.slice(0, mentionRange.start)}${displayTag}${prompt.slice(mentionRange.end)}`;
      setPrompt(nextValue);
      const nextCaret = mentionRange.start + displayTag.length;
      window.setTimeout(() => {
        textareaRef.current?.focus();
        textareaRef.current?.setSelectionRange(nextCaret, nextCaret);
      }, 0);
    } else if (!prompt.includes(`#${tag.label}`)) {
      const separator = prompt && !/\s$/.test(prompt) ? ' ' : '';
      setPrompt(`${prompt}${separator}${displayTag}`);
      window.setTimeout(() => textareaRef.current?.focus(), 0);
    }

    setMentionPickerOpen(false);
    setMentionRange(null);
    setMentionQuery('');
  }

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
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
    const focusBlockId = externalPrompt.focusBlockId;
    const timer = window.setTimeout(() => {
      if (lastExternalPromptIdRef.current === targetId) {
        return;
      }

      lastExternalPromptIdRef.current = targetId;
      setPrompt(nextPrompt);
      if (focusBlockId) {
        setReferencedBlockIds([focusBlockId]);
      }
      void requestChangesRef.current(nextPrompt, { focusBlockId });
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
      focusBlockId?: string;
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

    const mergedReferences = options.focusBlockId
      ? (() => {
          const target = survey.blocks.find((block) => block.id === options.focusBlockId);
          return target ? [{ id: target.id, label: getBlockDisplayText(target) }] : [];
        })()
      : referencedTags.map((tag) => ({ id: tag.id, label: tag.label }));
    const effectiveFocusBlockId =
      options.focusBlockId ?? (mergedReferences.length === 1 ? mergedReferences[0].id : undefined);

    try {
      const response = await fetch('/api/ai/changes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          prompt: nextPrompt,
          currentDocument: survey,
          modelSelection: 'auto',
          stream: true,
          ...(effectiveFocusBlockId ? { focusBlockId: effectiveFocusBlockId } : {}),
          ...(mergedReferences.length > 0 ? { referencedBlocks: mergedReferences } : {}),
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
      setNoticeTone(payload.source === 'builtin' ? 'warning' : 'info');
      if (payload.notice) {
        const toastText = payload.source === 'builtin'
          ? payload.notice.includes('限制')
            ? 'AI 已达演示站上限，已切换为内置生成器'
            : '当前未配置 AI，已使用内置生成器'
          : 'AI 已自动忽略部分无效修改';
        onNotify?.(toastText);
      }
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
      const nextError = isAbortError(requestError)
        ? AI_GENERATION_ABORTED_MESSAGE
        : requestError instanceof AiRequestError
          ? requestError.message
          : AI_GENERATION_ERROR_MESSAGE;
      setError(nextError);
      if (!isAbortError(requestError)) {
        onNotify?.('AI 生成失败，请查看右侧提示或稍后重试');
      }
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
        <p className="m-0 text-sm leading-6 text-[#6e6d68]">直接描述你想生成或修改的问卷内容，先看变更预览，再决定是否应用。</p>
      </div>

      {readOnly ? (
        <div className="ui-panel-soft border-[#fed7aa] bg-[#fff7ed] p-4 text-sm leading-6 text-[#9a3412]">
          {readOnlyMessage}
        </div>
      ) : null}

      <GlobalSurveySettings readOnly={readOnly || isLoading || isGenerating} />

      <div className="ui-panel-soft p-4">
        <div className="space-y-1">
          <strong className="text-[14.5px] leading-6 text-[#161615]">快速开始</strong>
          <p className="m-0 text-xs leading-5 text-[#6e6d68]">点一个示例填入指令，再用下方按钮生成修改建议。</p>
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
          className="flex flex-col gap-2 rounded-xl border border-black/[0.08] bg-[#faf9f6] p-3"
          data-testid="ai-conversation-context"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[#6b6b66]">
            <span className="font-[600] text-[#3f3f3a]">本轮对话上下文（{conversationRounds} 轮）</span>
            <button
              className="font-[500] text-[#6b6b66] transition-colors hover:text-[#141413] disabled:opacity-50"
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
                  className="flex items-start gap-2 rounded-lg border border-black/[0.06] bg-white px-2.5 py-1.5 text-xs leading-5 text-[#3f3f3a]"
                  key={`user-${index}`}
                >
                  <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#4f46e5]/65" />
                  <span className="min-w-0 flex-1 break-words">{turn.content}</span>
                </div>
              ))}
          </div>
        </div>
      ) : null}

      <div className="ui-field relative">
        <div className="flex items-center justify-between gap-2">
          <span className="ui-field-label">AI 指令</span>
          <div className="flex items-center gap-2">
            {survey.blocks.length > 0 && !interactionDisabled ? (
              <button
                aria-expanded={mentionPickerOpen}
                aria-label="引用题目"
                className="inline-flex items-center gap-1 rounded-md border border-black/[0.08] bg-white px-2 py-0.5 text-[11px] font-medium text-[#4338ca] transition-colors hover:border-[#4f46e5]/30 hover:bg-[#eef2ff]/60"
                onClick={() => {
                  setMentionRange(null);
                  setMentionQuery('');
                  setMentionPickerOpen((open) => !open);
                }}
                type="button"
              >
                <span aria-hidden="true">#</span>
                <span>引用题目</span>
              </button>
            ) : null}
            {(prompt.length > 0 || referencedBlockIds.length > 0) && !interactionDisabled ? (
              <button
                aria-label="清空指令"
                className="inline-flex items-center rounded-md border border-black/[0.08] bg-white px-2 py-0.5 text-[11px] font-medium text-[#6e6d68] transition-colors hover:border-black/20 hover:text-[#161615]"
                onClick={() => {
                  setPrompt('');
                  setReferencedBlockIds([]);
                  setMentionPickerOpen(false);
                  setMentionRange(null);
                  setMentionQuery('');
                  textareaRef.current?.focus();
                }}
                type="button"
              >
                清空
              </button>
            ) : null}
            <span className="text-[11px] text-[#9b9a94]">{shortcutModifier} + Enter 生成</span>
          </div>
        </div>

        <AiBlockMentionPicker
          blocks={survey.blocks}
          onClose={() => {
            setMentionPickerOpen(false);
            setMentionRange(null);
            setMentionQuery('');
          }}
          onSelect={handleSelectMentionTag}
          open={mentionPickerOpen}
          query={mentionQuery}
          selectedIds={selectedRefIdSet}
        />

        <div className="rounded-xl border border-black/[0.14] bg-white transition-all focus-within:border-[#4f46e5] focus-within:ring-[3px] focus-within:ring-[#4f46e5]/12">
          {referencedTags.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-black/[0.06] bg-[#faf9f6] px-2.5 py-2 rounded-t-xl" data-testid="ai-referenced-tags">
              {referencedTags.map((tag) => (
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#4f46e5]/22 bg-[#eef2ff] py-0.5 pl-2 pr-1.5 text-[11.5px] font-medium text-[#312e81]"
                  key={tag.id}
                >
                  <BlockTypeIcon className="text-[#4f46e5]" size={12} type={tag.type} />
                  <span className="max-w-[140px] truncate">
                    #{String(tag.index).padStart(2, '0')} {tag.label}
                  </span>
                  <button
                    aria-label={`移除引用 ${tag.label}`}
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[#4f46e5]/70 transition-colors hover:bg-[#4f46e5]/15 hover:text-[#312e81]"
                    disabled={interactionDisabled}
                    onClick={() => removeReferenceBlock(tag.id)}
                    type="button"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <textarea
            aria-label="AI prompt"
            className="min-h-[112px] w-full resize-y bg-transparent px-3 py-2.5 text-[13.5px] leading-6 text-[#161615] outline-none placeholder:text-[#9b9a94] disabled:bg-[#faf9f6] disabled:text-[#6e6d68]"
            disabled={interactionDisabled}
            onChange={(event) => handlePromptChange(event.target.value, event.target.selectionStart)}
            onKeyDown={(event) => {
              if (mentionPickerOpen && ['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) {
                return;
              }
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && prompt.trim() && !interactionDisabled) {
                event.preventDefault();
                void requestChanges();
              }
            }}
            placeholder="输入需求，或键入 # / @ 选择并引用指定题目（如：给 #参与场次 增加 2 个选项）"
            ref={textareaRef}
            rows={5}
            value={prompt}
          />
        </div>
      </div>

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
      {notice && !pendingChangeSet ? (
        <div
          className={
            noticeTone === 'warning'
              ? 'ui-panel-soft flex items-start justify-between gap-2 border-[#fed7aa] bg-[#fff7ed] p-3 text-sm leading-6 text-[#9a3412]'
              : 'ui-panel-soft flex items-start justify-between gap-2 border-[#c7d2fe] bg-[#eef2ff]/60 p-3 text-sm leading-6 text-[#4338ca]'
          }
          data-testid="ai-panel-notice"
          role="status"
        >
          <span>{notice}</span>
          <button
            aria-label="关闭提示"
            className="shrink-0 rounded px-1 text-current opacity-60 transition-opacity hover:opacity-100"
            onClick={() => setNotice(null)}
            type="button"
          >
            ×
          </button>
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
