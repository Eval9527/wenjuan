'use client';

import Link from 'next/link';
import type { FormEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShareQrModal } from '@/components/surveys/ShareQrModal';
import type { SurveyResponseValue } from '@/features/persistence/contracts';
import { SurveyRenderer } from '@/features/renderer/SurveyRenderer';
import type { RendererMode } from '@/features/renderer/renderers';
import { buildSurveySubmissionCookie } from '@/features/responses/submission-cookie';
import { getVisibleQuestionBlocks } from '@/features/survey-schema/logic';
import type { SurveyDocument } from '@/features/survey-schema/schema';

const DEBOUNCED_INPUT_TYPES = new Set([
  'text',
  'number',
  'date',
  'email',
  'tel',
  'url',
  'search'
]);

function toAnswerPayload(formData: FormData) {
  const answers: Record<string, string | string[]> = {};

  for (const [field, value] of formData.entries()) {
    if (typeof value !== 'string') {
      continue;
    }

    const existing = answers[field];

    if (existing === undefined) {
      answers[field] = value;
      continue;
    }

    if (Array.isArray(existing)) {
      answers[field] = [...existing, value];
      continue;
    }

    answers[field] = [existing, value];
  }

  return answers;
}

function countAnsweredQuestions(
  answers: Record<string, SurveyResponseValue | undefined>,
  questionIds: Set<string>
) {
  let answered = 0;

  for (const id of questionIds) {
    const val = answers[id];
    if (Array.isArray(val) ? val.some((item) => item.trim().length > 0) : typeof val === 'string' && val.trim().length > 0) {
      answered += 1;
    }
  }

  return answered;
}

function areAnswerMapsEqual(
  left: Record<string, SurveyResponseValue>,
  right: Record<string, SurveyResponseValue>
) {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }

  for (const key of leftKeys) {
    const a = left[key];
    const b = right[key];
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
        return false;
      }
      for (let i = 0; i < a.length; i += 1) {
        if (a[i] !== b[i]) return false;
      }
    } else if (a !== b) {
      return false;
    }
  }

  return true;
}

export function PublishedSurveyPage({
  surveyId,
  document,
  initialSubmitted = false
}: {
  surveyId: string;
  document: SurveyDocument;
  initialSubmitted?: boolean;
}) {
  const [submitted, setSubmitted] = useState(initialSubmitted);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [rendererMode, setRendererMode] = useState<RendererMode>('published-desktop');
  const [liveAnswers, setLiveAnswers] = useState<Record<string, SurveyResponseValue>>({});
  const [shareOpen, setShareOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [closeHint, setCloseHint] = useState('');
  const formRef = useRef<HTMLFormElement | null>(null);
  const inputSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isCompact = rendererMode === 'published-mobile';

  const conditionSourceIds = useMemo(
    () =>
      new Set(
        document.blocks
          .map((block) => ('visibleWhen' in block ? block.visibleWhen?.blockId : undefined))
          .filter((blockId): blockId is string => Boolean(blockId))
      ),
    [document.blocks]
  );

  const visibleQuestionIds = useMemo(
    () => new Set(getVisibleQuestionBlocks(document, liveAnswers).map((block) => block.id)),
    [document, liveAnswers]
  );
  const totalQuestions = visibleQuestionIds.size;
  const answeredCount = useMemo(
    () => countAnsweredQuestions(liveAnswers, visibleQuestionIds),
    [liveAnswers, visibleQuestionIds]
  );
  const progressPercent = totalQuestions > 0 ? Math.min(100, Math.round((answeredCount / totalQuestions) * 100)) : 0;

  useEffect(() => {
    function syncRendererMode() {
      setRendererMode(window.innerWidth <= 640 ? 'published-mobile' : 'published-desktop');
    }

    syncRendererMode();
    window.addEventListener('resize', syncRendererMode);

    return () => {
      window.removeEventListener('resize', syncRendererMode);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (inputSyncTimerRef.current) {
        clearTimeout(inputSyncTimerRef.current);
      }
    };
  }, []);

  const syncProgressImmediate = useCallback(() => {
    if (inputSyncTimerRef.current) {
      clearTimeout(inputSyncTimerRef.current);
      inputSyncTimerRef.current = null;
    }

    if (!formRef.current) {
      return;
    }

    const nextAnswers = toAnswerPayload(new FormData(formRef.current));
    setLiveAnswers((current) => (areAnswerMapsEqual(current, nextAnswers) ? current : nextAnswers));
  }, []);

  const syncProgressDebounced = useCallback(() => {
    if (inputSyncTimerRef.current) {
      clearTimeout(inputSyncTimerRef.current);
    }

    inputSyncTimerRef.current = setTimeout(() => {
      inputSyncTimerRef.current = null;
      syncProgressImmediate();
    }, 120);
  }, [syncProgressImmediate]);

  const handleFormChange = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      const target = event.target;
      const isDebouncedTextField =
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLInputElement && DEBOUNCED_INPUT_TYPES.has(target.type));

      if (isDebouncedTextField && !conditionSourceIds.has(target.name)) {
        syncProgressDebounced();
        return;
      }

      syncProgressImmediate();
    },
    [conditionSourceIds, syncProgressDebounced, syncProgressImmediate]
  );

  function handleOpenShare() {
    if (typeof window !== 'undefined') {
      setShareUrl(new URL(`/f/${surveyId}`, window.location.origin).toString());
    }
    setShareOpen(true);
  }

  function handleClosePage() {
    if (typeof window !== 'undefined') {
      window.close();
      setCloseHint('若浏览器未自动关闭窗口，请直接关闭当前标签页即可。');
    }
  }

  return (
    <main
      className="published-survey-stage"
      style={{
        flex: 1,
        padding: isCompact ? 0 : '36px 24px 64px',
        background: 'var(--page-bg)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center'
      }}
    >
      <div
        className="editor-preview-frame published-survey-frame"
        style={{
          height: 'auto',
          minHeight: isCompact ? '100%' : 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          borderRadius: isCompact ? 0 : 18,
          margin: 0
        }}
      >
        {!submitted && totalQuestions > 0 ? (
          <div className="published-progress" aria-label="作答进度">
            <div className="published-progress__meta">
              <span className="published-progress__title">{document.title}</span>
              <span className="published-progress__count">
                已完成 <strong>{answeredCount}</strong> / {totalQuestions} 题
              </span>
            </div>
            <div className="published-progress__track" aria-hidden="true">
              <div
                className="published-progress__bar"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        ) : null}

        {submitted ? (
          <section className="published-success-card">
            <div className="published-success-badge" aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </div>
            <div className="space-y-2">
              <strong className="block text-[24px] font-[700] tracking-tight text-[#141413]">
                提交成功，感谢填写
              </strong>
              <p className="m-0 text-[15px] leading-6 text-[#6b6b66]">
                您的答卷已成功记录。
              </p>
              <p className="m-0 text-xs text-[#9b9a94]">
                《{document.title}》
              </p>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-center gap-2.5">
              <button
                className="ui-btn ui-btn-primary"
                onClick={handleOpenShare}
                type="button"
              >
                分享问卷给好友
              </button>
              <Link
                className="ui-btn ui-btn-secondary"
                href="/"
              >
                用 AI 制作同款问卷
              </Link>
              <button
                className="ui-btn ui-btn-ghost"
                onClick={handleClosePage}
                type="button"
              >
                关闭页面
              </button>
            </div>

            {closeHint ? (
              <p className="m-0 text-xs text-[#6b6b66]" role="status">
                {closeHint}
              </p>
            ) : null}
          </section>
        ) : (
          <form
            ref={formRef}
            className="published-survey-form"
            data-testid="published-survey-form"
            onChange={handleFormChange}
            onSubmit={async (event) => {
              event.preventDefault();
              setIsSubmitting(true);
              setError(null);

              try {
                const response = await fetch(`/api/surveys/${surveyId}/responses`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json'
                  },
                  body: JSON.stringify({
                    answers: toAnswerPayload(new FormData(event.currentTarget))
                  })
                });

                if (response.status === 400 || response.status === 403 || response.status === 429) {
                  const payload = await response.json().catch(() => null);
                  setError(typeof payload?.error === 'string' ? payload.error : '提交内容有误，请检查后重试');
                  return;
                }

                if (!response.ok) {
                  throw new Error('Response submit failed');
                }

                await response.json();
                globalThis.document.cookie = buildSurveySubmissionCookie(surveyId);
                setSubmitted(true);
              } catch (submitError) {
                setError(submitError instanceof Error ? '提交失败，请稍后重试' : '提交失败');
              } finally {
                setIsSubmitting(false);
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
          >
            <SurveyRenderer answers={liveAnswers} document={document} mode={rendererMode} />
            <div className="published-submit-footer">
              {error ? (
                <p className="m-0 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-sm text-[#b42318]" role="alert">
                  {error}
                </p>
              ) : null}
              <button
                aria-label={isSubmitting ? '提交中' : document.settings.submitLabel}
                className="ui-btn ui-btn-primary w-full"
                disabled={isSubmitting}
                type="submit"
                style={{ height: 48, fontSize: 15, borderRadius: 12 }}
              >
                {isSubmitting ? <span aria-hidden="true" className="home-loading-dot home-loading-dot--light" /> : null}
                {isSubmitting ? '提交中...' : document.settings.submitLabel}
              </button>
            </div>
          </form>
        )}
      </div>

      <footer className="mt-6 text-center text-xs text-[#9b9a94]">
        由 Wenjuan AI 问卷工作台提供支持
      </footer>

      <ShareQrModal
        onClose={() => setShareOpen(false)}
        open={shareOpen}
        title={document.title}
        url={shareUrl}
      />
    </main>
  );
}
