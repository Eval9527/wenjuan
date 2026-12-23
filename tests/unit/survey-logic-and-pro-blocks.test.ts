import { describe, expect, it } from 'vitest';
import { buildBuiltinSurveyInsights } from '@/features/ai-assistant/response-insights';
import { buildToolUserPrompt, createToolCallInterpreter } from '@/features/ai-assistant/tools';
import { blockDefinitions } from '@/features/block-library/definitions';
import type { SurveyResponseRecord } from '@/features/persistence/contracts';
import { buildSurveyResponseAnalytics } from '@/features/responses/analytics';
import { buildResponsesCsv } from '@/features/responses/export-csv';
import { redactTextAnswers } from '@/features/responses/redaction';
import { parseNpsScore, validateSurveyAnswers } from '@/features/responses/validation';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import { getEligibleConditionSources, getVisibleQuestionBlocks, isBlockVisible } from '@/features/survey-schema/logic';
import { surveyBlockSchema, type SurveyBlock, type VisibilityCondition } from '@/features/survey-schema/schema';

function survey(...blocks: SurveyBlock[]) {
  return { ...createEmptySurvey({ id: 'demo' }), blocks };
}

function response(answers: SurveyResponseRecord['answers']): SurveyResponseRecord {
  return { id: crypto.randomUUID(), surveyId: 'demo', version: 1, submittedAt: '2026-01-01', answers };
}

const options = [{ id: 'a', text: '是' }, { id: 'b', text: '否' }];
const choice = { id: 'source', type: 'singleChoice' as const, label: '参加', options };
const date = { id: 'date', type: 'date', label: '日期' } as const;
const number = { id: 'number', type: 'number', label: '温度', min: -5, max: 20, unit: '℃' } as const;
const nps = { id: 'nps', type: 'nps', label: '推荐意愿' } as const;
const condition: VisibilityCondition = { blockId: 'source', operator: 'equals', value: '是' };

describe('branching questions', () => {
  it('skips hidden mandatory answers and strips stale values through multiple levels', () => {
    const followUp = { ...nps, visibleWhen: condition, required: true };
    const detail = {
      ...date, required: true,
      visibleWhen: { ...condition, blockId: 'nps', value: '0' }
    };
    const document = survey({ type: 'paragraph', id: 'intro', content: '说明' }, choice, followUp, detail);
    const stale = { source: '否', nps: '0', date: 'invalid' };
    expect(isBlockVisible(detail, stale, document)).toBe(false);
    expect(getVisibleQuestionBlocks(document, stale)).toEqual([choice]);
    expect(validateSurveyAnswers(document, stale)).toEqual({ ok: true, answers: { source: '否' } });
    expect(validateSurveyAnswers(document, { source: '是' }).ok).toBe(false);
    expect(validateSurveyAnswers(document, { source: '是', nps: '0' }).ok).toBe(false);
    const answers = { source: '是', nps: '0', date: '2024-02-29' };
    expect(validateSurveyAnswers(document, answers)).toEqual({ ok: true, answers });
    expect(getVisibleQuestionBlocks(document, answers)).toEqual([choice, followUp, detail]);
  });

  it('ignores missing, self and forward references after a reorder', () => {
    for (const blockId of ['deleted', 'date', 'source']) {
      const target = { ...date, visibleWhen: { ...condition, blockId } };
      expect(isBlockVisible(target, {}, survey(target, choice))).toBe(true);
    }
  });

  it('distinguishes substring matches, exact array membership and unanswered negative conditions', () => {
    function visible(operator: VisibilityCondition['operator'], value?: string | string[]) {
      const target = { ...date, visibleWhen: { ...condition, operator } };
      return isBlockVisible(target, { source: value }, survey(choice, target));
    }
    expect(visible('equals', ['是', '否'])).toBe(true);
    expect(visible('equals', '是的')).toBe(false);
    expect(visible('includes', '是的')).toBe(true);
    expect(visible('includes', ['是的'])).toBe(false);
    expect(visible('includes', ['是'])).toBe(true);
    for (const answer of [undefined, '', ' ', [], ['是']]) expect(visible('notEquals', answer)).toBe(false);
    expect(visible('notEquals', ['否'])).toBe(true);
    expect(visible('notEquals', '否')).toBe(true);
  });

  it('only offers earlier discrete choices and scores as sources', () => {
    const document = survey(
      choice, date, number, { ...choice, id: 'multi', type: 'multiChoice' },
      { ...choice, id: 'select', type: 'select' }, { id: 'stars', type: 'rating', label: '评分', maxRating: 3 },
      nps, { id: 'target', type: 'input', label: '建议' }, { ...nps, id: 'later' }
    );
    const sources = getEligibleConditionSources(document, 'target');
    expect(sources.map(({ block }) => block.id)).toEqual(['source', 'multi', 'select', 'stars', 'nps']);
    expect(sources.map(({ values }) => values)).toEqual([
      ['是', '否'], ['是', '否'], ['是', '否'], ['1', '2', '3'], Array.from({ length: 11 }, (_, i) => String(i))
    ]);
    expect(getEligibleConditionSources(document, 'missing')).toEqual([]);
  });
});

describe('date, number and recommendation scores', () => {
  it('uses the published schema, finite bounds and default NPS labels', () => {
    expect(blockDefinitions.nps.create('nps')).toMatchObject({ minLabel: '完全不愿意', maxLabel: '非常愿意' });
    expect(surveyBlockSchema.parse(number)).toEqual(number);
    for (const invalid of [{ ...date, placeholder: 5 }, { ...number, min: Infinity }, { ...nps, minLabel: 1 }]) {
      expect(surveyBlockSchema.safeParse(invalid).success).toBe(false);
    }
    for (const block of [date, number, nps]) {
      expect(validateSurveyAnswers(survey({ ...block, required: true }), {}).ok).toBe(false);
      expect(validateSurveyAnswers(survey(block), { [block.id]: '' })).toEqual({ ok: true, answers: {} });
    }
  });

  it('rejects impossible dates, malformed or out-of-range numbers and noncanonical scores', () => {
    const document = survey(date, number, nps);
    for (const value of ['2023-02-29', '2024-04-31', '2024-1-01', '2024-13-01', '0000-01-01', ['2024-02-29']]) {
      expect(validateSurveyAnswers(document, { date: value }).ok).toBe(false);
    }
    for (const value of ['-5.1', '20.01', 'NaN', 'Infinity', '0x10', ' ', '1e400', ['1'], 1]) {
      expect(validateSurveyAnswers(document, { number: value }).ok).toBe(false);
    }
    for (const value of ['-1', '11', '00', '1.0', ' 9', '1e0', ['0'], 0]) {
      expect(parseNpsScore(value)).toBeNull();
      expect(validateSurveyAnswers(document, { nps: value }).ok).toBe(false);
    }
    for (const value of ['-5', '0', '2.25', '20']) {
      const answers = { date: '2024-02-29', number: value, nps: '10' };
      expect(validateSurveyAnswers(document, answers)).toEqual({ ok: true, answers });
    }
  });

  it('counts only valid dates and numbers and keeps structured answers in public CSV', () => {
    const document = survey(date, number, nps, { id: 'text', type: 'textarea', label: '备注' });
    const first = response({ date: '2024-02-29', number: '-2.5', nps: '0', text: '私密内容' });
    const responses = [first, response({ number: '0' }), response({ number: '21', date: '2024-02-31' })];
    const analytics = buildSurveyResponseAnalytics(document, responses);
    expect(analytics.questions[0]).toMatchObject({ type: 'date', answers: ['2024-02-29'], answerCount: 1, emptyCount: 2 });
    expect(analytics.questions[1]).toMatchObject({
      type: 'number', values: [-2.5, 0], min: -2.5, max: 0, average: -1.25, answeredCount: 2, emptyCount: 1
    });
    expect(redactTextAnswers(document, [first])[0].answers).toEqual({ date: '2024-02-29', number: '-2.5', nps: '0' });
    expect(buildResponsesCsv(document, [first], { hideTextAnswers: true })).toContain('2024-02-29,-2.5,0,（已隐藏）');
    const insight = buildBuiltinSurveyInsights(document, analytics);
    expect(insight.summary).toContain('均值为 -1.25');
    expect(insight.summary).toContain('NPS 得分为 -100');
    expect(insight.keyFindings[0]).toContain('有效日期');
  });

  it('calculates NPS from raw counts including 0, 6, 7, 8, 9 and 10', () => {
    const responses = ['0', '6', '7', '8', '9', '10', '10', '11', ''].map((nps) => response({ nps }));
    const [stats] = buildSurveyResponseAnalytics(survey(nps), responses).questions;
    expect(stats).toMatchObject({
      type: 'nps', npsScore: 14, answeredCount: 7, emptyCount: 2, average: 50 / 7,
      detractors: { count: 2, percentage: 29 }, passives: { count: 2, percentage: 29 },
      promoters: { count: 3, percentage: 43 }
    });
    if (stats.type !== 'nps') throw new Error('缺少 NPS 统计');
    expect(stats.distribution).toHaveLength(11);
    expect(stats.distribution[0]).toEqual({ score: 0, count: 1, percentage: 14 });
    expect(stats.distribution[10]).toEqual({ score: 10, count: 2, percentage: 29 });
    const rounding = ['0', '7', '7', '7', '7', '9', '10'].map((nps) => response({ nps }));
    expect(buildSurveyResponseAnalytics(survey(nps), rounding).questions[0]).toMatchObject({
      npsScore: 14, promoters: { percentage: 29 }, detractors: { percentage: 14 }
    });
    const empty = buildSurveyResponseAnalytics(survey(number, nps), [response({})]).questions;
    expect(empty[0]).toMatchObject({ min: null, max: null, average: null, values: [] });
    expect(empty[1]).toMatchObject({ npsScore: null, average: null, promoters: { count: 0, percentage: 0 } });
  });
});

describe('AI condition references', () => {
  it('resolves temporary ids and unique labels and clears a condition with null', () => {
    const tool = createToolCallInterpreter(survey(choice));
    const add = (args: object) => tool.interpret({ name: 'add_block', args });
    expect(add({ ...nps, minLabel: '不会', maxLabel: '一定', visibleWhen: { ...condition, blockId: '参加' } }).ok).toBe(true);
    expect(add({ ...number, visibleWhen: { ...condition, blockId: 'nps', value: '0' } }).ok).toBe(true);
    expect(add({ ...date, placeholder: '选择日期' }).ok).toBe(true);
    const [, score, amount, day] = tool.document.blocks;
    expect(score).toMatchObject({ type: 'nps', minLabel: '不会', maxLabel: '一定', visibleWhen: condition });
    expect(amount).toMatchObject({ type: 'number', min: -5, max: 20, unit: '℃', visibleWhen: { blockId: score.id } });
    expect(day).toMatchObject({ type: 'date', placeholder: '选择日期' });
    const update = (args: object) => tool.interpret({ name: 'update_block', args });
    expect(update({ blockId: 'number', visibleWhen: null, min: 0, max: 30, unit: '度' }).ok).toBe(true);
    expect(tool.document.blocks[2]).not.toHaveProperty('visibleWhen');
    expect(tool.document.blocks[2]).toMatchObject({ min: 0, max: 30, unit: '度' });
    expect(update({ blockId: 'date', visibleWhen: { ...condition, blockId: '推荐意愿', value: '10' } }).ok).toBe(true);
    expect(tool.document.blocks[3]).toMatchObject({ visibleWhen: { blockId: score.id } });
    expect(update({ blockId: 'date', visibleWhen: { ...condition, blockId: 'missing' } }).ok).toBe(false);
    expect(update({ blockId: 'source', visibleWhen: { ...condition, blockId: 'nps' } }).ok).toBe(false);
    expect(add({ ...date, position: 'start', visibleWhen: condition }).ok).toBe(false);
    const references = [{ id: score.id, label: '推荐意愿' }, { id: amount.id, label: '温度' }];
    const input = JSON.parse(buildToolUserPrompt('调整这两题', tool.document, undefined, references));
    expect(input.referencedBlocks).toEqual(references);
    expect(input.instruction).toBe('调整这两题');
  });
});
