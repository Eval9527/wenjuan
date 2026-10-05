import { describe, expect, it } from 'vitest';
import {
  applyOperation,
  applyOperations,
  applySelectedOperations,
  diffSurveyDocuments,
  type SurveyOperation
} from '@/features/editor-core/operations';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import { surveyDocumentSchema, type SurveyBlock, type SurveyDocument } from '@/features/survey-schema/schema';

function input(id: string, label = id): SurveyBlock {
  return { id, type: 'input', label };
}

function documentWith(blocks: SurveyBlock[], overrides: Partial<SurveyDocument> = {}): SurveyDocument {
  return { ...createEmptySurvey({ id: 'demo' }), blocks, ...overrides };
}

function ids(document: SurveyDocument) {
  return document.blocks.map((block) => block.id);
}

function mustApply(document: SurveyDocument, operations: SurveyOperation[]) {
  const result = applyOperations(document, operations);
  if (!result.ok) {
    throw new Error(`operation ${result.failedIndex} failed: ${result.error}`);
  }
  return result.document;
}

describe('applyOperation', () => {
  const base = documentWith([input('a'), input('b'), input('c')]);

  it('adds a block at the end, at the start, or after another block', () => {
    expect(ids(mustApply(base, [{ type: 'addBlock', block: input('x') }]))).toEqual(['a', 'b', 'c', 'x']);
    expect(ids(mustApply(base, [{ type: 'addBlock', block: input('x'), afterBlockId: null }]))).toEqual(['x', 'a', 'b', 'c']);
    expect(ids(mustApply(base, [{ type: 'addBlock', block: input('x'), afterBlockId: 'a' }]))).toEqual(['a', 'x', 'b', 'c']);
  });

  it('moves and removes blocks', () => {
    expect(ids(mustApply(base, [{ type: 'moveBlock', blockId: 'a', afterBlockId: 'c' }]))).toEqual(['b', 'c', 'a']);
    expect(ids(mustApply(base, [{ type: 'moveBlock', blockId: 'c', afterBlockId: null }]))).toEqual(['c', 'a', 'b']);
    expect(ids(mustApply(base, [{ type: 'removeBlock', blockId: 'b' }]))).toEqual(['a', 'c']);
  });

  it('returns the same document when a move changes nothing', () => {
    expect(mustApply(base, [{ type: 'moveBlock', blockId: 'b', afterBlockId: 'a' }])).toBe(base);
  });

  it('updates fields and removes optional ones with null', () => {
    const start = documentWith([{ id: 'a', type: 'input', label: '姓名', description: '说明', required: true }]);
    const next = mustApply(start, [
      { type: 'updateBlock', blockId: 'a', changes: { label: '昵称', description: null } }
    ]);

    expect(next.blocks[0]).toEqual({ id: 'a', type: 'input', label: '昵称', required: true });
    expect(start.blocks[0]).toMatchObject({ label: '姓名', description: '说明' });
  });

  it('updates survey level fields', () => {
    const next = mustApply(documentWith([], { description: '旧说明' }), [
      { type: 'updateSurvey', changes: { title: '新标题', description: null, submitLabel: '提交问卷' } }
    ]);

    expect(next).toMatchObject({ title: '新标题', settings: { submitLabel: '提交问卷' } });
    expect('description' in next).toBe(false);
  });

  it('lets a person clear text while editing', () => {
    expect(applyOperation(base, { type: 'updateBlock', blockId: 'a', changes: { label: '' } }).ok).toBe(true);
  });

  it.each<[string, SurveyOperation]>([
    ['a duplicate id', { type: 'addBlock', block: input('a') }],
    ['an unknown anchor', { type: 'addBlock', block: input('x'), afterBlockId: 'missing' }],
    ['removing a missing block', { type: 'removeBlock', blockId: 'missing' }],
    ['moving a block after itself', { type: 'moveBlock', blockId: 'a', afterBlockId: 'a' }],
    ['changing a block type', { type: 'updateBlock', blockId: 'a', changes: { type: 'title' } }],
    ['a field the block type does not have', { type: 'updateBlock', blockId: 'a', changes: { options: [] } }],
    ['a value of the wrong type', { type: 'updateBlock', blockId: 'a', changes: { required: 'yes' } }]
  ])('rejects %s', (_, operation) => {
    expect(applyOperation(base, operation).ok).toBe(false);
  });

  it('applies a batch atomically and reports the failing operation', () => {
    const result = applyOperations(base, [
      { type: 'removeBlock', blockId: 'a' },
      { type: 'removeBlock', blockId: 'a' }
    ]);

    expect(result).toMatchObject({ ok: false, failedIndex: 1 });
    expect(ids(base)).toEqual(['a', 'b', 'c']);
  });
});

describe('applySelectedOperations', () => {
  const base = documentWith([input('a'), input('b')]);
  const operations: SurveyOperation[] = [
    { type: 'addBlock', block: input('x'), afterBlockId: 'a' },
    { type: 'addBlock', block: input('y'), afterBlockId: 'x' },
    { type: 'removeBlock', blockId: 'b' }
  ];

  it('applies everything when every operation is selected', () => {
    const result = applySelectedOperations(base, operations, () => true);

    expect(result.statuses).toEqual(['applied', 'applied', 'applied']);
    expect(ids(result.document)).toEqual(['a', 'x', 'y']);
  });

  it('blocks operations that depended on a skipped one instead of failing the batch', () => {
    const result = applySelectedOperations(base, operations, (index) => index !== 0);

    expect(result.statuses).toEqual(['skipped', 'blocked', 'applied']);
    expect(result.applied).toEqual([operations[2]]);
    expect(ids(result.document)).toEqual(['a']);
  });
});

describe('diffSurveyDocuments', () => {
  it('describes a single reorder as a single move', () => {
    const current = documentWith([input('a'), input('b'), input('c'), input('d')]);
    const target = documentWith([input('b'), input('c'), input('d'), input('a')]);

    expect(diffSurveyDocuments(current, target)).toEqual([{ type: 'moveBlock', blockId: 'a', afterBlockId: 'd' }]);
  });

  it('reports only the fields that changed', () => {
    const current = documentWith([{ id: 'a', type: 'input', label: '姓名', placeholder: '请输入' }, input('b')]);
    const target = documentWith([{ id: 'a', type: 'input', label: '昵称' }, input('b')], { title: '新标题' });

    expect(diffSurveyDocuments(current, target)).toEqual([
      { type: 'updateSurvey', changes: { title: '新标题' } },
      { type: 'updateBlock', blockId: 'a', changes: { label: '昵称', placeholder: null } }
    ]);
  });

  it('replaces a block whose type changed', () => {
    const current = documentWith([input('a'), input('b')]);
    const target = documentWith([input('a'), { id: 'b', type: 'paragraph', content: '说明' }]);

    expect(diffSurveyDocuments(current, target)).toEqual([
      { type: 'removeBlock', blockId: 'b' },
      { type: 'addBlock', block: { id: 'b', type: 'paragraph', content: '说明' }, afterBlockId: 'a' }
    ]);
  });

  it('produces nothing for identical documents', () => {
    const document = documentWith([input('a')]);

    expect(diffSurveyDocuments(document, structuredClone(document))).toEqual([]);
  });

  it('always reproduces the target when its operations are applied', () => {
    let seed = 20261006;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const pool = Array.from({ length: 9 }, (_, index) => `b${index}`);
    const randomBlock = (id: string): SurveyBlock => {
      const label = `${id}-${Math.floor(random() * 3)}`;
      if (random() < 0.2) return { id, type: 'paragraph', content: label };
      if (random() < 0.4) {
        return { id, type: 'singleChoice', label, options: [{ id: `${id}-o`, text: label }] };
      }
      return { id, type: 'input', label, ...(random() < 0.5 ? { required: true } : {}) };
    };
    const randomDocument = () =>
      documentWith(
        pool
          .filter(() => random() < 0.6)
          .sort(() => random() - 0.5)
          .map(randomBlock),
        {
          title: `标题 ${Math.floor(random() * 3)}`,
          ...(random() < 0.5 ? { description: '说明' } : {})
        }
      );

    for (let round = 0; round < 500; round += 1) {
      const current = randomDocument();
      const target = randomDocument();
      const result = mustApply(current, diffSurveyDocuments(current, target));

      expect({ ...result, meta: target.meta }).toEqual(target);
      expect(surveyDocumentSchema.safeParse(result).success).toBe(true);
    }
  });
});
