export default function HomeLoading() {
  return (
    <div className="min-h-screen w-full bg-[#f7f6f3]" role="status" aria-label="正在加载工作台">
      <div className="h-14 border-b border-black/[0.06] bg-[#f7f6f3]/85" />
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-10 px-4 py-10 md:px-8 md:py-14">
        <div className="mx-auto flex w-full max-w-3xl animate-pulse flex-col items-center gap-4">
          <div className="h-6 w-28 rounded-full bg-[#eceae4]" />
          <div className="h-10 w-80 max-w-full rounded-xl bg-[#e6e4de]" />
          <div className="h-4 w-64 rounded bg-[#f0eee9]" />
          <div className="mt-2 h-36 w-full rounded-2xl border border-black/[0.06] bg-white" />
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div className="h-20 animate-pulse rounded-xl border border-black/[0.06] bg-white" key={item} />
          ))}
        </div>
        <div className="flex flex-col gap-3">
          {[0, 1, 2].map((item) => (
            <div className="h-24 animate-pulse rounded-xl border border-black/[0.06] bg-white" key={item} />
          ))}
        </div>
      </div>
    </div>
  );
}
