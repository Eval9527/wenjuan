import Link from 'next/link';
import { HomeQuickGenerateForm } from '@/components/home/HomeQuickGenerateForm';
import { HomeTemplateLinks } from '@/components/home/HomeTemplateLinks';
import { surveyTemplateCatalog } from '@/features/survey-schema/templates';

export default function HomeLoading() {
  return (
    <div className="flex-1 w-full bg-[#f5f4f0] text-[#161615]" role="status" aria-label="正在加载工作台">
      <main className="mx-auto flex w-full max-w-[1120px] flex-col gap-10 px-4 py-8 md:px-8 md:py-12">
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
                prefetch={false}
              >
                空白开始
              </Link>
            </div>
          </div>
        </section>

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

        <section className="flex flex-col gap-4">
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
      </main>
    </div>
  );
}
