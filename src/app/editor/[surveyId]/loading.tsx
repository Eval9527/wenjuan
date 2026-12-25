function SkeletonBar({ className }: { className: string }) {
  return <div className={`rounded-md bg-[#eae8e3] ${className}`} />;
}

export default function EditorLoading() {
  return (
    <main
      aria-busy="true"
      aria-label="正在载入问卷编辑器"
      className="flex-1 min-h-0 overflow-hidden bg-[#f7f6f3]"
      role="status"
    >
      <div aria-hidden="true" className="flex h-full animate-pulse flex-col motion-reduce:animate-none">
        <div className="flex h-[60px] shrink-0 items-center gap-3 border-b border-[#e9e6df] bg-white px-5">
          <SkeletonBar className="size-8 rounded-full" />
          <SkeletonBar className="h-4 w-32 sm:w-52" />
          <SkeletonBar className="mx-auto hidden h-8 w-44 md:block" />
          <SkeletonBar className="ml-auto hidden h-9 w-24 sm:block" />
          <SkeletonBar className="ml-auto h-9 w-24 bg-[#dad7cd] sm:ml-0" />
        </div>

        <div className="flex min-h-0 flex-1 gap-4 p-3 lg:px-[18px] lg:pb-[18px]">
          <div className="hidden w-[268px] shrink-0 rounded-2xl border border-[#e9e6df] bg-white p-4 xl:block">
            <SkeletonBar className="h-9 w-full" />
            {[2, 2, 3, 1].map((count, group) => (
              <div className="mt-7" key={group}>
                <SkeletonBar className="mb-3 h-3 w-16" />
                <div className="grid grid-cols-2 gap-2">
                  {Array.from({ length: count }, (_, item) => (
                    <div className="flex h-14 items-center gap-2 rounded-xl border border-[#eeece7] px-3" key={item}>
                      <SkeletonBar className="size-5" />
                      <SkeletonBar className="h-3 w-10" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="min-w-0 flex-1 px-1">
            <div className="mx-auto h-full max-w-[760px] overflow-hidden rounded-2xl border border-[#e9e6df] bg-white p-6 shadow-sm sm:p-10">
              <SkeletonBar className="mx-auto mt-4 h-7 w-1/2" />
              <SkeletonBar className="mx-auto mt-4 h-3 w-2/3" />
              <div className="mt-10 space-y-9 border-t border-[#f0eee9] pt-9">
                <div>
                  <SkeletonBar className="mb-4 h-4 w-1/3" />
                  <div className="h-11 rounded-lg border border-[#e9e6df]" />
                </div>
                <div>
                  <SkeletonBar className="mb-5 h-4 w-1/2" />
                  {['w-1/4', 'w-1/3', 'w-1/5'].map((width) => (
                    <div className="mt-4 flex items-center gap-3" key={width}>
                      <div className="size-4 rounded-full border-2 border-[#e9e6df]" />
                      <SkeletonBar className={`h-3 ${width}`} />
                    </div>
                  ))}
                </div>
                <div>
                  <SkeletonBar className="mb-4 h-4 w-2/5" />
                  <div className="h-28 rounded-lg border border-[#e9e6df]" />
                </div>
              </div>
            </div>
          </div>

          <div className="hidden w-[356px] shrink-0 rounded-2xl border border-[#e9e6df] bg-white p-4 lg:block">
            <div className="mb-7 grid grid-cols-2 gap-2">
              <SkeletonBar className="h-9" />
              <SkeletonBar className="h-9 bg-[#f5f4f1]" />
            </div>
            <SkeletonBar className="mb-4 h-4 w-24" />
            <div className="rounded-xl border border-[#e9e6df] p-4">
              <SkeletonBar className="h-3 w-4/5" />
              <SkeletonBar className="mt-3 h-3 w-1/2" />
              <SkeletonBar className="mt-16 ml-auto size-8 rounded-full" />
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
              {['w-24', 'w-32', 'w-28'].map((width) => (
                <SkeletonBar className={`h-8 rounded-full ${width}`} key={width} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
