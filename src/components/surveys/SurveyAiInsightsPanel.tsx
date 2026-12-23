'use client';

import { useState } from 'react';
import { aiSurveyInsightsSchema, type AiSurveyInsights } from '@/features/ai-assistant/response-insights';

const DEFAULT_ERROR_MESSAGE = 'AI 暂时没能生成答卷洞察，请稍后重试。';

export function SurveyAiInsightsPanel({
  surveyId,
  responseCount
}: {
  surveyId: string;
  responseCount: number;
}) {
  const [insights, setInsights] = useState<AiSurveyInsights | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasResponses = responseCount > 0;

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
    } catch {
      setError(DEFAULT_ERROR_MESSAGE);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <section className="ui-panel flex flex-col gap-4 p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="m-0 text-[18px] font-[600] text-[#101828]">AI 答卷洞察</h2>
            {insights ? (
              <span className="ui-chip bg-[#eff6ff] text-[#1d4ed8]">
                {insights.source === 'ai'
                  ? `AI 生成${insights.modelAlias ? ` · ${insights.modelAlias}` : ''}`
                  : '内置统计洞察'}
              </span>
            ) : null}
          </div>
          <p className="m-0 text-sm text-[#667085]">
            {insights
              ? `基于 ${insights.analyzedResponseCount} 份已回收答卷自动汇总核心结论与改进建议。`
              : hasResponses
                ? '一键汇总选项分布、评分趋势与开放反馈主题，提炼可执行的改进建议。'
                : '暂时还没有收到答卷，收集答卷后即可生成 AI 洞察。'}
          </p>
        </div>

        <button
          className={insights ? 'ui-btn ui-btn-secondary shrink-0' : 'ui-btn ui-btn-primary shrink-0'}
          disabled={!hasResponses || isLoading}
          onClick={handleGenerate}
          type="button"
        >
          {isLoading ? '分析中...' : insights ? '重新生成' : '生成 AI 洞察'}
        </button>
      </div>

      {isLoading ? (
        <div className="rounded-xl border border-[#d7dee8] bg-[#f8fafc] px-4 py-3 text-sm text-[#475569]" role="status">
          正在分析 {responseCount} 份答卷并整理关键发现，请稍候...
        </div>
      ) : null}

      {error ? (
        <p className="m-0 rounded-xl border border-[#fecdca] bg-[#fef3f2] px-4 py-3 text-sm text-[#b42318]" role="alert">
          {error}
        </p>
      ) : null}

      {insights ? (
        <div className="flex flex-col gap-4">
          {insights.notice ? (
            <div className="rounded-xl border border-[#bfdbfe] bg-[#eff6ff] px-4 py-3 text-sm leading-6 text-[#1d4ed8]">
              {insights.notice}
            </div>
          ) : null}

          <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
            <h3 className="m-0 text-[16px] font-[600] leading-6 text-[#101828]">{insights.headline}</h3>
            <p className="mb-0 mt-2 text-sm leading-6 text-[#475569]">{insights.summary}</p>
          </div>

          {insights.keyFindings.length > 0 ? (
            <div className="space-y-2">
              <h4 className="m-0 text-sm font-[600] text-[#101828]">关键发现</h4>
              <ul className="m-0 list-disc space-y-1.5 pl-5 text-sm leading-6 text-[#344054]">
                {insights.keyFindings.map((finding, index) => (
                  <li key={`${index}-${finding}`}>{finding}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {insights.openTextThemes.length > 0 ? (
            <div className="space-y-2">
              <h4 className="m-0 text-sm font-[600] text-[#101828]">开放反馈主题</h4>
              <div className="grid gap-3 md:grid-cols-2">
                {insights.openTextThemes.map((item, index) => (
                  <div
                    className="rounded-xl border border-[#d7dee8] bg-[#f8fafc] p-3.5"
                    key={`${index}-${item.theme}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-sm font-[600] text-[#101828]">{item.theme}</strong>
                      {typeof item.count === 'number' ? (
                        <span className="ui-chip shrink-0">{item.count} 条</span>
                      ) : null}
                    </div>
                    <p className="mb-0 mt-1.5 text-sm leading-5 text-[#475569]">{item.summary}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {insights.recommendations.length > 0 ? (
            <div className="space-y-2">
              <h4 className="m-0 text-sm font-[600] text-[#101828]">行动建议</h4>
              <ol className="m-0 list-decimal space-y-1.5 pl-5 text-sm leading-6 text-[#344054]">
                {insights.recommendations.map((item, index) => (
                  <li key={`${index}-${item}`}>{item}</li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
