import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '@/components/layout/SiteHeader';

export const metadata: Metadata = {
  title: '项目功能展示',
  description: '介绍 Wenjuan 的 AI-first 问卷工作流：生成、分叉逻辑、预览审阅、发布收集与 AI 数据洞察。',
  alternates: { canonical: '/showcase' }
};

const productFlow = [
  {
    code: '01',
    title: '描述需求与引用题目',
    text: '用一句中文描述调研目标，编辑时可通过 # / @ 下拉精准引用任意题目生成标签芯片，无需接触底层 ID。',
    output: 'Prompt'
  },
  {
    code: '02',
    title: '流式生成 changeset',
    text: 'AI 基于统一 Operation Layer 实时流式推演新增、修改、排序与条件分叉，绝不黑箱覆盖问卷。',
    output: 'Review'
  },
  {
    code: '03',
    title: '逐条审阅并应用',
    text: '在预览弹窗里逐条勾选或取消每项修改并自动拦截依赖冲突，关键决策始终掌握在人手里。',
    output: 'Draft'
  },
  {
    code: '04',
    title: '11 类题型与分叉编排',
    text: '覆盖单选、多选、下拉、星级、NPS 净推荐值、日期与数字等 11 种块，支持条件显隐分叉与快捷键操作。',
    output: 'Canvas'
  },
  {
    code: '05',
    title: '快照投放与 AI 洞察',
    text: '发布冻结快照、支持二维码与停止/恢复收集，数据页自动呈现 NPS 仪表盘、CSV 导出与 AI 深度洞察。',
    output: 'Insight'
  }
];

const highlights = [
  {
    title: '单源 11 类专业题型',
    text: '涵盖标题、段落、单行/多行输入、日期、数字、单选、多选、下拉、星级与 NPS 净推荐值，一份定义驱动全局。'
  },
  {
    title: '前后端同源分叉逻辑',
    text: '支持按前置题答案条件显隐后续题目，填写页实时动态联动并重算进度条，服务端自动跳过隐藏题必填校验。'
  },
  {
    title: '# / @ 题目引用芯片与多轮改卷',
    text: '支持下拉检索题目合成可读标签芯片精准定位改卷，搭配多轮对话上下文与单题 AI 快捷润色/补全选项。'
  },
  {
    title: 'changeset 逐条审阅机制',
    text: 'AI 修改先进入左右分栏预览层，支持逐条勾选或取消应用并自动拦截依赖冲突，避免静默覆盖。'
  },
  {
    title: '36 例 Eval 100% 通过基准',
    text: '内置覆盖 8 大编辑维度的自动化回归评测，将工具调用编辑通过率从 83% 稳定提升至 36/36（100%）。'
  },
  {
    title: 'NPS 仪表盘、CSV 导出与 AI 洞察',
    text: '自动计算 NPS 净推荐值与三段分层、支持 UTF-8 BOM CSV 导出，以及多阶段进度呈现的结构化 AI 答卷洞察。'
  }
];

const implementationNotes = [
  {
    label: 'AI 修改链路',
    title: 'prompt -> streamed tool calls -> changeset -> apply',
    text: 'AI 与人工操作共享同一套 Operation Layer，真正写入草稿前必须经过人审确认。'
  },
  {
    label: '发布与分叉边界',
    title: 'draft -> published snapshot -> conditional validation',
    text: '编辑态与发布态严格隔离，填写页与服务端共用同一份条件显隐引擎，防止脏数据与逻辑漂移。'
  },
  {
    label: '持久化边界',
    title: 'Postgres-compatible DATABASE_URL',
    text: '仓库层采用单 SQL 合并查询与 SSR 直出，仅依赖通用 Postgres 连接串，方便任意云库迁移部署。'
  }
];

export default function ShowcasePage() {
  return (
    <div className="min-h-screen bg-[#f5f4f0] text-[#161615]">
      <SiteHeader active="showcase" />
      <main>
        <section className="border-b border-black/[0.06] bg-[#faf9f6]">
          <div className="mx-auto grid w-full max-w-[1120px] gap-10 px-4 py-10 md:px-8 md:py-14 lg:grid-cols-[0.88fr_1.12fr] lg:items-center">
            <div className="flex flex-col gap-6">
              <span className="ui-kicker">产品功能展示</span>
              <div className="flex flex-col gap-4">
                <h1 className="m-0 text-[34px] font-[800] leading-[1.14] tracking-[-0.025em] text-[#161615] md:text-[48px]">
                  AI-first 问卷工作室
                </h1>
                <p className="m-0 max-w-[560px] text-[15.5px] leading-7 text-[#6e6d68]">
                  从一句自然语言需求，到 11 类题型与分叉编排、可审阅的 AI 变更流、二维码投放与 AI 调研洞察，每一步都高效且可控。
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link className="ui-btn ui-btn-primary" href="/">
                  打开工作台
                </Link>
                <Link className="ui-btn ui-btn-secondary" href="/surveys">
                  查看问卷中心
                </Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {['36/36 AI Eval', '11 类题型 + 分叉', 'NPS & AI 洞察'].map((item) => (
                  <div
                    className="rounded-xl border border-black/[0.07] border-l-2 border-l-[#4f46e5] bg-white px-4 py-3 text-[13.5px] font-[650] text-[#161615] shadow-[0_1px_2px_rgba(20,20,19,0.03)]"
                    key={item}
                  >
                    {item}
                  </div>
                ))}
              </div>
            </div>

            <section
              aria-label="Wenjuan 产品流程地图"
              className="rounded-2xl border border-black/[0.08] bg-white p-5 shadow-[0_6px_24px_-12px_rgba(20,20,19,0.09)] md:p-6"
            >
              <div className="mb-5 flex flex-col gap-2 border-b border-black/[0.06] pb-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="m-0 text-[12px] font-[700] uppercase tracking-wider text-[#4f46e5]">Core Workflow</p>
                  <h2 className="m-0 mt-1 text-[20px] font-[700] tracking-tight text-[#161615]">
                    从需求到洞察的完整闭环
                  </h2>
                </div>
                <p className="m-0 text-[12.5px] leading-5 text-[#6e6d68]">
                  每一环皆有真实代码与单测覆盖。
                </p>
              </div>

              <ol className="m-0 flex list-none flex-col gap-0 p-0">
                {productFlow.map((step, index) => (
                  <li
                    className="grid grid-cols-[44px_minmax(0,1fr)] gap-4 border-b border-black/[0.05] py-4 last:border-b-0 md:grid-cols-[50px_minmax(0,1fr)_88px]"
                    key={step.title}
                  >
                    <div className="relative flex justify-center">
                      {index < productFlow.length - 1 ? (
                        <span
                          aria-hidden="true"
                          className="absolute left-1/2 top-9 h-[calc(100%+16px)] w-px -translate-x-1/2 bg-black/[0.08]"
                        />
                      ) : null}
                      <span className="relative z-10 flex h-9 w-9 items-center justify-center rounded-full border border-[#4f46e5]/20 bg-[#eef2ff] text-[12px] font-[700] tabular-nums text-[#4338ca]">
                        {step.code}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <h3 className="m-0 text-[15.5px] font-[700] leading-snug text-[#161615]">{step.title}</h3>
                      <p className="m-0 mt-1.5 text-[13.5px] leading-6 text-[#6e6d68]">{step.text}</p>
                    </div>
                    <div className="col-start-2 flex items-start md:col-start-auto md:justify-end">
                      <span className="rounded-full border border-black/[0.07] bg-[#faf9f6] px-2.5 py-0.5 text-[11.5px] font-[600] text-[#5c5a54]">
                        {step.output}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </section>

        <section className="mx-auto w-full max-w-[1120px] px-4 py-12 md:px-8">
          <div className="mb-7 flex max-w-[720px] flex-col gap-2.5">
            <span className="ui-kicker">核心亮点</span>
            <h2 className="m-0 text-[26px] font-[700] tracking-tight text-[#161615] md:text-[32px]">
              面向真实调研场景的能力组合
            </h2>
            <p className="m-0 text-[15px] leading-7 text-[#6e6d68]">
              不是单点 AI 生成脚本，而是围绕问卷创建、审核、投放与复盘的完整工程底座。
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {highlights.map((feature, index) => (
              <article
                className="rounded-2xl border border-black/[0.08] bg-white p-5 shadow-[0_1px_2px_rgba(20,20,19,0.03)] transition-all hover:border-black/15 hover:shadow-[0_6px_18px_-8px_rgba(20,20,19,0.08)]"
                key={feature.title}
              >
                <span className="mb-4 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-black/[0.07] bg-[#faf9f6] text-[12px] font-[700] tabular-nums text-[#4338ca]">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <h3 className="m-0 text-[16.5px] font-[700] leading-snug text-[#161615]">{feature.title}</h3>
                <p className="m-0 mt-2.5 text-[13.5px] leading-6 text-[#6e6d68]">{feature.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="border-y border-black/[0.06] bg-[#efede7]/65">
          <div className="mx-auto grid w-full max-w-[1120px] gap-8 px-4 py-12 md:px-8 lg:grid-cols-[0.78fr_1.22fr] lg:items-start">
            <div className="flex flex-col gap-3">
              <span className="ui-kicker">工程边界</span>
              <h2 className="m-0 text-[26px] font-[700] tracking-tight text-[#161615] md:text-[32px]">
                清晰可控的架构设计
              </h2>
              <p className="m-0 text-[14.5px] leading-7 text-[#6e6d68]">
                AI 不越权、发布不漂移、前后端逻辑同源、数据不锁定特定云厂商。
              </p>
            </div>

            <div className="grid gap-3.5">
              {implementationNotes.map((item) => (
                <article
                  className="grid gap-4 rounded-2xl border border-black/[0.08] bg-white p-5 shadow-[0_1px_2px_rgba(20,20,19,0.03)] md:grid-cols-[156px_minmax(0,1fr)]"
                  key={item.label}
                >
                  <div className="flex items-start">
                    <span className="rounded-full border border-[#4f46e5]/18 bg-[#eef2ff] px-3 py-1 text-[12px] font-[600] text-[#4338ca]">
                      {item.label}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <h3 className="m-0 break-words text-[16px] font-[700] leading-snug text-[#161615]">{item.title}</h3>
                    <p className="m-0 mt-2 text-[13.5px] leading-6 text-[#6e6d68]">{item.text}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto flex w-full max-w-[1120px] flex-col gap-4 px-4 py-10 md:flex-row md:items-center md:justify-between md:px-8 md:py-12">
          <div>
            <h2 className="m-0 text-[22px] font-[700] tracking-tight text-[#161615]">想看完整链路？</h2>
            <p className="m-0 mt-1.5 text-[14.5px] leading-6 text-[#6e6d68]">
              回到首页输入一句调研需求，即可体验从 AI 生成、分叉编排到数据洞察的完整流程。
            </p>
          </div>
          <Link className="ui-btn ui-btn-primary shrink-0" href="/">
            立即体验
          </Link>
        </section>
      </main>
    </div>
  );
}
