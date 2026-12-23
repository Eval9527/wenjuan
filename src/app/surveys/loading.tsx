export default function SurveysLoading() {
  return (
    <div className="min-h-screen w-full bg-[#f7f6f3]" role="status" aria-label="正在加载问卷中心">
      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-4 py-8 md:px-8 md:py-12">
        <div className="animate-pulse rounded-2xl border border-black/[0.07] bg-white p-6 md:p-8">
          <div className="h-3.5 w-28 rounded bg-[#eceae4]" />
          <div className="mt-4 h-8 w-44 rounded-lg bg-[#e6e4de]" />
          <div className="mt-2.5 h-4 w-72 rounded bg-[#f0eee9]" />
        </div>
        <div className="grid gap-3 md:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div className="animate-pulse rounded-xl border border-black/[0.07] bg-white p-4" key={item}>
              <div className="h-4 w-16 rounded bg-[#eceae4]" />
              <div className="mt-6 h-7 w-12 rounded bg-[#e6e4de]" />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((item) => (
            <div className="animate-pulse rounded-xl border border-black/[0.07] bg-white p-5" key={item}>
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="h-5 w-48 rounded bg-[#e6e4de]" />
                  <div className="h-3.5 w-64 rounded bg-[#f0eee9]" />
                </div>
                <div className="flex gap-2">
                  <div className="h-8 w-20 rounded-lg bg-[#eceae4]" />
                  <div className="h-8 w-24 rounded-lg bg-[#e6e4de]" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
