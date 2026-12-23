import { describe, expect, it } from 'vitest';
import { buildResponsesCsv } from '@/features/responses/export-csv';
import type { SurveyResponseRecord } from '@/features/persistence/contracts';
import type { SurveyDocument } from '@/features/survey-schema/schema';

const sampleDocument: SurveyDocument = {
  id: 'survey-1',
  title: '产品反馈',
  blocks: [
    { id: 't1', type: 'title', label: '欢迎参与', level: 1 },
    { id: 'p1', type: 'paragraph', content: '请如实填写' },
    { id: 'q-name', type: 'input', label: '姓名', placeholder: '请输入姓名' },
    {
      id: 'q-score',
      type: 'singleChoice',
      label: '满意度',
      options: [
        { id: 'o1', text: '满意' },
        { id: 'o2', text: '一般' }
      ]
    },
    {
      id: 'q-tags',
      type: 'multiChoice',
      label: '关注方向, "多选"',
      options: [
        { id: 'm1', text: '性能' },
        { id: 'm2', text: '界面' }
      ]
    },
    { id: 'q-note', type: 'input', label: '补充说明' }
  ],
  settings: { submitLabel: '提交' },
  meta: {
    version: 1,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z'
  }
};

const sampleResponses: SurveyResponseRecord[] = [
  {
    id: 'r1',
    surveyId: 'survey-1',
    version: 1,
    submittedAt: '2026-04-02T10:00:00.000Z',
    answers: {
      'q-name': '张三, "小张"',
      'q-score': '满意',
      'q-tags': ['性能', '界面'],
      'q-note': '第一行\n第二行'
    }
  },
  {
    id: 'r2',
    surveyId: 'survey-1',
    version: 1,
    submittedAt: '2026-04-02T11:00:00.000Z',
    answers: {
      'q-name': '=SUM(A1:A2)',
      'q-score': '-42',
      'q-tags': ['@admin', '+86', '-危险文本'],
      'q-note': '+12.5'
    }
  }
];

describe('buildResponsesCsv', () => {
  it('prepends UTF-8 BOM, omits non-question blocks, joins arrays, and escapes RFC 4180 fields', () => {
    const csv = buildResponsesCsv(sampleDocument, [sampleResponses[0]]);

    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe('提交时间,姓名,满意度,"关注方向, ""多选""",补充说明');
    expect(lines[1]).toBe('2026-04-02T10:00:00.000Z,"张三, ""小张""",满意,性能、界面,"第一行\n第二行"');
  });

  it('guards against CSV formula injection without corrupting pure numbers', () => {
    const csv = buildResponsesCsv(sampleDocument, [sampleResponses[1]]);
    const lines = csv.slice(1).split('\r\n');

    expect(lines[1]).toBe('2026-04-02T11:00:00.000Z,\'=SUM(A1:A2),-42,\'@admin、+86、-危险文本,+12.5');
  });

  it('redacts text answers when hideTextAnswers is true', () => {
    const csv = buildResponsesCsv(sampleDocument, [sampleResponses[0]], { hideTextAnswers: true });
    const lines = csv.slice(1).split('\r\n');

    expect(lines[1]).toBe('2026-04-02T10:00:00.000Z,（已隐藏）,满意,性能、界面,（已隐藏）');
  });

  it('outputs empty cells for unanswered questions and redacts empty text answers when hidden', () => {
    const emptyResponse: SurveyResponseRecord = {
      id: 'r3',
      surveyId: 'survey-1',
      version: 1,
      submittedAt: '2026-04-02T12:00:00.000Z',
      answers: {}
    };

    const visibleCsv = buildResponsesCsv(sampleDocument, [emptyResponse]);
    expect(visibleCsv.slice(1).split('\r\n')[1]).toBe('2026-04-02T12:00:00.000Z,,,,');

    const redactedCsv = buildResponsesCsv(sampleDocument, [emptyResponse], { hideTextAnswers: true });
    expect(redactedCsv.slice(1).split('\r\n')[1]).toBe('2026-04-02T12:00:00.000Z,（已隐藏）,,,（已隐藏）');
  });
});
