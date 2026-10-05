import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { evalCases, type EvalCase } from './cases';
import { buildLocalAiChangeSet, LocalAiError } from '@/features/ai-assistant/local-ai';
import { getAiModelCandidates, type AiModelCandidate } from '@/features/ai-assistant/model-config';
import { streamToolCalls } from '@/features/ai-assistant/tool-stream';
import { createToolCallInterpreter } from '@/features/ai-assistant/tools';
import type { SurveyOperation } from '@/features/editor-core/operations';
import type { SurveyDocument } from '@/features/survey-schema/schema';

// Options (environment variables):
//   EVAL_MODELS       comma-separated substrings of model ids to run (default: every configured model)
//   EVAL_CASES        comma-separated substrings of case ids to run
//   EVAL_DRAFT=1      also run tool-calling models through the whole-draft path, for comparison
//   EVAL_RUNS         runs per case (default 1); a case passes only if every run passes
//   EVAL_NAME         name of the report file under evals/results (default: latest)
//   EVAL_CONCURRENCY  parallel requests per model (default 1: free tiers throttle concurrent requests)
const TIMEOUT_MS = 90_000;
const list = (value: string | undefined) => (value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
const number = (value: string | undefined, fallback: number) => Math.max(1, Number.parseInt(value ?? '', 10) || fallback);

type Variant = { candidate: AiModelCandidate; mode: 'tools' | 'draft'; label: string };

type RunResult = {
  ms: number;
  error?: string;
  rejected: string[];
  operations: SurveyOperation[];
  failedChecks: string[];
};

type CaseResult = { caseId: string; category: string; instruction: string; passed: boolean; runs: RunResult[] };

async function produce(variant: Variant, item: EvalCase): Promise<{ after: SurveyDocument; operations: SurveyOperation[]; rejected: string[] }> {
  const input = { prompt: item.instruction, currentDocument: item.document, candidate: variant.candidate, timeoutMs: TIMEOUT_MS };

  if (variant.mode === 'tools') {
    // Uses the interpreter directly so that "the model correctly changed nothing" is a result, not an error.
    const interpreter = createToolCallInterpreter(item.document);
    const rejected: string[] = [];

    for await (const call of streamToolCalls(input)) {
      const result = interpreter.interpret(call);
      if (!result.ok) rejected.push(`${call.name} ${JSON.stringify(call.args)}: ${result.error}`);
    }

    return { after: interpreter.document, operations: [...interpreter.operations], rejected };
  }

  try {
    const changeSet = await buildLocalAiChangeSet(input);
    if (!changeSet) throw new Error('model is not configured');
    return { after: changeSet.nextDocument, operations: changeSet.operations, rejected: [] };
  } catch (error) {
    if (error instanceof LocalAiError && error.code === 'no-changes') {
      return { after: item.document, operations: [], rejected: [] };
    }
    throw error;
  }
}

async function runOnce(variant: Variant, item: EvalCase): Promise<RunResult> {
  const startedAt = Date.now();

  for (let attempt = 1; ; attempt += 1) {
    try {
      const { after, operations, rejected } = await produce(variant, item);
      const context = { before: item.document, after, operations };

      return {
        ms: Date.now() - startedAt,
        rejected,
        operations,
        failedChecks: item.checks.filter((check) => !check.test(context)).map((check) => check.name)
      };
    } catch (error) {
      // Free tiers rate-limit; backing off separates "throttled" from "broken".
      if (attempt <= 3 && error instanceof LocalAiError && error.code === 'upstream-error') {
        await new Promise((resolve) => setTimeout(resolve, attempt * 10_000));
        continue;
      }

      return {
        ms: Date.now() - startedAt,
        rejected: [],
        operations: [],
        failedChecks: [],
        error: error instanceof Error ? error.message.slice(0, 160) : String(error)
      };
    }
  }
}

async function runVariant(variant: Variant, cases: EvalCase[], runs: number, concurrency: number) {
  const results: CaseResult[] = [];
  const queue = [...cases];

  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const caseRuns: RunResult[] = [];
        for (let run = 0; run < runs; run += 1) {
          caseRuns.push(await runOnce(variant, item));
        }

        results.push({
          caseId: item.id,
          category: item.category,
          instruction: item.instruction,
          passed: caseRuns.every((run) => !run.error && run.failedChecks.length === 0),
          runs: caseRuns
        });
      }
    })
  );

  return results.sort((left, right) => cases.findIndex((item) => item.id === left.caseId) - cases.findIndex((item) => item.id === right.caseId));
}

function percentile(values: number[], fraction: number) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] : 0;
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

function report(all: Array<{ variant: Variant; results: CaseResult[] }>, runs: number) {
  const categories = [...new Set(evalCases.map((item) => item.category))];
  const lines = [
    '# AI 编辑评测结果',
    '',
    `- 时间：${new Date().toISOString()}`,
    `- 用例数：${all[0]?.results.length ?? 0}，每个用例运行 ${runs} 次（全部通过才算通过）`,
    '- 判定方式：只看指令执行后的问卷文档——要求的修改是否发生，以及其余内容是否保持不变。',
    '',
    '## 总览',
    '',
    '| 模型 | 方式 | 通过 | 通过率 | 延迟中位数 | 延迟 P90 | 请求出错 | 无效调用 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |'
  ];

  for (const { variant, results } of all) {
    const allRuns = results.flatMap((result) => result.runs);
    const passed = results.filter((result) => result.passed).length;
    const durations = allRuns.filter((run) => !run.error).map((run) => run.ms);
    lines.push(
      `| ${variant.candidate.alias} | ${variant.mode === 'tools' ? 'tool call' : '整份草稿'} | ${passed}/${results.length} | ${Math.round((passed / Math.max(1, results.length)) * 100)}% | ${seconds(percentile(durations, 0.5))} | ${seconds(percentile(durations, 0.9))} | ${allRuns.filter((run) => run.error).length} | ${allRuns.reduce((sum, run) => sum + run.rejected.length, 0)} |`
    );
  }

  lines.push('', '## 分类通过情况', '', `| 模型 | ${categories.join(' | ')} |`, `| --- | ${categories.map(() => '---').join(' | ')} |`);
  for (const { variant, results } of all) {
    const cells = categories.map((category) => {
      const inCategory = results.filter((result) => result.category === category);
      return inCategory.length ? `${inCategory.filter((result) => result.passed).length}/${inCategory.length}` : '-';
    });
    lines.push(`| ${variant.label} | ${cells.join(' | ')} |`);
  }

  for (const { variant, results } of all) {
    const failures = results.filter((result) => !result.passed);
    lines.push('', `## 未通过：${variant.label}`, '');

    if (!failures.length) {
      lines.push('全部通过。');
      continue;
    }

    for (const failure of failures) {
      const reasons = [...new Set(failure.runs.flatMap((run) => (run.error ? [`请求出错：${run.error}`] : run.failedChecks)))];
      lines.push(`- \`${failure.caseId}\` ${failure.instruction}`, ...reasons.map((reason) => `  - ${reason}`));
    }
  }

  return lines.join('\n');
}

it('evaluates AI survey editing against the configured models', async () => {
  const modelFilter = list(process.env.EVAL_MODELS);
  const caseFilter = list(process.env.EVAL_CASES);
  const runs = number(process.env.EVAL_RUNS, 1);
  const concurrency = number(process.env.EVAL_CONCURRENCY, 1);
  const cases = evalCases.filter((item) => !caseFilter.length || caseFilter.some((filter) => item.id.includes(filter)));
  const candidates = getAiModelCandidates().filter(
    (candidate) => !modelFilter.length || modelFilter.some((filter) => candidate.model.includes(filter))
  );
  const variants: Variant[] = candidates.flatMap((candidate) => {
    const mode = candidate.toolCalling ? 'tools' : 'draft';
    const primary: Variant = { candidate, mode, label: `${candidate.alias}（${mode === 'tools' ? 'tool call' : '整份草稿'}）` };
    return candidate.toolCalling && process.env.EVAL_DRAFT === '1'
      ? [primary, { candidate, mode: 'draft' as const, label: `${candidate.alias}（整份草稿）` }]
      : [primary];
  });

  expect(variants.length, 'no AI model is configured: set the WENJUAN_AI_* keys in .env.local').toBeGreaterThan(0);

  const all = [];
  for (const variant of variants) {
    all.push({ variant, results: await runVariant(variant, cases, runs, concurrency) });
    console.log(`finished ${variant.label}`);
  }

  const markdown = report(all, runs);
  mkdirSync('evals/results', { recursive: true });
  const name = process.env.EVAL_NAME?.trim() || 'latest';
  writeFileSync(`evals/results/${name}.md`, `${markdown}\n`);
  writeFileSync(
    `evals/results/${name}.json`,
    JSON.stringify(all.map(({ variant, results }) => ({ model: variant.candidate.model, mode: variant.mode, results })), null, 2)
  );
  console.log(`\n${markdown}\n`);
});
