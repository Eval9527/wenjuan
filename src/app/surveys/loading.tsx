import Link from 'next/link';

export default function SurveysLoading() {
  return (
    <div className="flex-1 w-full bg-[#f5f4f0] text-[#161615]" role="status" aria-label="正在加载问卷中心">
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
                prefetch={false}
              >
                新建问卷
              </Link>
            </div>
          </div>
        </header>

        <div className="grid gap-3 md:grid-cols-4">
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
        </div>

        <div className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((item) => (
            <div
              className="flex h-[88px] animate-pulse items-center justify-between rounded-xl border border-black/[0.08] bg-white p-5"
              key={item}
            >
              <div className="space-y-2.5">
                <div className="h-4 w-52 rounded bg-[#e6e4de]" />
                <div className="h-3 w-40 rounded bg-[#f0eee9]" />
              </div>
              <div className="h-8 w-24 rounded-lg bg-[#eceae4]" />
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
