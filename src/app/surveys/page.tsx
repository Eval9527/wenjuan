import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SurveysCenterClient } from '@/components/surveys/SurveysCenterClient';
import { DatabaseUnavailableNotice } from '@/components/system/DatabaseUnavailableNotice';
import { isDatabaseUnavailableError } from '@/features/persistence/errors';
import { getPageSurveyScope, getScopeResponseLimit, listSurveysInScope } from '@/features/demo-mode/access';
import type { SurveyListItem } from '@/features/persistence/repository';

export const metadata: Metadata = {
  title: '问卷中心',
  description: '集中管理 Wenjuan 的草稿、已发布问卷和答卷数据，快速继续编辑、查看填写页或分析结果。',
  alternates: { canonical: '/surveys' }
};

function normalizeStatus(status: string) {
  return ['published', 'draft', 'responded'].includes(status) ? status : 'all';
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

  const requestedPage = Number.parseInt(resolvedSearchParams.page ?? '1', 10);
  const initialPage = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  return (
    <SurveysCenterClient
      initialPage={initialPage}
      initialStatus={status}
      initialSurveys={surveys}
      responseLimit={responseLimit}
    />
  );
}

export default function SurveysPage({
  searchParams
}: {
  searchParams?: Promise<{ status?: string; page?: string }>;
}) {
  return (
    <div className="flex-1 w-full bg-[#f5f4f0] text-[#161615]">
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
