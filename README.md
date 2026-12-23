# Wenjuan｜AI-first Low-code Survey Editor

语言 / Language： [中文说明](#中文说明) · [English](#english)

![Wenjuan showcase](public/screenshots/showcase.png)

---

## 中文说明

Wenjuan 是一个基于 **Next.js 15 / React 19 / TypeScript / Tailwind CSS v4** 的 AI-first 低代码问卷编辑器 demo。它把拖拽式问卷搭建、可视化属性配置、AI 生成与变更预览、发布填写、答卷分析串成一条完整工作流。

### 在线体验

- Live Demo: <https://wenjuan-alpha.vercel.app>
- 工作台：`/`
- 问卷中心：`/surveys`
- 项目功能展示页：`/showcase`

公开 demo 只用于体验核心流程，请不要填写敏感信息；当演示数据库接近容量上限时，系统会按问卷创建时间清理一批最早的问卷。

### 关于这个项目

Wenjuan 是一个 AI-assisted / vibe coding 方式完成的公开 demo，目标是探索 AI 生成、低代码编辑、可预览 changeset、发布填写和答卷分析如何组成一条完整的问卷创建工作流。

### 功能亮点

- **统一操作层与单源题型架构**：所有手动编辑与 AI 修改走同一套 `Operation Layer`，内置 8 种块类型（标题、段落、单行填写、多行文本、单选、多选、下拉单选、星级评分），一份定义同时驱动组件库、AI Tool Schema、填写校验与数据统计。
- **可控的流式 AI 编辑流**：核心路径保持 `prompt -> streamed tool calls -> changeset -> preview -> apply`，支持弹窗内逐条勾选/取消修改与依赖拦截，支持多轮对话微调与单题 AI 快捷优化（润色文案、补全选项）。
- **可量化的 AI 编辑 Eval 基准**：内置 36 例自动化编辑回归测试集（覆盖字段修改、新增、删除、排序、问卷设置、克制处理、组合指令与从零生成），GLM-4-Flash-250414 工具调用模式从 25/30（83%）优化至 **36/36（100%，每例运行 2 次全部通过，P50 延迟 1.3s）**。
- **高效可视化编辑器**：支持拖拽排序、大纲视图、撤销/重做与键盘快捷键（`Cmd/Ctrl+Z/Y/S`、`Delete`）、选项删改排、问卷级配置、自动保存与桌面/移动双画布预览。
- **完整发布与投放闭环**：发布冻结 snapshot 快照，支持停止/恢复收集、删除问卷、一键复制链接与零依赖前端 SVG 二维码下载。
- **答卷统计、CSV 导出与 AI 洞察**：按题型展示选项占比、星级均分与分布、单份完整答卷明细，支持带 UTF-8 BOM 的 CSV 导出，以及一键流式生成结构化 **AI 调研洞察**（核心结论、开放题主题聚类与行动建议）。
- **SQL-only 持久化**：通过通用 Postgres-compatible `DATABASE_URL` 自动建表与幂等迁移。

### 技术栈

- Next.js 15 App Router
- React 19
- TypeScript
- Tailwind CSS v4
- Zustand
- PostgreSQL / Supabase-compatible database
- Vitest + Testing Library

### 本地开发

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

`.env.local` 只放本地或部署环境的私密配置，不要提交到 git。

本地开发服务可以在没有数据库时启动，但创建、保存、发布、填写和查看数据都需要可用的 Postgres-compatible 数据库。没有可用数据库时，页面会显示友好的服务状态提示，而不是直接暴露服务器异常。

### 数据库配置

关键环境变量是 `DATABASE_URL`：

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST:PORT/DB_NAME?sslmode=require
```

`DB_NAME` 使用数据库服务商分配或你创建的数据库名即可，例如 `postgres`、`neondb` 或 `defaultdb`；Wenjuan 不要求固定数据库名。项目首次访问数据库时会自动创建所需的 `wenjuan_*` 表，不需要手动导入 SQL。

部署在 Vercel 这类 serverless 环境时，优先使用数据库服务商提供的 pooled / pooler 连接串。真实连接串、AI key 和站点地址都只放在 `.env.local` 或部署平台环境变量里。

如果启用线上 AI，在 `.env.local` 或部署平台配置 `WENJUAN_AI_GOOGLE_API_KEY`（Gemini 3.1 Flash-Lite / Gemma 4）和/或 `WENJUAN_AI_BIGMODEL_API_KEY`（GLM-4-Flash-250414）。同时配置时，默认依次尝试 Gemini 3.1 Flash-Lite、GLM、Gemma 4 31B 和 Gemma 4 26B；Google 模型使用完整 JSON Schema 约束问卷草稿输出。密钥不要提交到 git。

### 免费数据库选择

| 方案 | 适合场景 | 免费限制与注意事项 |
| --- | --- | --- |
| Neon Postgres | 个人 demo、Vercel serverless、小流量公开体验 | Free 计划适合演示与原型；每个项目有月度 compute hours 与存储额度，空闲时 compute 会 scale to zero，冷启动首次访问可能稍慢。 |
| Supabase Postgres | 熟悉 Supabase 控制台，或后续想接 Auth / Storage / Realtime | Free 计划适合轻量项目；有数据库大小、活跃项目数等限制，长期不活跃会暂停；暂停后有恢复窗口，过期后需要从备份迁移到新项目。 |
| 其他 Postgres-compatible 服务 | 已有数据库资源，或希望部署到特定云厂商 | 需要支持 PostgreSQL、JSONB、外键约束，并提供标准 `DATABASE_URL`；切换后请运行 `pnpm test` 和 `pnpm build`。 |

### 部署建议

推荐：**Vercel + Postgres-compatible database**。

1. 准备一个 Postgres-compatible 数据库。
2. 在部署平台配置 `DATABASE_URL`。
3. 设置 `NEXT_PUBLIC_SITE_URL` 为线上站点地址，便于生成 canonical / Open Graph metadata。
4. 如果启用真实 AI provider，配置 `src/features/ai-assistant/model-catalog.ts` 对应的 key。
5. 触发部署。

项目会在首次访问数据库时确保所需 SQL schema 存在。

### 当前限制

- 这是一个公开 demo，不是生产级 SaaS。
- 自行部署时需要准备 Postgres-compatible 数据库。
- 线上 AI provider 需要按模型清单自行配置环境变量。
- 公开演示模式只在数据库接近配置的容量上限、且问卷数量超过保护阈值时清理最早问卷，不按固定天数删除问卷。
- 免费数据库可能存在冷启动、暂停、存储或 compute 配额限制。

### 验证命令

```bash
pnpm test
pnpm build
git diff --check
```

### 许可证

MIT License. See [LICENSE](LICENSE).

---

## English

Wenjuan is an AI-first low-code survey editor demo built with **Next.js 15, React 19, TypeScript, and Tailwind CSS v4**. It combines drag-and-drop survey building, visual property editing, AI generation with previewable changesets, publishing, response collection, and analytics.

### Live Demo

- Live Demo: <https://wenjuan-alpha.vercel.app>
- Workspace: `/`
- Survey center: `/surveys`
- Visual project showcase: `/showcase`

The public demo is for trying the core workflow only. Do not enter sensitive information; when the demo database approaches its configured capacity, the oldest surveys may be cleaned up in batches.

### About This Project

Wenjuan is an AI-assisted / vibe coding public demo. It explores how AI generation, low-code editing, previewable changesets, publishing, and response analytics can work together in a survey builder.

### Highlights

- **Operation Layer & Single-Source Block Registry**: Manual edits and AI tool calls share one operation layer across 8 block types (`title`, `paragraph`, `input`, `textarea`, `singleChoice`, `multiChoice`, `select`, `rating`), driving the palette, AI tools, validation, and analytics from one definition.
- **Streamed, Reviewable AI Editing**: Follows `prompt -> streamed tool calls -> changeset -> preview -> apply` with per-operation selective approval, multi-turn refinement history, and per-block quick AI actions (polish copy, expand options).
- **Measurable AI Editing Eval Suite**: Includes a 36-case regression benchmark covering edits, additions, removals, reordering, survey settings, restraint, combos, and zero-to-one generation—bringing `GLM-4-Flash-250414` tool calling from 25/30 (83%) to **36/36 (100% across 2 runs per case, 1.3s median latency)**.
- **Visual Builder UX**: Drag-and-drop sorting, outline view, undo/redo, keyboard shortcuts (`Cmd/Ctrl+Z/Y/S`, `Delete`), option reorder/delete, autosave, and desktop/mobile canvas preview.
- **Publishing & Lifecycle Control**: Frozen published snapshots, pause/resume collection, survey deletion, share link copy, and zero-dependency SVG QR code download.
- **Analytics, CSV Export & AI Insights**: Question-level stats (choice breakdown, rating averages/distributions), individual response inspection, UTF-8 BOM CSV export, and one-click **AI Response Insights** (headline, key findings, open-text themes, recommendations).
- **SQL-only Persistence**: Works with any Postgres-compatible `DATABASE_URL` with idempotent schema initialization.

### Tech Stack

- Next.js 15 App Router
- React 19
- TypeScript
- Tailwind CSS v4
- Zustand
- PostgreSQL / Supabase-compatible database
- Vitest + Testing Library

### Local Development

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

Keep private values in `.env.local` or deployment environment variables. Do not commit local secrets.

The dev server can start without a database, but creating, saving, publishing, submitting responses, and viewing analytics require a working Postgres-compatible database. If storage is unavailable, Wenjuan shows a friendly service status notice instead of a generic server exception.

### Database Setup

Core environment variable:

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST:PORT/DB_NAME?sslmode=require
```

Use the database name assigned by your provider or the one you created, such as `postgres`, `neondb`, or `defaultdb`; Wenjuan does not require a fixed database name. On first database access, the app creates the required `wenjuan_*` tables automatically.

For serverless deployments such as Vercel, prefer the provider's pooled connection string when available. Keep the real connection string, AI keys, and site URL in `.env.local` or deployment environment variables only.

To enable production AI providers, add `WENJUAN_AI_GOOGLE_API_KEY` (Gemini 3.1 Flash-Lite / Gemma 4) and/or `WENJUAN_AI_BIGMODEL_API_KEY` (GLM-4-Flash-250414) to `.env.local` or your deployment environment. With both configured, Wenjuan tries Gemini 3.1 Flash-Lite, GLM, Gemma 4 31B, and Gemma 4 26B in that order. Google models receive the complete survey draft JSON Schema. Never commit real keys.

### Free Database Options

| Option | Best For | Free Limits and Notes |
| --- | --- | --- |
| Neon Postgres | Personal demos, Vercel serverless, low-traffic public demos | The Free plan fits demos and prototypes; each project has monthly compute-hour and storage allowances, and idle compute can scale to zero, so the first request after inactivity may be slower. |
| Supabase Postgres | Teams already comfortable with Supabase, or projects that may later use Auth / Storage / Realtime | The Free plan fits lightweight projects; it has database size and active-project limits, and inactive projects can pause; paused projects have a restore window, after which backup migration is required. |
| Other Postgres-compatible services | Existing database resources or a preferred cloud provider | Must support PostgreSQL, JSONB, foreign keys, and a standard `DATABASE_URL`; run `pnpm test` and `pnpm build` after switching. |

### Deployment

Recommended setup: **Vercel + Postgres-compatible database**.

1. Prepare a Postgres-compatible database.
2. Add `DATABASE_URL` to your deployment environment variables.
3. Set `NEXT_PUBLIC_SITE_URL` to your public site URL for canonical and Open Graph metadata.
4. If you enable real AI providers, configure the keys referenced by `src/features/ai-assistant/model-catalog.ts`.
5. Deploy.

The app ensures the required SQL schema on first database access.

### Current Limitations

- This is a public demo, not a production SaaS product.
- Self-hosted deployments need a Postgres-compatible database.
- Production AI providers require environment variables from the model catalog.
- Public demo cleanup is capacity-based and also requires the survey count to exceed its protection threshold; surveys are not deleted on a fixed age timer.
- Free database plans may have cold starts, pauses, storage limits, or compute limits.

### Verification

```bash
pnpm test
pnpm build
git diff --check
```

### License

MIT License. See [LICENSE](LICENSE).
