import { describe, expect, it } from 'vitest';
import { buildToolSystemPrompt, buildToolUserPrompt, createToolCallInterpreter, surveyToolDefinitions } from '@/features/ai-assistant/tools';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import type { SurveyDocument } from '@/features/survey-schema/schema';

function baseDocument(): SurveyDocument {
  return {
    ...createEmptySurvey({ id: 'demo' }),
    blocks: [
      { id: 'title-1', type: 'title', label: '活动报名表', level: 1 },
      { id: 'name', type: 'input', label: '姓名', placeholder: '请输入姓名' },
      {
        id: 'session',
        type: 'singleChoice',
        label: '参与场次',
        options: [
          { id: 'o1', text: '上午场' },
          { id: 'o2', text: '下午场' }
        ]
      }
    ]
  };
}

describe('document-aware editing hints', () => {
  it('keeps valid references in selection order alongside focus and ignores stale ids', () => {
    const document = baseDocument();
    const references = [{ id: 'session', label: '参与场次' }, { id: 'name', label: '姓名' }];
    const deleted = { id: 'missing', label: '旧题' };
    const prompt = '把这两题设为必填';
    expect(JSON.parse(buildToolUserPrompt(prompt, document, 'name', [...references, deleted]))).toMatchObject({
      instruction: prompt, focusedBlockId: 'name', referencedBlocks: references
    });
    expect(buildToolUserPrompt(prompt, document, undefined, [deleted])).toBe(buildToolUserPrompt(prompt, document));
    expect(buildToolSystemPrompt()).toContain('referencedBlocks');
  });

  it('keeps a valid focus separate from the instruction and avoids conflicting text-based anchors', () => {
    const document = baseDocument();
    const prompt = '润色这一题的标题';
    const input = JSON.parse(buildToolUserPrompt(prompt, document, 'name'));
    expect(input.instruction).toBe(prompt);
    expect(input.focusedBlockId).toBe('name');
    expect(input.hints).toBeUndefined();
    expect(buildToolSystemPrompt()).toContain('focusedBlockId');
  });

  it('ignores empty or deleted focus ids without changing the ordinary prompt', () => {
    const document = baseDocument();
    const prompt = '给参与场次增加一个选项';
    const original = buildToolUserPrompt(prompt, document);
    expect(JSON.parse(original)).not.toHaveProperty('focusedBlockId');
    expect(buildToolUserPrompt(prompt, document, 'block-deleted')).toBe(original);
    expect(buildToolUserPrompt(prompt, document, '   ')).toBe(original);
  });

  it('uses actual block ids for anchors and only recommends a single swap for adjacent blocks', () => {
    const hints = (instruction: string) => JSON.parse(buildToolUserPrompt(instruction, baseDocument())).hints;
    expect(hints('把最后一题移到标题后面，删除说明段落（如果有）')).toEqual([
      expect.stringContaining('afterBlockId=title-1'),
      expect.stringContaining('blockId=session'),
      expect.stringContaining('没有任何说明段落')
    ]);
    expect(hints('交换参与场次和姓名')).toEqual([expect.stringContaining('blockId=name，afterBlockId=session')]);
    expect(hints('交换活动报名表和参与场次')).toBeUndefined();
  });

  it('distinguishes appending an option from adding a new question after a choice block', () => {
    const edit = JSON.parse(buildToolUserPrompt('给参与场次增加一个选项“晚场”', baseDocument()));
    const add = JSON.parse(buildToolUserPrompt('在参与场次之后加一道单选题，选项是有、无', baseDocument()));
    expect(edit.hints).toEqual([expect.stringContaining('blockId=session')]);
    expect(add.hints).toBeUndefined();
  });
});

describe('tool call interpreter', () => {
  it('turns a batch of tool calls into operations on a working document', () => {
    const interpreter = createToolCallInterpreter(baseDocument());
    const results = [
      interpreter.interpret({ name: 'update_survey', args: { title: '线下活动报名' } }),
      interpreter.interpret({ name: 'update_block', args: { blockId: 'name', required: true, placeholder: '' } }),
      interpreter.interpret({
        name: 'add_block',
        args: { id: 'tmp-phone', type: 'input', label: '手机号', afterBlockId: 'name' }
      }),
      interpreter.interpret({
        name: 'add_block',
        args: { type: 'multiChoice', label: '感兴趣的主题', options: ['设计', '工程'], afterBlockId: 'tmp-phone' }
      }),
      interpreter.interpret({ name: 'move_block', args: { blockId: 'session', position: 'start' } }),
      interpreter.interpret({ name: 'remove_block', args: { blockId: 'title-1' } })
    ];

    expect(results.every((result) => result.ok)).toBe(true);
    expect(interpreter.operations.map((operation) => operation.type)).toEqual([
      'updateSurvey',
      'updateBlock',
      'addBlock',
      'addBlock',
      'moveBlock',
      'removeBlock'
    ]);
    expect(interpreter.document.title).toBe('线下活动报名');
    expect(interpreter.document.blocks.map((block) => ('label' in block ? block.label : ''))).toEqual([
      '参与场次',
      '姓名',
      '手机号',
      '感兴趣的主题'
    ]);
    expect(interpreter.document.blocks[1]).toEqual({ id: 'name', type: 'input', label: '姓名', required: true });
  });

  it('keeps the ids of options whose text is unchanged', () => {
    const interpreter = createToolCallInterpreter(baseDocument());
    interpreter.interpret({
      name: 'update_block',
      args: { blockId: 'session', options: ['下午场', '晚场', '上午场'] }
    });

    const block = interpreter.document.blocks[2];
    expect(block.type === 'singleChoice' && block.options.map((option) => option.text)).toEqual(['下午场', '晚场', '上午场']);
    expect(block.type === 'singleChoice' && [block.options[0].id, block.options[2].id]).toEqual(['o2', 'o1']);
  });

  it('resolves an explicit neighbour even when the model repeats its field name as position', () => {
    const interpreter = createToolCallInterpreter(baseDocument());
    expect(interpreter.interpret({
      name: 'add_block',
      args: { type: 'rating', label: '评分', position: 'beforeBlockId', beforeBlockId: 'session' }
    }).ok).toBe(true);
    expect(interpreter.document.blocks[2]).toMatchObject({ type: 'rating', label: '评分' });
    expect(interpreter.interpret({
      name: 'move_block',
      args: { blockId: 'session', position: 'afterBlockId' }
    }).ok).toBe(false);
    expect(interpreter.operations).toHaveLength(1);
  });

  it.each([
    ['an unknown tool', { name: 'drop_everything', args: {} }],
    ['malformed arguments', { name: 'add_block', args: undefined }],
    ['a block that does not exist', { name: 'remove_block', args: { blockId: 'ghost' } }],
    ['an anchor that does not exist', { name: 'add_block', args: { type: 'input', label: 'x', afterBlockId: 'ghost' } }],
    ['a choice question without options', { name: 'add_block', args: { type: 'singleChoice', label: '性别' } }],
    ['a field the block type does not have', { name: 'update_block', args: { blockId: 'name', options: ['a'] } }],
    ['an empty label', { name: 'update_block', args: { blockId: 'name', label: '  ' } }],
    ['a call that changes nothing', { name: 'update_block', args: { blockId: 'name', label: '姓名' } }]
  ])('rejects %s and leaves the document untouched', (_, call) => {
    const document = baseDocument();
    const interpreter = createToolCallInterpreter(document);

    expect(interpreter.interpret(call).ok).toBe(false);
    expect(interpreter.document).toBe(document);
    expect(interpreter.operations).toEqual([]);
  });

  it('continues with later calls after rejecting one', () => {
    const interpreter = createToolCallInterpreter(baseDocument());

    expect(interpreter.interpret({ name: 'remove_block', args: { blockId: 'ghost' } }).ok).toBe(false);
    expect(interpreter.interpret({ name: 'remove_block', args: { blockId: 'name' } }).ok).toBe(true);
    expect(interpreter.document.blocks).toHaveLength(2);
  });

  it('accepts a block referenced by its visible text and positions relative to a following block', () => {
    const interpreter = createToolCallInterpreter(baseDocument());

    expect(interpreter.interpret({ name: 'add_block', args: { type: 'input', label: '公司', afterBlockId: '姓名' } }).ok).toBe(true);
    expect(interpreter.interpret({ name: 'add_block', args: { type: 'input', label: '职位', afterBlockId: '公司' } }).ok).toBe(true);
    expect(
      interpreter.interpret({ name: 'move_block', args: { blockId: 'session', beforeBlockId: 'name', position: 'end' } }).ok
    ).toBe(true);
    expect(interpreter.document.blocks.map((block) => ('label' in block ? block.label : ''))).toEqual([
      '活动报名表',
      '参与场次',
      '姓名',
      '公司',
      '职位'
    ]);
  });

  it('places a new block after the previous new block when the model invents an undeclared handle', () => {
    const interpreter = createToolCallInterpreter(baseDocument());

    interpreter.interpret({ name: 'add_block', args: { type: 'input', label: '公司', afterBlockId: 'name' } });
    const second = interpreter.interpret({ name: 'add_block', args: { type: 'input', label: '职位', afterBlockId: 'company' } });

    expect(second.ok).toBe(true);
    expect(interpreter.document.blocks.map((block) => ('label' in block ? block.label : ''))).toEqual([
      '活动报名表',
      '姓名',
      '公司',
      '职位',
      '参与场次'
    ]);
    expect(interpreter.interpret({ name: 'move_block', args: { blockId: 'session', afterBlockId: 'company' } }).ok).toBe(false);
    expect(interpreter.interpret({ name: 'remove_block', args: { blockId: 'company' } }).ok).toBe(false);
  });

  it('accepts null values for optional fields emitted by OpenAI-compatible models', () => {
    const interpreter = createToolCallInterpreter(baseDocument());

    const added = interpreter.interpret({
      name: 'add_block',
      args: {
        id: null,
        type: 'input',
        label: '联系方式',
        description: null,
        placeholder: null,
        required: null,
        options: null,
        position: null,
        beforeBlockId: null,
        afterBlockId: 'name'
      }
    });
    const updated = interpreter.interpret({
      name: 'update_survey',
      args: { title: '新版活动报名表', description: null, submitText: null }
    });

    expect(added.ok).toBe(true);
    expect(updated.ok).toBe(true);
    expect(interpreter.document.title).toBe('新版活动报名表');
    expect(interpreter.document.blocks.map((block) => ('label' in block ? block.label : ''))).toContain('联系方式');
  });

  it('declares every tool with an object parameter schema', () => {
    expect(surveyToolDefinitions.map((tool) => tool.name)).toEqual([
      'update_block',
      'add_block',
      'move_block',
      'remove_block',
      'update_survey'
    ]);
    expect(surveyToolDefinitions.every((tool) => tool.parameters.type === 'object')).toBe(true);
  });
});
