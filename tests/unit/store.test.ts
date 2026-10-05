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
});
