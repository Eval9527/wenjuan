import { describe, expect, it } from 'vitest';
import { MAX_INPUT_ANSWER_LENGTH, validateSurveyAnswers } from '@/features/responses/validation';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import type { SurveyDocument } from '@/features/survey-schema/schema';

const document: SurveyDocument = {
  ...createEmptySurvey({ id: 'demo' }),
  blocks: [
    { id: 'title-1', type: 'title', label: '活动报名表', level: 1 },
    { id: 'name', type: 'input', label: '姓名', required: true },
    { id: 'note', type: 'input', label: '备注' },
    {
      id: 'session',
      type: 'singleChoice',
      label: '参与场次',
      required: true,
      options: [
        { id: 'o1', text: '上午场' },
        { id: 'o2', text: '下午场' }
      ]
    },
    {
      id: 'topics',
      type: 'multiChoice',
      label: '感兴趣的主题',
      required: true,
      options: [
        { id: 'o3', text: '设计' },
        { id: 'o4', text: '工程' }
      ]
    }
  ]
};

const validAnswers = { name: ' 小明 ', session: '上午场', topics: '设计' };

describe('validateSurveyAnswers', () => {
  it('normalizes a valid submission against the published document', () => {
    expect(validateSurveyAnswers(document, { ...validAnswers, note: '  ' })).toEqual({
      ok: true,
      answers: { name: '小明', session: '上午场', topics: ['设计'] }
    });
  });

  it('deduplicates multi choice selections', () => {
    const result = validateSurveyAnswers(document, { ...validAnswers, topics: ['工程', '设计', '工程'] });

    expect(result).toMatchObject({ ok: true, answers: { topics: ['工程', '设计'] } });
  });

  it.each([
    ['non-object payloads', ['a']],
    ['unknown question ids', { ...validAnswers, extra: 'x' }],
    ['answers to non-question blocks', { ...validAnswers, 'title-1': 'x' }],
    ['missing required input', { ...validAnswers, name: '   ' }],
    ['missing required single choice', { name: '小明', topics: '设计' }],
    ['missing required multi choice', { name: '小明', session: '上午场', topics: [] }],
    ['options outside the published snapshot', { ...validAnswers, session: '晚场' }],
    ['multiple values for a single choice', { ...validAnswers, session: ['上午场', '下午场'] }],
    ['non-string values', { ...validAnswers, name: { nested: true } }],
    ['overlong text answers', { ...validAnswers, note: 'x'.repeat(MAX_INPUT_ANSWER_LENGTH + 1) }]
  ])('rejects %s', (_, answers) => {
    expect(validateSurveyAnswers(document, answers).ok).toBe(false);
  });
});
