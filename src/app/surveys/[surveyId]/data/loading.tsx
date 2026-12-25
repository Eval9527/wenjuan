export default function SurveyDataLoading() {
  return (
    <div className="flex-1 w-full bg-[#f5f4f0]" role="status" aria-label="正在加载问卷数据">
      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-4 py-8 md:px-8 md:py-10">
        <div className="ui-surface animate-pulse p-6 md:p-8">
          <div className="h-3.5 w-36 rounded bg-[#eceae4]" />
          <div className="mt-4 h-7 w-64 max-w-full rounded-lg bg-[#e6e4de]" />
          <div className="mt-3 h-4 w-96 max-w-full rounded bg-[#f0eee9]" />
        </div>
        <div className="grid gap-4">
          {[0, 1, 2].map((item) => (
            <div className="ui-panel animate-pulse p-5 md:p-6" key={item}>
              <div className="h-5 w-48 rounded bg-[#e6e4de]" />
              <div className="mt-2 h-3.5 w-32 rounded bg-[#f0eee9]" />
              <div className="mt-5 space-y-3">
                <div className="h-2.5 w-full rounded-full bg-[#f0eee9]" />
                <div className="h-2.5 w-4/5 rounded-full bg-[#f0eee9]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
