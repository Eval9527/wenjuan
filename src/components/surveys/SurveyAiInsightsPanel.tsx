'use client';

import { useEffect, useRef, useState } from 'react';
import { aiSurveyInsightsSchema, type AiSurveyInsights } from '@/features/ai-assistant/response-insights';

const DEFAULT_ERROR_MESSAGE = 'AI 暂时没能生成答卷洞察，请稍后重试。';

const ANALYSIS_STAGES = [
  '汇总题项分布与评分均值',
  '聚类开放文本与高频观点',
  '提炼核心结论与行动建议'
] as const;

export function SurveyAiInsightsPanel({
  surveyId,
  responseCount
}: {
  surveyId: string;
  responseCount: number;
}) {
  const [insights, setInsights] = useState<AiSurveyInsights | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [activeStage, setActiveStage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasResponses = responseCount > 0;

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  function showToast(message: string) {
    setToast(message);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => setToast(null), 4500);
  }

  useEffect(() => {
    if (!isLoading) {
      setActiveStage(0);
      return;
    }

    setActiveStage(0);
    const stageOneTimer = window.setTimeout(() => setActiveStage(1), 1100);
    const stageTwoTimer = window.setTimeout(() => setActiveStage(2), 2400);

    return () => {
      window.clearTimeout(stageOneTimer);
      window.clearTimeout(stageTwoTimer);
    };
  }, [isLoading]);

  async function handleGenerate() {
    if (!hasResponses || isLoading) {
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ surveyId })
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const message = payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : DEFAULT_ERROR_MESSAGE;
        setError(message);
        return;
      }

      const parsed = aiSurveyInsightsSchema.safeParse(payload);
      if (!parsed.success) {
        setError(DEFAULT_ERROR_MESSAGE);
        return;
      }

      setInsights(parsed.data);
      if (parsed.data.source === 'builtin' && parsed.data.notice) {
        showToast('AI 额度受限，已自动切换为统计摘要洞察');
      }
    } catch {
      setError(DEFAULT_ERROR_MESSAGE);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <section className="flex flex-col gap-5 rounded-2xl border border-black/[0.08] bg-white p-5 shadow-[0_1px_3px_rgba(20,20,19,0.04)] md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              aria-hidden="true"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#4f46e5]/10 text-[#4f46e5]"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
              </svg>
            </span>
            <h2 className="m-0 text-[18px] font-semibold tracking-tight text-[#141413]">AI 答卷洞察</h2>
            {insights ? (
              <span
                className={
                  insights.source === 'ai'
                    ? 'inline-flex items-center gap-1.5 rounded-full border border-[#4f46e5]/20 bg-[#eef2ff] px-2.5 py-0.5 text-[12px] font-medium text-[#4338ca]'
                    : 'inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-[#f4f3ef] px-2.5 py-0.5 text-[12px] font-medium text-[#57534e]'
                }
              >
                <span
                  aria-hidden="true"
                  className={
                    insights.source === 'ai'
                      ? 'h-1.5 w-1.5 rounded-full bg-[#4f46e5]'
                      : 'h-1.5 w-1.5 rounded-full bg-[#78716c]'
                  }
                />
                {insights.source === 'ai' ? 'AI 深度分析' : '统计摘要'}
              </span>
            ) : null}
          </div>
          <p className="m-0 text-sm leading-relaxed text-[#57534e]">
            {insights
              ? `基于 ${insights.analyzedResponseCount} 份已回收答卷自动汇总核心结论与改进建议。`
              : hasResponses
                ? '一键汇总选项分布、评分趋势与开放反馈主题，提炼可执行的改进建议。'
                : '暂时还没有收到答卷，收集答卷后即可生成 AI 洞察。'}
          </p>
        </div>

        <button
          className={
            insights
              ? 'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-black/10 bg-white px-4 text-sm font-medium text-[#141413] transition-colors hover:border-black/20 hover:bg-[#f7f6f3] disabled:cursor-not-allowed disabled:opacity-50'
              : 'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#141413] px-4 text-sm font-medium text-white transition-colors hover:bg-[#292927] disabled:cursor-not-allowed disabled:opacity-45'
          }
          disabled={!hasResponses || isLoading}
          onClick={handleGenerate}
          type="button"
        >
          {isLoading ? (
            <span
              aria-hidden="true"
              className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent"
            />
          ) : null}
          {isLoading ? '分析中...' : insights ? '重新生成' : '生成 AI 洞察'}
        </button>
      </div>

      {isLoading ? (
        <div
          className="flex flex-col gap-4 rounded-xl border border-black/[0.08] bg-[#faf9f7] p-4 md:p-5"
          role="status"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#57534e]">
            <span>正在分析 {responseCount} 份答卷，请稍候</span>
            <span className="tabular-nums text-[#4f46e5]">
              {Math.min(activeStage + 1, ANALYSIS_STAGES.length)} / {ANALYSIS_STAGES.length}
            </span>
          </div>

          <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
            {ANALYSIS_STAGES.map((label, index) => {
              const isCompleted = index < activeStage;
              const isCurrent = index === activeStage;

              return (
                <li
                  className={[
                    'flex items-center gap-2.5 text-sm transition-colors duration-300',
                    isCompleted ? 'text-[#141413]' : isCurrent ? 'font-medium text-[#141413]' : 'text-[#8c8a84]'
                  ].join(' ')}
                  key={label}
                >
                  {isCompleted ? (
                    <span
                      aria-hidden="true"
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-700"
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    </span>
                  ) : isCurrent ? (
                    <span
                      aria-hidden="true"
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center"
                    >
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#4f46e5] border-r-transparent" />
                    </span>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center"
                    >
                      <span className="h-2 w-2 rounded-full bg-black/15" />
                    </span>
                  )}
                  <span>{label}</span>
                </li>
              );
            })}
          </ol>

          <div aria-hidden="true" className="grid gap-2.5 border-t border-black/[0.06] pt-4 md:grid-cols-3">
            <div className="h-16 animate-pulse rounded-lg bg-[#efede8]" />
            <div className="h-16 animate-pulse rounded-lg bg-[#efede8]" />
            <div className="h-16 animate-pulse rounded-lg bg-[#efede8]" />
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="m-0 rounded-xl border border-[#fecdca] bg-[#fef3f2] px-4 py-3 text-sm text-[#b42318]" role="alert">
          {error}
        </p>
      ) : null}

      {toast ? (
        <div className="editor-toast" data-testid="insights-toast" role="status">
          {toast}
        </div>
      ) : null}

      {insights ? (
        <div className="flex flex-col gap-5">
          {insights.notice ? (
            <div
              className={
                insights.source === 'builtin'
                  ? 'flex items-start gap-2 rounded-xl border border-[#fed7aa] bg-[#fff7ed] px-4 py-3 text-sm leading-6 text-[#9a3412]'
                  : 'rounded-xl border border-[#4f46e5]/20 bg-[#4f46e5]/[0.04] px-4 py-3 text-sm leading-6 text-[#3730a3]'
              }
              role="status"
            >
              {insights.source === 'builtin' ? (
                <svg
                  aria-hidden="true"
                  className="mt-1 h-4 w-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" x2="12" y1="8" y2="12" />
                  <line x1="12" x2="12.01" y1="16" y2="16" />
                </svg>
              ) : null}
              <span>{insights.notice}</span>
            </div>
          ) : null}

          <div
            className={[
              'rounded-xl border border-black/[0.06] border-l-[3px] bg-[#faf9f7] px-5 py-4',
              insights.source === 'ai' ? 'border-l-[#4f46e5]' : 'border-l-[#141413]'
            ].join(' ')}
          >
            <h3 className="m-0 text-[16px] font-semibold leading-6 tracking-tight text-[#141413]">
              {insights.headline}
            </h3>
            <p className="mb-0 mt-2 text-sm leading-6 text-[#57534e]">{insights.summary}</p>
          </div>

          {insights.keyFindings.length > 0 ? (
            <div className="space-y-2.5">
              <h4 className="m-0 text-[13px] font-semibold tracking-wide text-[#57534e]">关键发现</h4>
              <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm leading-6 text-[#1f1f1d]">
                {insights.keyFindings.map((finding, index) => (
                  <li className="flex items-start gap-2.5" key={`${index}-${finding}`}>
                    <span
                      aria-hidden="true"
                      className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#4f46e5]"
                    />
                    <span>{finding}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {insights.openTextThemes.length > 0 ? (
            <div className="space-y-2.5">
              <h4 className="m-0 text-[13px] font-semibold tracking-wide text-[#57534e]">开放反馈主题</h4>
              <div className="grid gap-3 md:grid-cols-2">
                {insights.openTextThemes.map((item, index) => (
                  <div
                    className="rounded-xl border border-black/[0.07] bg-[#faf9f7] p-4 transition-colors hover:border-black/15"
                    key={`${index}-${item.theme}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-sm font-semibold text-[#141413]">{item.theme}</strong>
                      {typeof item.count === 'number' ? (
                        <span className="shrink-0 rounded-full border border-black/[0.08] bg-white px-2.5 py-0.5 text-[12px] font-medium tabular-nums text-[#57534e]">
                          {item.count} 条
                        </span>
                      ) : null}
                    </div>
                    <p className="mb-0 mt-1.5 text-sm leading-5 text-[#57534e]">{item.summary}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {insights.recommendations.length > 0 ? (
            <div className="space-y-2.5">
              <h4 className="m-0 text-[13px] font-semibold tracking-wide text-[#57534e]">行动建议</h4>
              <ol className="m-0 flex list-none flex-col gap-2.5 p-0 text-sm leading-6 text-[#1f1f1d]">
                {insights.recommendations.map((item, index) => (
                  <li className="flex items-start gap-3" key={`${index}-${item}`}>
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-black/10 bg-[#f7f6f3] text-[11px] font-semibold tabular-nums text-[#141413]">
                      {index + 1}
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
