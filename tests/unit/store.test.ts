import { describe, expect, it } from 'vitest';
import { createEditorStore } from '@/features/editor-core/store';

describe('editor store', () => {
  it('adds blocks, reorders them, and supports undo/redo', () => {
    const store = createEditorStore({ surveyId: 'demo' });

    store.getState().addBlock({ type: 'title' });
    store.getState().addBlock({ type: 'input' });

    const [firstBlock, secondBlock] = store.getState().survey.blocks;

    expect(firstBlock.type).toBe('title');
    expect(firstBlock).toMatchObject({
      type: 'title',
      align: 'center'
    });
    expect(secondBlock.type).toBe('input');

    store.getState().moveBlock(secondBlock.id, firstBlock.id);
    expect(store.getState().survey.blocks[0].type).toBe('input');

    store.getState().undo();
    expect(store.getState().survey.blocks[0].type).toBe('title');

    store.getState().redo();
    expect(store.getState().survey.blocks[0].type).toBe('input');
  });

  it('updates and removes a block while keeping selection in sync', () => {
    const store = createEditorStore({ surveyId: 'demo' });

    store.getState().addBlock({ type: 'singleChoice' });

    const block = store.getState().survey.blocks[0];
    expect(store.getState().selectedBlockId).toBe(block.id);

    store.getState().updateBlock(block.id, { label: '你对产品满意吗？' });
    expect(store.getState().survey.blocks[0]).toMatchObject({ label: '你对产品满意吗？' });

    store.getState().removeBlock(block.id);
    expect(store.getState().survey.blocks).toHaveLength(0);
    expect(store.getState().selectedBlockId).toBeNull();
  });

  it('keeps global survey title independent from title blocks', () => {
    const store = createEditorStore({ surveyId: 'demo' });

    store.getState().addBlock({ type: 'title' });

    const titleBlock = store.getState().survey.blocks[0];
    expect(titleBlock.type).toBe('title');

    store.getState().updateBlock(titleBlock.id, { label: '活动报名表' });
    expect(store.getState().survey.title).toBe('未命名问卷');
    expect(store.getState().survey.blocks[0]).toMatchObject({
      id: titleBlock.id,
      type: 'title',
      label: '活动报名表'
    });

    store.getState().updateSurveyTitle('线下活动报名表');
    expect(store.getState().survey.title).toBe('线下活动报名表');
    expect(store.getState().survey.blocks[0]).toMatchObject({
      id: titleBlock.id,
      type: 'title',
      label: '活动报名表'
    });
  });

  it('adds paragraph display blocks', () => {
    const store = createEditorStore({ surveyId: 'demo' });

    store.getState().addBlock({ type: 'paragraph' });

    expect(store.getState().survey.blocks[0]).toMatchObject({
      type: 'paragraph',
      content: '这是一段说明文字'
    });
  });

  it('inserts new blocks before a target block when requested', () => {
    const store = createEditorStore({ surveyId: 'demo' });

    store.getState().addBlock({ type: 'title' });
    store.getState().addBlock({ type: 'input' });

    const inputBlock = store.getState().survey.blocks[1];
    store.getState().addBlock({ type: 'singleChoice', beforeBlockId: inputBlock.id });

    expect(store.getState().survey.blocks.map((block) => block.type)).toEqual([
      'title',
      'singleChoice',
      'input'
    ]);
    expect(store.getState().selectedBlockId).toBe(store.getState().survey.blocks[1].id);
  });

  it('collapses a burst of typing in one field into a single undo step', () => {
    const store = createEditorStore({ surveyId: 'demo' });
    store.getState().addBlock({ type: 'input' });
    const blockId = store.getState().survey.blocks[0].id;

    for (const label of ['姓', '姓名', '姓名：']) {
      store.getState().updateBlock(blockId, { label });
    }
    store.getState().updateBlock(blockId, { description: '说明' });

    expect(store.getState().survey.blocks[0]).toMatchObject({ label: '姓名：', description: '说明' });

    store.getState().undo();
    expect(store.getState().survey.blocks[0]).toMatchObject({ label: '姓名：' });
    expect(store.getState().survey.blocks[0]).not.toHaveProperty('description');

    store.getState().undo();
    expect(store.getState().survey.blocks[0]).toMatchObject({ label: '填写题' });
  });

  it('applies an operation batch atomically as one undo step', () => {
    const store = createEditorStore({ surveyId: 'demo' });
    store.getState().addBlock({ type: 'input' });
    const blockId = store.getState().survey.blocks[0].id;
    const versionBefore = store.getState().survey.meta.version;

    const rejected = store.getState().dispatch([
      { type: 'updateSurvey', changes: { title: '不会生效' } },
      { type: 'removeBlock', blockId: 'missing' }
    ]);
    expect(rejected).toBe(false);
    expect(store.getState().survey.title).toBe('未命名问卷');
    expect(store.getState().survey.meta.version).toBe(versionBefore);

    const applied = store.getState().dispatch([
      { type: 'updateSurvey', changes: { title: '活动报名表' } },
      { type: 'addBlock', block: { id: 'new-1', type: 'paragraph', content: '说明' }, afterBlockId: null },
      { type: 'removeBlock', blockId }
    ]);
    expect(applied).toBe(true);
    expect(store.getState().survey.blocks.map((block) => block.id)).toEqual(['new-1']);
    expect(store.getState().survey.meta.version).toBe(versionBefore + 1);

    store.getState().undo();
    expect(store.getState().survey.title).toBe('未命名问卷');
    expect(store.getState().survey.blocks.map((block) => block.id)).toEqual([blockId]);
  });

  it('clears an optional field when a patch sets it to undefined', () => {
    const store = createEditorStore({ surveyId: 'demo' });
    store.getState().addBlock({ type: 'input' });
    const blockId = store.getState().survey.blocks[0].id;

    store.getState().updateBlock(blockId, { description: '说明' });
    store.getState().updateBlock(blockId, { description: undefined });

    expect(store.getState().survey.blocks[0]).not.toHaveProperty('description');
  });

  it('applies only the reviewed operations of an AI change set', () => {
    const store = createEditorStore({ surveyId: 'demo' });
    store.getState().addBlock({ type: 'input' });
    const survey = store.getState().survey;
    const blockId = survey.blocks[0].id;
    const changeSet = {
      id: 'change-1',
      basedOnVersion: survey.meta.version,
      userIntent: '调整问卷',
      summary: '两条修改',
      operations: [
        { type: 'removeBlock' as const, blockId },
        { type: 'updateSurvey' as const, changes: { title: '活动报名表' } }
      ],
      nextDocument: { ...survey, title: '活动报名表', blocks: [] }
    };

    store.getState().setPendingChangeSet(changeSet);
    store.getState().applyPendingChangeSet([1]);

    expect(store.getState().survey.title).toBe('活动报名表');
    expect(store.getState().survey.blocks).toHaveLength(1);
    expect(store.getState().pendingChangeSet).toBeNull();

    store.getState().undo();
    expect(store.getState().survey.title).toBe('未命名问卷');
  });
});
