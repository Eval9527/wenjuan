import { describe, expect, it } from 'vitest';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import { blockTypes, createDefaultBlock, isQuestionBlock } from '@/features/block-library/definitions';
import { surveyDocumentSchema, visibilityConditionSchema } from '@/features/survey-schema/schema';

describe('survey schema', () => {
  it('preserves visibility on every question and strips it from display blocks', () => {
    const visibleWhen = { blockId: 'source', operator: 'includes', value: '测试' };
    const blocks = blockTypes.map((type) => ({ ...createDefaultBlock(type), visibleWhen }));
    const survey = surveyDocumentSchema.parse({ ...createEmptySurvey({ id: 'demo' }), blocks });
    expect(survey.blocks).toHaveLength(11);
    for (const block of survey.blocks) {
      if (isQuestionBlock(block)) expect(block.visibleWhen).toEqual(visibleWhen);
      else expect(block).not.toHaveProperty('visibleWhen');
    }
    for (const invalid of [{ blockId: '' }, { operator: 'unknown' }, { value: '' }, { value: 1 }]) {
      expect(visibilityConditionSchema.safeParse({ ...visibleWhen, ...invalid }).success).toBe(false);
    }
  });

  it('accepts a minimal survey document', () => {
    const survey = createEmptySurvey({ id: 'demo' });

    expect(() => surveyDocumentSchema.parse(survey)).not.toThrow();
  });

  it('rejects a single choice block without options', () => {
    expect(() =>
      surveyDocumentSchema.parse({
        id: 'demo',
        title: 'Demo',
        blocks: [
          {
            id: 'b1',
            type: 'singleChoice',
            label: '满意度',
            options: []
          }
        ],
        settings: { submitLabel: '提交' },
        meta: {
          version: 1,
          createdAt: '2026-04-13T00:00:00.000Z',
          updatedAt: '2026-04-13T00:00:00.000Z'
        }
      })
    ).toThrow();
  });

  it('accepts paragraph blocks and migrates legacy p-level title blocks', () => {
    const parsed = surveyDocumentSchema.parse({
      id: 'demo',
      title: 'Demo',
      blocks: [
        {
          id: 'b1',
          type: 'paragraph',
          content: '第一段说明\n\n第二段说明',
          align: 'left'
        },
        {
          id: 'legacy-p',
          type: 'title',
          label: '旧正文',
          level: 'p',
          align: 'center'
        }
      ],
      settings: { submitLabel: '提交' },
      meta: {
        version: 1,
        createdAt: '2026-04-13T00:00:00.000Z',
        updatedAt: '2026-04-13T00:00:00.000Z'
      }
    });

    expect(parsed.blocks).toEqual([
      {
        id: 'b1',
        type: 'paragraph',
        content: '第一段说明\n\n第二段说明',
        align: 'left'
      },
      {
        id: 'legacy-p',
        type: 'paragraph',
        content: '旧正文',
        align: 'center'
      }
    ]);
  });
});
