import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { HomeSurveyActions } from '@/components/home/HomeSurveyActions';
import { SurveyStatusChips } from '@/components/surveys/SurveyStatusChips';
import { DatabaseUnavailableNotice } from '@/components/system/DatabaseUnavailableNotice';
import { isDatabaseUnavailableError } from '@/features/persistence/errors';
import { getPageSurveyScope, getScopeResponseLimit, listSurveysInScope } from '@/features/demo-mode/access';
import type { SurveyListItem } from '@/features/persistence/repository';

export const metadata: Metadata = {
  title: '问卷中心',
  description: '集中管理 Wenjuan 的草稿、已发布问卷和答卷数据，快速继续编辑、查看填写页或分析结果。',
  alternates: { canonical: '/surveys' }
};

const SURVEYS_PAGE_SIZE = 10;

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

function getStatusLabel(status: string) {
  switch (status) {
    case 'published':
      return '已发布';
    case 'draft':
      return '草稿';
    case 'responded':
      return '有答卷';
    default:
      return '全部问卷';
  }
}

function getEmptyText(status: string) {
  switch (status) {
    case 'published':
      return '当前还没有已发布问卷。';
    case 'draft':
      return '当前还没有草稿问卷。';
    case 'responded':
      return '当前还没有收到答卷的问卷。';
    default:
      return '还没有问卷，先让 AI 帮你生成一份。';
  }
}

function normalizeStatus(status: string) {
  return ['published', 'draft', 'responded'].includes(status) ? status : 'all';
}

function getPageHref(status: string, page: number) {
  const params = new URLSearchParams();

  if (status !== 'all') {
    params.set('status', status);
  }

  if (page > 1) {
    params.set('page', String(page));
  }

  const queryString = params.toString();
  return queryString ? `/surveys?${queryString}` : '/surveys';
}

function SurveysContentSkeleton() {
  return (
    <div aria-busy="true" aria-label="正在加载问卷中心数据" className="flex flex-col gap-6" role="status">
      <section className="grid gap-3 md:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div
            className="flex min-h-[104px] animate-pulse flex-col justify-between rounded-xl border border-black/[0.07] bg-white/80 p-4"
            key={item}
          >
            <div className="h-4 w-16 rounded bg-[#eceae4]" />
            <div className="flex items-end justify-between">
              <div className="h-7 w-10 rounded-md bg-[#e6e4de]" />
              <div className="h-3 w-16 rounded bg-[#f0eee9]" />
            </div>
          </div>
        ))}
      </section>
      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between border-b border-black/[0.07] pb-3">
          <div className="h-5 w-24 animate-pulse rounded bg-[#e6e4de]" />
          <div className="h-4 w-28 animate-pulse rounded bg-[#f0eee9]" />
        </div>
        <div className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((item) => (
            <div
              className="flex h-[88px] animate-pulse items-center justify-between rounded-xl border border-black/[0.08] bg-white p-5"
              key={item}
            >
              <div className="flex flex-col gap-2.5">
                <div className="h-4 w-52 rounded bg-[#e6e4de]" />
                <div className="h-3 w-40 rounded bg-[#f0eee9]" />
              </div>
              <div className="h-8 w-24 rounded-lg bg-[#eceae4]" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

async function SurveysContentSection({
  searchParams
}: {
  searchParams?: Promise<{ status?: string; page?: string }>;
}) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const status = normalizeStatus(resolvedSearchParams.status ?? 'all');
  let surveys: SurveyListItem[];
  let responseLimit: number | null;

  try {
    const scope = await getPageSurveyScope();
    responseLimit = getScopeResponseLimit(scope);
    surveys = await listSurveysInScope(scope);
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return <DatabaseUnavailableNotice inline retryHref="/surveys" />;
    }

    throw error;
  }

  const filteredSurveys = filterSurveys(surveys, status);
  const totalSurveys = surveys.length;
  const publishedSurveys = surveys.filter((survey) => Boolean(survey.publishedVersion)).length;
  const respondedSurveys = surveys.filter((survey) => survey.responseCount > 0).length;
  const totalResponses = surveys.reduce((sum, survey) => sum + survey.responseCount, 0);
  const totalPages = Math.max(1, Math.ceil(filteredSurveys.length / SURVEYS_PAGE_SIZE));
  const requestedPage = Number.parseInt(resolvedSearchParams.page ?? '1', 10);
  const currentPage = Number.isFinite(requestedPage)
    ? Math.min(Math.max(requestedPage, 1), totalPages)
    : 1;
  const pageStart = (currentPage - 1) * SURVEYS_PAGE_SIZE;
  const pagedSurveys = filteredSurveys.slice(pageStart, pageStart + SURVEYS_PAGE_SIZE);
  const stats = [
    { label: '全部问卷', status: 'all', href: '/surveys', count: totalSurveys, hint: `累计 ${totalResponses} 份答卷` },
    { label: '已发布', status: 'published', href: '/surveys?status=published', count: publishedSurveys, hint: '正在对外收集' },
    { label: '草稿', status: 'draft', href: '/surveys?status=draft', count: totalSurveys - publishedSurveys, hint: '还未发布' },
    { label: '有答卷', status: 'responded', href: '/surveys?status=responded', count: respondedSurveys, hint: `累计 ${totalResponses} 份答卷` }
  ];

  return (
    <>
      <section aria-label="问卷筛选与统计" className="grid gap-3 md:grid-cols-4">
        {stats.map((item) => {
          const active = item.status === status;

          return (
            <Link
              aria-current={active ? 'page' : undefined}
              className={[
                'flex min-h-[104px] flex-col justify-between rounded-xl border p-4 transition-all',
                active
                  ? 'border-[#141413] bg-white shadow-[0_4px_14px_rgba(20,20,19,0.06)]'
                  : 'border-black/[0.07] bg-white/80 hover:border-black/15 hover:bg-white hover:shadow-[0_2px_10px_rgba(20,20,19,0.04)]'
              ].join(' ')}
              href={item.href}
              key={item.status}
            >
              <span className="flex items-center justify-between gap-2 text-sm font-medium text-[#57534e]">
                <span className={active ? 'text-[#141413]' : ''}>{item.label}</span>
                {active ? <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#4f46e5]" /> : null}
              </span>
              <span className="flex items-end justify-between gap-3">
                <strong className="text-[30px] font-semibold leading-none tracking-tight tabular-nums text-[#141413]">
                  {item.count}
                </strong>
                <span className="text-xs text-[#78716c]">{item.hint}</span>
              </span>
            </Link>
          );
        })}
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 border-b border-black/[0.07] pb-3">
          <h2 className="m-0 text-[17px] font-semibold tracking-tight text-[#141413]">
            {getStatusLabel(status)}
          </h2>
          <span className="text-sm tabular-nums text-[#78716c]">
            共 {filteredSurveys.length} 份 · <span>第 {currentPage} / {totalPages} 页</span>
          </span>
        </div>

        {pagedSurveys.length ? (
          <div className="flex flex-col gap-3">
            {pagedSurveys.map((survey) => {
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
            <strong className="text-[16px] font-medium text-[#141413]">没有匹配的问卷</strong>
            <p className="mb-0 mt-2 text-[14px] text-[#57534e]">{getEmptyText(status)}</p>
            <Link
              className="mt-5 inline-flex h-9 items-center justify-center rounded-lg bg-[#141413] px-4 text-sm font-medium text-white transition-colors hover:bg-[#292927]"
              href="/new"
            >
              生成新问卷
            </Link>
          </div>
        )}

        {filteredSurveys.length > SURVEYS_PAGE_SIZE ? (
          <nav
            aria-label="问卷分页"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/[0.08] bg-white px-5 py-3.5"
          >
            <span className="text-sm tabular-nums text-[#78716c]">
              每页 {SURVEYS_PAGE_SIZE} 份 · 第 {currentPage} / {totalPages} 页
            </span>
            <div className="flex items-center gap-2">
              {currentPage > 1 ? (
                <Link
                  className="inline-flex h-9 items-center justify-center rounded-lg border border-black/10 bg-white px-4 text-sm font-medium text-[#141413] transition-colors hover:border-black/20 hover:bg-[#f7f6f3]"
                  href={getPageHref(status, currentPage - 1)}
                >
                  上一页
                </Link>
              ) : (
                <span className="inline-flex h-9 items-center justify-center rounded-lg border border-black/[0.07] bg-[#faf9f7] px-4 text-sm font-medium text-[#a8a29e]">
                  上一页
                </span>
              )}
              {currentPage < totalPages ? (
                <Link
                  className="inline-flex h-9 items-center justify-center rounded-lg border border-black/10 bg-white px-4 text-sm font-medium text-[#141413] transition-colors hover:border-black/20 hover:bg-[#f7f6f3]"
                  href={getPageHref(status, currentPage + 1)}
                >
                  下一页
                </Link>
              ) : (
                <span className="inline-flex h-9 items-center justify-center rounded-lg border border-black/[0.07] bg-[#faf9f7] px-4 text-sm font-medium text-[#a8a29e]">
                  下一页
                </span>
              )}
            </div>
          </nav>
        ) : null}
      </section>
    </>
  );
}

export default function SurveysPage({
  searchParams
}: {
  searchParams?: Promise<{ status?: string; page?: string }>;
}) {
  return (
    <div className="min-h-screen w-full bg-[#f5f4f0] text-[#161615]">
      <SiteHeader active="surveys" />
      <main className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-4 py-8 md:px-8 md:py-10">
        <header className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-[0_1px_3px_rgba(20,20,19,0.04)] md:p-8">
          <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
            <div className="space-y-3">
              <nav aria-label="当前位置" className="flex items-center gap-2 text-xs font-medium text-[#78716c]">
                <Link className="text-[#4f46e5] transition-colors hover:text-[#3730a3] hover:underline" href="/">
                  首页
                </Link>
                <span aria-hidden="true" className="text-black/20">/</span>
                <span className="text-[#57534e]">问卷中心</span>
              </nav>
              <div className="space-y-1.5">
                <h1 className="m-0 text-[30px] font-bold tracking-[-0.02em] text-[#141413]">问卷中心</h1>
                <p className="m-0 text-sm leading-6 text-[#57534e]">
                  集中管理草稿、已发布问卷和答卷数据。
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                className="inline-flex h-9 items-center justify-center rounded-lg border border-black/10 bg-white px-4 text-sm font-medium text-[#141413] transition-colors hover:border-black/20 hover:bg-[#f7f6f3]"
                href="/"
              >
                返回首页
              </Link>
              <Link
                className="inline-flex h-9 items-center justify-center rounded-lg bg-[#141413] px-4 text-sm font-medium text-white transition-colors hover:bg-[#292927]"
                href="/new"
              >
                新建问卷
              </Link>
            </div>
          </div>
        </header>

        <Suspense fallback={<SurveysContentSkeleton />}>
          <SurveysContentSection searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
