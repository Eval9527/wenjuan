export default function SurveyDataLoading() {
  return (
    <div className="min-h-screen w-full bg-[#f6f5f1]" role="status" aria-label="正在加载问卷数据">
      <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-6 px-4 py-8 md:px-8 md:py-12">
        <div className="animate-pulse rounded-2xl border border-black/[0.07] bg-white p-6 md:p-8">
          <div className="h-5 w-20 rounded-full bg-[#eceae4]" />
          <div className="mt-4 h-8 w-64 rounded-lg bg-[#e6e4de]" />
          <div className="mt-2.5 h-4 w-80 rounded bg-[#f0eee9]" />
        </div>
        <div className="animate-pulse rounded-2xl border border-black/[0.07] bg-white p-6">
          <div className="h-5 w-32 rounded bg-[#e6e4de]" />
          <div className="mt-3 h-4 w-96 max-w-full rounded bg-[#f0eee9]" />
        </div>
        {[0, 1].map((item) => (
          <div className="animate-pulse rounded-2xl border border-black/[0.07] bg-white p-6 space-y-4" key={item}>
            <div className="h-5 w-48 rounded bg-[#e6e4de]" />
            <div className="space-y-3">
              <div className="h-2.5 w-full rounded-full bg-[#f0eee9]" />
              <div className="h-2.5 w-3/4 rounded-full bg-[#f0eee9]" />
              <div className="h-2.5 w-1/2 rounded-full bg-[#f0eee9]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
