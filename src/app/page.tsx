import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { HomeSurveyActions } from '@/components/home/HomeSurveyActions';
import { SurveyStatusChips } from '@/components/surveys/SurveyStatusChips';
import { HomeQuickGenerateForm } from '@/components/home/HomeQuickGenerateForm';
import { HomeTemplateLinks } from '@/components/home/HomeTemplateLinks';
import { DatabaseUnavailableNotice } from '@/components/system/DatabaseUnavailableNotice';
import { isDatabaseUnavailableError } from '@/features/persistence/errors';
import { getPageSurveyScope, getScopeResponseLimit, listSurveysInScope } from '@/features/demo-mode/access';
import type { SurveyListItem } from '@/features/persistence/repository';
import { surveyTemplateCatalog } from '@/features/survey-schema/templates';

export const metadata: Metadata = {
  title: 'AI-first 问卷编辑器',
  description: '向 AI 描述调研需求，快速生成专业问卷，并完成在线编辑、发布收集与答卷分析。',
  alternates: { canonical: '/' }
};

function formatUpdatedAt(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

function filterSurveys(surveys: SurveyListItem[], status: string) {
  switch (status) {
    case 'published':
      return surveys.filter((survey) => Boolean(survey.publishedVersion));
    case 'draft':
      return surveys.filter((survey) => !survey.publishedVersion);
    case 'responded':
      return surveys.filter((survey) => survey.responseCount > 0);
    default:
      return surveys;
  }
}

function getStatusMeta(status: string) {
  switch (status) {
    case 'published':
      return { label: '已发布问卷', empty: '当前还没有已发布问卷。' };
    case 'draft':
      return { label: '草稿问卷', empty: '当前还没有草稿问卷。' };
    case 'responded':
      return { label: '已有答卷问卷', empty: '当前还没有收到答卷的问卷。' };
    default:
      return { label: '最近问卷', empty: '告诉 AI 你想创建什么问卷，立即开始体验。' };
  }
}

function getSurveyCenterHref(status: string) {
  return status === 'all' ? '/surveys' : `/surveys?status=${status}`;
}

function HomeSurveysSkeleton() {
  return (
    <div aria-busy="true" aria-label="正在加载问卷数据" className="flex flex-col gap-10" role="status">
      <section className="grid gap-3 md:grid-cols-3 md:gap-4">
        {[0, 1, 2].map((item) => (
          <div
            className="flex h-[68px] animate-pulse items-center justify-between rounded-xl border border-black/[0.07] bg-white px-5 py-4"
            key={item}
          >
            <div className="h-4 w-16 rounded bg-[#eceae4]" />
            <div className="h-7 w-10 rounded-md bg-[#e6e4de]" />
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-4" id="recent-surveys">
        <div className="flex items-center justify-between border-b border-black/[0.07] pb-3">
          <h2 className="m-0 text-[17px] font-semibold tracking-tight text-[#141413]">最近问卷</h2>
        </div>
        <div className="flex flex-col gap-3">
          {[0, 1, 2].map((item) => (
            <div
              className="flex h-[88px] animate-pulse items-center justify-between rounded-xl border border-black/[0.08] bg-white p-5"
              key={item}
            >
              <div className="flex flex-col gap-2.5">
                <div className="h-4 w-48 rounded bg-[#e6e4de]" />
                <div className="h-3 w-36 rounded bg-[#f0eee9]" />
              </div>
              <div className="h-8 w-24 rounded-lg bg-[#eceae4]" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

async function HomeSurveysSection({
  searchParams
}: {
  searchParams?: Promise<{ view?: string; status?: string }>;
}) {
  const resolvedSearchParams = (await searchParams) ?? {};
  let surveys: SurveyListItem[];
  let responseLimit: number | null;

  try {
    const scope = await getPageSurveyScope();
    responseLimit = getScopeResponseLimit(scope);
    surveys = await listSurveysInScope(scope);
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return <DatabaseUnavailableNotice inline retryHref="/" showHomeAction={false} />;
    }

    throw error;
  }

  const totalSurveys = surveys.length;
  const publishedSurveys = surveys.filter((survey) => Boolean(survey.publishedVersion)).length;
  const totalResponses = surveys.reduce((sum, survey) => sum + survey.responseCount, 0);
  const status = resolvedSearchParams.status ?? 'all';
  const filteredSurveys = filterSurveys(surveys, status);
  const visibleSurveys = filteredSurveys.slice(0, 5);
  const statusMeta = getStatusMeta(status);

  return (
    <>
      {/* 数据看板 */}
      <section className="grid gap-3 md:grid-cols-3 md:gap-4">
        {[
          { label: '全部问卷', value: totalSurveys, href: '/surveys' },
          { label: '已发布', value: publishedSurveys, href: '/surveys?status=published' },
          { label: '累计答卷', value: totalResponses, href: '/surveys?status=responded' }
        ].map((item) => (
          <Link
            className="group flex items-center justify-between rounded-xl border border-black/[0.07] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(20,20,19,0.03)] transition-all hover:border-black/15 hover:shadow-[0_4px_14px_rgba(20,20,19,0.06)]"
            href={item.href}
            key={item.label}
          >
            <span className="text-[14px] font-medium text-[#57534e] transition-colors group-hover:text-[#141413]">
              {item.label}
            </span>
            <strong className="text-[28px] font-semibold leading-none tracking-tight tabular-nums text-[#141413]">
              {item.value}
            </strong>
          </Link>
        ))}
      </section>

      {/* 问卷列表 */}
      <section className="flex flex-col gap-4" id="recent-surveys">
        <div className="flex items-center justify-between border-b border-black/[0.07] pb-3">
          <div className="flex items-center gap-2.5">
            <h2 className="m-0 text-[17px] font-semibold tracking-tight text-[#141413]">
              最近问卷
            </h2>
            {status !== 'all' ? (
              <span className="inline-flex items-center rounded-full border border-[#4f46e5]/20 bg-[#eef2ff] px-2.5 py-0.5 text-[11px] font-medium text-[#4338ca]">
                筛选中
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-3">
            {filteredSurveys.length > 5 ? (
              <Link
                className="text-sm font-medium text-[#4f46e5] transition-colors hover:text-[#3730a3] hover:underline"
                href={getSurveyCenterHref(status)}
              >
                查看全部
              </Link>
            ) : null}
          </div>
        </div>

        {visibleSurveys.length > 0 ? (
          <div className="flex flex-col gap-3">
            {visibleSurveys.map((survey) => {
              const isFull =
                Boolean(survey.publishedVersion) &&
                responseLimit !== null &&
                survey.responseCount >= responseLimit;
              const isCollecting = Boolean(survey.publishedVersion) && !survey.closedAt && !isFull;

              return (
                <article
                  className="flex flex-col gap-4 rounded-xl border border-black/[0.08] bg-white p-5 shadow-[0_1px_2px_rgba(20,20,19,0.03)] transition-all hover:border-black/15 hover:shadow-[0_4px_16px_rgba(20,20,19,0.05)] md:flex-row md:items-center md:justify-between"
                  key={survey.surveyId}
                >
                  <div className="flex min-w-0 flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      {isCollecting ? (
                        <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                      ) : null}
                      <strong className="text-[16px] font-semibold tracking-tight text-[#141413]">
                        {survey.title}
                      </strong>
                      <SurveyStatusChips responseLimit={responseLimit} survey={survey} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[#78716c]">
                      <span>更新于 {formatUpdatedAt(survey.updatedAt)}</span>
                      {survey.publishedVersion ? (
                        <span className="tabular-nums">当前版本 v{survey.currentVersion}</span>
                      ) : null}
                      <span className="tabular-nums">答卷: {survey.responseCount} 份</span>
                    </div>
                  </div>

                  <div className="shrink-0">
                    <HomeSurveyActions
                      closed={Boolean(survey.closedAt)}
                      full={isFull}
                      isSample={Boolean(survey.isSample)}
                      published={Boolean(survey.publishedVersion)}
                      responseCount={survey.responseCount}
                      surveyId={survey.surveyId}
                      title={survey.title}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-black/15 bg-white/60 py-16 text-center">
            <strong className="text-[16px] font-medium text-[#141413]">还没有可展示的问卷</strong>
            <p className="mt-2 mb-0 text-[14px] text-[#57534e]">{statusMeta.empty}</p>
            {status === 'all' ? (
              <Link
                className="mt-5 inline-flex h-9 items-center justify-center rounded-lg border border-black/10 bg-white px-4 text-sm font-medium text-[#141413] transition-colors hover:border-black/20 hover:bg-[#f7f6f3]"
                href="/new"
              >
                立即创建
              </Link>
            ) : null}
          </div>
        )}
      </section>
    </>
  );
}

export default function HomePage({
  searchParams
}: {
  searchParams?: Promise<{ view?: string; status?: string }>;
}) {
  return (
    <div className="min-h-screen w-full bg-[#f5f4f0] text-[#161615]">
      <SiteHeader active="home" />

      <main className="mx-auto flex w-full max-w-[1120px] flex-col gap-10 px-4 py-8 md:px-8 md:py-12">
        {/* 顶部 AI 交互区：不依赖数据库，首包立即可交互 */}
        <section className="flex flex-col items-center justify-center gap-6 pt-4 pb-2 md:pt-8 md:pb-4">
          <div className="max-w-2xl text-center">
            <span className="mb-4 inline-flex items-center gap-2 rounded-full border border-black/[0.08] bg-white px-3 py-1 text-[12px] font-medium text-[#57534e] shadow-[0_1px_2px_rgba(20,20,19,0.04)]">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#4f46e5]" />
              AI 问卷工作室
            </span>
            <h1 className="m-0 text-[32px] font-bold leading-[1.2] tracking-[-0.025em] text-[#141413] md:text-[42px]">
              智能生成 · 在线编辑 · 一键发布
            </h1>
            <p className="mt-3.5 mb-0 text-[15px] leading-relaxed text-[#57534e] md:text-[16px]">
              向 AI 描述你的调研需求，快速创建专业问卷
            </p>
          </div>

          <div className="mt-1 w-full max-w-3xl">
            <HomeQuickGenerateForm />

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-[13px] text-[#57534e]">
              <span className="mr-0.5 text-[#78716c]">或者尝试：</span>
              <HomeTemplateLinks templates={surveyTemplateCatalog.map(({ key, title }) => ({ key, title }))} />
              <Link
                className="home-template-pill border! border-black/[0.07]! bg-white/80! text-[#57534e]! hover:border-black/15! hover:bg-white! hover:text-[#141413]!"
                href="/new"
              >
                空白开始
              </Link>
            </div>
          </div>
        </section>

        {/* 数据看板与最近问卷：局部流式渲染 */}
        <Suspense fallback={<HomeSurveysSkeleton />}>
          <HomeSurveysSection searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
