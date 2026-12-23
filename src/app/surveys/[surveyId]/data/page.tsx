import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { SurveyAiInsightsPanel } from '@/components/surveys/SurveyAiInsightsPanel';
import { SurveyDataToolbar, SurveyRecentResponsesTable } from '@/components/surveys/SurveyDataActions';
import { DatabaseUnavailableNotice } from '@/components/system/DatabaseUnavailableNotice';
import { blockDefinitions } from '@/features/block-library/definitions';
import { getPageSurveyScope, resolveSurveyAccess } from '@/features/demo-mode/access';
import { isDatabaseUnavailableError } from '@/features/persistence/errors';
import { getPublishedSurvey, listSurveyResponses } from '@/features/persistence/repository';
import { buildSurveyResponseAnalytics, type QuestionAnalytics } from '@/features/responses/analytics';
import { redactTextAnswers } from '@/features/responses/redaction';

export async function generateMetadata({
  params
}: {
  params: Promise<{ surveyId: string }>;
}): Promise<Metadata> {
  const { surveyId } = await params;
  let publishedSurvey: Awaited<ReturnType<typeof getPublishedSurvey>>;

  try {
    publishedSurvey = await getPublishedSurvey(surveyId);
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return {
        title: '演示数据库暂时不可用',
        description: '当前无法读取问卷数据，请稍后刷新重试。',
        robots: { index: false, follow: false }
      };
    }

    throw error;
  }

  return {
    title: publishedSurvey ? `问卷数据：${publishedSurvey.document.title}` : '问卷数据',
    description: '查看 Wenjuan 已发布问卷的答卷统计、选项比例、NPS 净推荐值和 AI 洞察。',
    robots: { index: false, follow: false }
  };
}

function QuestionTypeBadge({ type }: { type: QuestionAnalytics['type'] }) {
  return <span className="ui-chip">{blockDefinitions[type].questionName}</span>;
}

function ChoiceBar({
  label,
  count,
  percentage
}: {
  label: string;
  count: number;
  percentage: number;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-[500] text-[#161615]">{label}</span>
        <span className="shrink-0 tabular-nums text-[#6e6d68]">
          {count} 票 · <span>{percentage}%</span>
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[#f0eee9]" aria-hidden="true">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#161615] to-[#4f46e5] transition-all duration-300"
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}

function QuestionCard({ question, hideTextAnswers }: { question: QuestionAnalytics; hideTextAnswers: boolean }) {
  function renderSummarySubtitle() {
    switch (question.type) {
      case 'input':
      case 'textarea':
        return `${question.answerCount} 条文本答复 · ${question.emptyCount} 人未填写`;
      case 'date':
        return `${question.answerCount} 条日期记录 · ${question.emptyCount} 人未填写`;
      case 'number':
        return `${question.answeredCount} 条有效数值 · ${question.emptyCount} 人未填写`;
      case 'rating':
      case 'nps':
        return `${question.answeredCount} 人评分 · ${question.emptyCount} 人未评分`;
      default:
        return `${question.answeredCount} 人作答 · ${question.emptyCount} 人未选择`;
    }
  }

  function renderBody() {
    if (question.type === 'input' || question.type === 'textarea') {
      if (hideTextAnswers) {
        return (
          <p className="m-0 rounded-xl bg-[#faf9f6] px-3.5 py-2.5 text-sm text-[#6e6d68]">
            示例问卷对所有访客公开，文本答复只统计数量，不展示内容。
          </p>
        );
      }

      if (!question.answers.length) {
        return <p className="m-0 rounded-xl bg-[#faf9f6] px-3.5 py-2.5 text-sm text-[#6e6d68]">暂时没有文本答复。</p>;
      }

      return (
        <div className="grid gap-2 md:grid-cols-2">
          {question.answers.slice(0, 8).map((answer, index) => (
            <div className="rounded-xl border border-black/[0.07] bg-[#faf9f6] px-3.5 py-2.5 text-sm text-[#161615] whitespace-pre-wrap" key={`${index}-${answer}`}>
              {answer}
            </div>
          ))}
        </div>
      );
    }

    if (question.type === 'date') {
      if (!question.answers.length) {
        return <p className="m-0 rounded-xl bg-[#faf9f6] px-3.5 py-2.5 text-sm text-[#6e6d68]">暂时没有日期答复。</p>;
      }

      return (
        <div className="flex flex-wrap gap-2">
          {question.answers.slice(0, 12).map((answer, index) => (
            <span className="rounded-lg border border-black/[0.07] bg-[#faf9f6] px-3 py-1.5 text-xs font-medium tabular-nums text-[#161615]" key={`${index}-${answer}`}>
              {answer}
            </span>
          ))}
        </div>
      );
    }

    if (question.type === 'number') {
      return (
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { label: '平均值', value: question.average !== null ? Number(question.average.toFixed(2)) : '-' },
            { label: '最小值', value: question.min !== null ? question.min : '-' },
            { label: '最大值', value: question.max !== null ? question.max : '-' }
          ].map((stat) => (
            <div className="rounded-xl border border-black/[0.07] bg-[#faf9f6] px-4 py-3" key={stat.label}>
              <div className="text-xs text-[#6e6d68]">{stat.label}</div>
              <strong className="mt-1 block text-2xl font-semibold tabular-nums text-[#161615]">{stat.value}</strong>
            </div>
          ))}
        </div>
      );
    }

    if (question.type === 'rating') {
      return (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline gap-3 rounded-xl border border-black/[0.07] bg-[#faf9f6] px-4 py-3">
            <strong className="text-[28px] leading-none tabular-nums text-[#161615]">
              {question.average !== null ? question.average.toFixed(1) : '-'}
            </strong>
            <span className="text-sm text-[#6e6d68]">
              {question.average !== null ? `/ ${question.maxRating} 分（平均分）` : '暂无有效评分'}
            </span>
          </div>
          <div className="flex flex-col gap-3">
            {question.distribution.map((item) => (
              <ChoiceBar
                count={item.count}
                key={item.score}
                label={`${item.score} 分`}
                percentage={item.percentage}
              />
            ))}
          </div>
        </div>
      );
    }

    if (question.type === 'nps') {
      const scoreText =
        question.npsScore !== null
          ? `${question.npsScore > 0 ? '+' : ''}${question.npsScore}`
          : '-';

      return (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 md:grid-cols-[180px_minmax(0,1fr)]">
            <div className="rounded-xl border border-black/[0.07] bg-[#faf9f6] p-4">
              <div className="text-xs font-medium text-[#6e6d68]">NPS 净推荐值</div>
              <strong className="mt-1.5 block text-[32px] font-bold leading-none tabular-nums text-[#161615]">
                {scoreText}
              </strong>
              <div className="mt-2 text-xs tabular-nums text-[#8c8b85]">
                平均分 {question.average !== null ? question.average.toFixed(1) : '-'} / 10
              </div>
            </div>
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-black/[0.07] bg-[#faf9f6] p-4">
              <div className="flex h-3 overflow-hidden rounded-full bg-[#e8e6e0]" aria-label="NPS 分层占比">
                <div className="h-full bg-[#ef4444]" style={{ width: `${question.detractors.percentage}%` }} />
                <div className="h-full bg-[#f59e0b]" style={{ width: `${question.passives.percentage}%` }} />
                <div className="h-full bg-[#10b981]" style={{ width: `${question.promoters.percentage}%` }} />
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="inline-block h-2 w-2 rounded-full bg-[#ef4444] mr-1.5" />
                  <span className="text-[#6e6d68]">贬损 (0-6)</span>
                  <div className="mt-0.5 font-semibold tabular-nums text-[#161615]">
                    {question.detractors.count} 人 · {question.detractors.percentage}%
                  </div>
                </div>
                <div>
                  <span className="inline-block h-2 w-2 rounded-full bg-[#f59e0b] mr-1.5" />
                  <span className="text-[#6e6d68]">中立 (7-8)</span>
                  <div className="mt-0.5 font-semibold tabular-nums text-[#161615]">
                    {question.passives.count} 人 · {question.passives.percentage}%
                  </div>
                </div>
                <div>
                  <span className="inline-block h-2 w-2 rounded-full bg-[#10b981] mr-1.5" />
                  <span className="text-[#6e6d68]">推荐 (9-10)</span>
                  <div className="mt-0.5 font-semibold tabular-nums text-[#161615]">
                    {question.promoters.count} 人 · {question.promoters.percentage}%
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-11 gap-1.5 pt-1">
            {question.distribution.map((item) => (
              <div className="flex flex-col items-center gap-1" key={item.score}>
                <div className="flex h-14 w-full items-end rounded-md bg-[#f3f2ee] p-0.5">
                  <div
                    className="w-full rounded-sm bg-[#161615]/80 transition-all"
                    style={{ height: `${Math.max(item.count > 0 ? 12 : 0, item.percentage)}%` }}
                  />
                </div>
                <span className="text-[11px] font-medium tabular-nums text-[#6e6d68]">{item.score}</span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (!('options' in question)) {
      return null;
    }

    return (
      <div className="flex flex-col gap-3.5">
        {question.options.map((option) => (
          <ChoiceBar
            count={option.count}
            key={option.label}
            label={option.label}
            percentage={option.percentage}
          />
        ))}
        {question.unknownOptions.map((option) => (
          <ChoiceBar
            count={option.count}
            key={`unknown-${option.label}`}
            label={`其他：${option.label}`}
            percentage={option.percentage}
          />
        ))}
      </div>
    );
  }

  return (
    <section className="ui-panel flex flex-col gap-4 p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="m-0 text-[17px] font-[650] tracking-tight text-[#161615]">{question.label}</h2>
          <p className="m-0 text-sm text-[#6e6d68]">{renderSummarySubtitle()}</p>
        </div>
        <QuestionTypeBadge type={question.type} />
      </div>
      {renderBody()}
    </section>
  );
}

export default async function SurveyDataPage({
  params
}: {
  params: Promise<{ surveyId: string }>;
}) {
  const { surveyId } = await params;
  let publishedSurvey: Awaited<ReturnType<typeof getPublishedSurvey>>;
  let isPublicSample = false;

  try {
    const access = await resolveSurveyAccess(surveyId, await getPageSurveyScope());
    isPublicSample = access === 'read';

    if (access === 'denied') {
      return (
        <DatabaseUnavailableNotice
          helper=""
          message="这份问卷属于其他访客，答卷数据只对创建它的浏览器开放。"
          retryHref="/surveys"
          showShowcaseAction={false}
          title="无法查看这份问卷的数据"
        />
      );
    }

    publishedSurvey = await getPublishedSurvey(surveyId);
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return (
        <DatabaseUnavailableNotice
          helper=""
          message="统计数据服务暂时不可用。如果这是你的私有部署版本，请检查 DATABASE_URL 连接配置是否正确。"
          retryHref={`/surveys/${surveyId}/data`}
          showShowcaseAction={false}
          title="无法加载分析数据"
        />
      );
    }

    throw error;
  }

  if (!publishedSurvey) {
    return (
      <div className="min-h-screen w-full bg-[#f5f4f0] text-[#161615]">
        <SiteHeader active="surveys" />
        <main className="mx-auto flex min-h-[75vh] w-full max-w-[760px] flex-col items-center justify-center px-4 py-12">
          <section className="ui-panel w-full p-8 text-center">
            <span className="ui-kicker mb-4">问卷数据</span>
            <h1 className="m-0 text-[24px] font-[700] text-[#161615]">问卷暂未发布，暂无数据</h1>
            <p className="mb-0 mt-3 text-sm leading-6 text-[#6e6d68]">
              发布并收集答卷后，这里会展示每道题的提交数据和比例。
            </p>
            <Link className="ui-btn ui-btn-primary mt-5" href="/">
              返回工作台
            </Link>
          </section>
        </main>
      </div>
    );
  }

  let responses: Awaited<ReturnType<typeof listSurveyResponses>>;

  try {
    responses = await listSurveyResponses(surveyId);
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return (
        <DatabaseUnavailableNotice
          helper=""
          message="统计数据服务暂时不可用。如果这是你的私有部署版本，请检查 DATABASE_URL 连接配置是否正确。"
          retryHref={`/surveys/${surveyId}/data`}
          showShowcaseAction={false}
          title="无法加载分析数据"
        />
      );
    }

    throw error;
  }

  const analytics = buildSurveyResponseAnalytics(publishedSurvey.document, responses);
  const recentResponses = (
    isPublicSample ? redactTextAnswers(publishedSurvey.document, responses) : responses
  ).slice(0, 10);

  return (
    <div className="min-h-screen w-full bg-[#f5f4f0] text-[#161615]">
      <SiteHeader active="surveys" />
      <main className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-4 py-8 md:px-8 md:py-10">
        <header className="ui-surface p-6 md:p-8">
          <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
            <div className="space-y-3">
              <nav aria-label="当前位置" className="flex items-center gap-2 text-xs font-medium text-[#6e6d68]">
                <Link className="text-[#4f46e5] hover:underline" href="/">
                  首页
                </Link>
                <span aria-hidden="true" className="text-black/20">/</span>
                <Link className="text-[#4f46e5] hover:underline" href="/surveys">
                  问卷中心
                </Link>
                <span aria-hidden="true" className="text-black/20">/</span>
                <span>问卷数据</span>
              </nav>
              <div className="space-y-1.5">
                <h1 className="m-0 text-[28px] font-[700] tracking-tight text-[#161615]">
                  {publishedSurvey.document.title}
                </h1>
                <p className="m-0 text-sm leading-6 text-[#6e6d68]">
                  根据已发布版本 v{publishedSurvey.version} 统计，展示每道可答题目的提交数据、比例与分层洞察。
                </p>
              </div>
            </div>
            <div className="flex flex-col items-end gap-3">
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Link className="ui-btn ui-btn-secondary" href="/surveys">
                  返回问卷中心
                </Link>
                <SurveyDataToolbar
                  document={publishedSurvey.document}
                  hideTextAnswers={isPublicSample}
                  responses={responses}
                  surveyId={surveyId}
                />
              </div>
              <div className="flex flex-col gap-1.5 rounded-xl border border-black/[0.08] bg-[#faf9f6] px-5 py-3 text-right">
                <strong className="text-[28px] leading-none tabular-nums text-[#161615]">{analytics.responseCount}</strong>
                <span className="text-xs text-[#6e6d68]">共 {analytics.responseCount} 份答卷</span>
              </div>
            </div>
          </div>
        </header>

        <SurveyAiInsightsPanel responseCount={analytics.responseCount} surveyId={surveyId} />

        {analytics.questions.length ? (
          <div className="grid gap-4">
            {analytics.questions.map((question) => (
              <QuestionCard hideTextAnswers={isPublicSample} key={question.blockId} question={question} />
            ))}
          </div>
        ) : (
          <section className="ui-panel p-6 text-center">
            <strong className="text-[#161615]">当前问卷还没有可统计题目</strong>
            <p className="mb-0 mt-2 text-sm text-[#6e6d68]">标题和说明文字不会生成数据卡片。</p>
          </section>
        )}

        <section className="ui-panel p-5 md:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="m-0 text-[17px] font-[650] text-[#161615]">最近提交数据</h2>
            <span className="text-xs text-[#6e6d68]">最多显示最近 10 条</span>
          </div>
          <SurveyRecentResponsesTable
            document={publishedSurvey.document}
            isPublicSample={isPublicSample}
            responses={recentResponses}
          />
        </section>
      </main>
    </div>
  );
}
