import { getDemoModeConfig } from '@/features/demo-mode/config';

export function DemoModeBanner() {
  if (!getDemoModeConfig().enabled) {
    return null;
  }

  return (
    <div
      className="border-b border-black/[0.06] bg-[#efede7]/90 px-4 py-2 text-center text-[12.5px] leading-5 text-[#5c5a54]"
      role="status"
    >
      <strong className="font-semibold text-[#141413]">公开演示模式</strong>
      <span aria-hidden="true" className="mx-2 text-[#a8a59e]">·</span>
      <span>AI 和提交频率有限制，问卷与答卷数据会定期清理，请不要填写敏感信息。</span>
    </div>
  );
}
