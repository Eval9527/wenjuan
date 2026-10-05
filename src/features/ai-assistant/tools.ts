import { z } from 'zod';
import { applyOperation, type SurveyOperation } from '@/features/editor-core/operations';
import { surveyDocumentSchema, type ChoiceOption, type SurveyBlock, type SurveyDocument } from '@/features/survey-schema/schema';

// The model edits a survey by calling these tools. Each call maps onto one editor
// operation, so the model works with the same vocabulary as a person in the editor.
export type ToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type ToolCall = {
  name: string;
  args: unknown;
};

export type ToolCallResult =
  | { ok: true; operation: SurveyOperation }
  | { ok: false; error: string };

const BLOCK_TYPES = ['title', 'paragraph', 'input', 'singleChoice', 'multiChoice'] as const;

const fieldProperties = {
  label: { type: 'string', description: '题目标题；title 类型为标题文字。' },
  content: { type: 'string', description: '仅 paragraph：段落正文。' },
  level: { type: 'integer', description: '仅 title：标题层级，1、2 或 3。' },
  align: { type: 'string', enum: ['left', 'center', 'right'], description: '仅 title / paragraph：对齐方式。' },
  description: { type: 'string', description: '题目补充说明；传空字符串表示清除。' },
  required: { type: 'boolean', description: '是否必填（input / singleChoice / multiChoice）。' },
  placeholder: { type: 'string', description: '仅 input：占位提示；传空字符串表示清除。' },
  options: {
    type: 'array',
    items: { type: 'string' },
    description: '仅 singleChoice / multiChoice：完整的选项文字列表，会整体替换原有选项。'
  }
} as const;

const positionProperties = {
  afterBlockId: { type: 'string', description: '放在哪个题目之后，填该题目的 id。' },
  position: { type: 'string', enum: ['start', 'end'], description: '没有 afterBlockId 时使用，默认 end。' }
} as const;

export const surveyToolDefinitions: ToolDefinition[] = [
  {
    name: 'add_block',
    description: '新增一个题目或展示块。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '可选的临时 id，供本次后续调用引用这个新题目。' },
        type: { type: 'string', enum: [...BLOCK_TYPES] },
        ...fieldProperties,
        ...positionProperties
      },
      required: ['type']
    }
  },
  {
    name: 'update_block',
    description: '修改已有题目的部分字段，只传需要改的字段。不能修改题目类型。',
    parameters: {
      type: 'object',
      properties: { blockId: { type: 'string' }, ...fieldProperties },
      required: ['blockId']
    }
  },
  {
    name: 'move_block',
    description: '调整题目顺序。',
    parameters: {
      type: 'object',
      properties: { blockId: { type: 'string' }, ...positionProperties },
      required: ['blockId']
    }
  },
  {
    name: 'remove_block',
    description: '删除一个题目。',
    parameters: {
      type: 'object',
      properties: { blockId: { type: 'string' } },
      required: ['blockId']
    }
  },
  {
    name: 'update_survey',
    description: '修改问卷级设置：问卷标题、问卷说明、提交按钮文案。',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string', description: '传空字符串表示清除。' },
        submitLabel: { type: 'string' }
      }
    }
  }
];

export function buildToolSystemPrompt() {
  return [
    '你是 Wenjuan 问卷编辑器的问卷设计助手。',
    '你只能通过调用工具来修改问卷。在一次回复中发出完成用户指令所需的全部工具调用，不要输出解释文字。',
    '只做用户要求的修改：不要改动、重排或删除指令没有提到的题目。',
    '如果指令提到的对象在 currentDocument 中不存在，就跳过那一部分，不要用别的题目代替；remove_block 只能用于用户明确要求删除且确实存在的题目。',
    '引用已有题目时使用 currentDocument 中的 id。新增题目需要被后续调用引用时，给它一个临时 id。',
    '题型：title（标题）、paragraph（说明段落）、input（填写题）、singleChoice（单选）、multiChoice（多选）。',
    '从空白问卷开始生成时：先用 update_survey 设置问卷标题，再按顺序 add_block，第一个块用 title。',
    '文案使用自然、简短、明确的中文。选择题必须给出 options。'
  ].join('\n');
}

export function buildToolUserPrompt(prompt: string, currentDocument: SurveyDocument) {
  return JSON.stringify({
    instruction: prompt,
    currentDocument: {
      title: currentDocument.title,
      ...(currentDocument.description ? { description: currentDocument.description } : {}),
      submitLabel: currentDocument.settings.submitLabel,
      blocks: currentDocument.blocks.map((block) =>
        'options' in block ? { ...block, options: block.options.map((option) => option.text) } : block
      )
    }
  });
}

const optionsSchema = z.array(z.union([z.string(), z.object({ text: z.string() })])).optional();

const fieldsSchema = z.object({
  label: z.string().optional(),
  content: z.string().optional(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional().catch(undefined),
  align: z.enum(['left', 'center', 'right']).optional(),
  description: z.string().optional(),
  required: z.boolean().optional(),
  placeholder: z.string().optional(),
  options: optionsSchema
});

const positionSchema = z.object({
  afterBlockId: z.string().optional(),
  position: z.enum(['start', 'end']).optional()
});

const toolArgSchemas = {
  add_block: fieldsSchema.merge(positionSchema).extend({ id: z.string().optional(), type: z.enum(BLOCK_TYPES) }),
  update_block: fieldsSchema.extend({ blockId: z.string().min(1) }),
  move_block: positionSchema.extend({ blockId: z.string().min(1) }),
  remove_block: z.object({ blockId: z.string().min(1) }),
  update_survey: z.object({
    title: z.string().optional(),
    description: z.string().optional(),
    submitLabel: z.string().optional()
  })
};

type Fields = z.infer<typeof fieldsSchema>;

function createId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function text(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function buildOptions(options: Fields['options'], existing: ChoiceOption[] = []): ChoiceOption[] {
  const reusable = [...existing];

  return (options ?? [])
    .map((option) => text(typeof option === 'string' ? option : option.text))
    .filter((optionText): optionText is string => Boolean(optionText))
    .map((optionText) => {
      // Keep the id of an option whose text is unchanged so answers stay attached to it.
      const index = reusable.findIndex((option) => option.text === optionText);
      const [kept] = index === -1 ? [] : reusable.splice(index, 1);
      return kept ?? { id: createId('option'), text: optionText };
    });
}

function buildNewBlock(id: string, args: z.infer<typeof toolArgSchemas.add_block>): SurveyBlock | string {
  const description = text(args.description);
  const question = {
    ...(description ? { description } : {}),
    ...(args.required ? { required: true } : {})
  };

  switch (args.type) {
    case 'title': {
      const label = text(args.label) ?? text(args.content);
      return label ? { id, type: 'title', label, level: args.level ?? 1, align: args.align ?? 'center' } : '标题缺少文字';
    }
    case 'paragraph': {
      const content = text(args.content) ?? text(args.label);
      return content
        ? { id, type: 'paragraph', content, ...(args.align ? { align: args.align } : {}) }
        : '段落缺少正文';
    }
    case 'input': {
      const label = text(args.label);
      const placeholder = text(args.placeholder);
      return label
        ? { id, type: 'input', label, ...question, ...(placeholder ? { placeholder } : {}) }
        : '填写题缺少标题';
    }
    case 'singleChoice':
    case 'multiChoice': {
      const label = text(args.label);
      const options = buildOptions(args.options);
      if (!label) return '选择题缺少标题';
      if (!options.length) return '选择题缺少选项';
      return { id, type: args.type, label, ...question, options };
    }
    default:
      return args.type satisfies never;
  }
}

function buildChanges(block: SurveyBlock, args: Fields) {
  const changes: Record<string, unknown> = {};

  if (args.label !== undefined) changes.label = args.label.trim();
  if (args.content !== undefined) changes.content = args.content.trim();
  if (args.level !== undefined) changes.level = args.level;
  if (args.align !== undefined) changes.align = args.align;
  if (args.description !== undefined) changes.description = text(args.description) ?? null;
  if (args.placeholder !== undefined) changes.placeholder = text(args.placeholder) ?? null;
  if (args.required !== undefined) changes.required = args.required ? true : null;
  if (args.options !== undefined) {
    changes.options = buildOptions(args.options, 'options' in block ? block.options : []);
  }

  return changes;
}

// Interprets tool calls one at a time against a working copy of the document, so
// each call is validated in the context of the calls before it. A rejected call
// leaves the working document untouched and the rest of the batch continues.
export function createToolCallInterpreter(currentDocument: SurveyDocument) {
  let document = currentDocument;
  const operations: SurveyOperation[] = [];
  const temporaryIds = new Map<string, string>();

  const resolveId = (id: string) => (document.blocks.some((block) => block.id === id) ? id : temporaryIds.get(id));

  function resolvePosition(args: z.infer<typeof positionSchema>): { afterBlockId?: string | null } | string {
    if (args.afterBlockId) {
      const afterBlockId = resolveId(args.afterBlockId);
      return afterBlockId ? { afterBlockId } : `找不到题目 ${args.afterBlockId}`;
    }

    return args.position === 'start' ? { afterBlockId: null } : {};
  }

  function toOperation(call: ToolCall): SurveyOperation | string {
    switch (call.name) {
      case 'add_block': {
        const args = toolArgSchemas.add_block.safeParse(call.args);
        if (!args.success) return '参数不符合 add_block 的定义';

        const position = resolvePosition(args.data);
        if (typeof position === 'string') return position;

        const id = createId('block');
        const block = buildNewBlock(id, args.data);
        if (typeof block === 'string') return block;

        if (args.data.id) temporaryIds.set(args.data.id, id);
        return { type: 'addBlock', block, ...position };
      }
      case 'update_block': {
        const args = toolArgSchemas.update_block.safeParse(call.args);
        if (!args.success) return '参数不符合 update_block 的定义';

        const blockId = resolveId(args.data.blockId);
        const block = document.blocks.find((item) => item.id === blockId);
        if (!blockId || !block) return `找不到题目 ${args.data.blockId}`;

        const changes = buildChanges(block, args.data);
        return Object.keys(changes).length ? { type: 'updateBlock', blockId, changes } : '没有提供要修改的字段';
      }
      case 'move_block': {
        const args = toolArgSchemas.move_block.safeParse(call.args);
        if (!args.success) return '参数不符合 move_block 的定义';

        const blockId = resolveId(args.data.blockId);
        if (!blockId) return `找不到题目 ${args.data.blockId}`;

        const position = resolvePosition(args.data);
        return typeof position === 'string' ? position : { type: 'moveBlock', blockId, ...position };
      }
      case 'remove_block': {
        const args = toolArgSchemas.remove_block.safeParse(call.args);
        if (!args.success) return '参数不符合 remove_block 的定义';

        const blockId = resolveId(args.data.blockId);
        return blockId ? { type: 'removeBlock', blockId } : `找不到题目 ${args.data.blockId}`;
      }
      case 'update_survey': {
        const args = toolArgSchemas.update_survey.safeParse(call.args);
        if (!args.success) return '参数不符合 update_survey 的定义';

        const changes = {
          ...(text(args.data.title) ? { title: text(args.data.title) } : {}),
          ...(args.data.description !== undefined ? { description: text(args.data.description) ?? null } : {}),
          ...(text(args.data.submitLabel) ? { submitLabel: text(args.data.submitLabel) } : {})
        };
        return Object.keys(changes).length ? { type: 'updateSurvey', changes } : '没有提供要修改的设置';
      }
      default:
        return `未知工具 ${call.name}`;
    }
  }

  return {
    get document() {
      return document;
    },
    get operations() {
      return operations;
    },
    interpret(call: ToolCall): ToolCallResult {
      const operation = toOperation(call);
      if (typeof operation === 'string') {
        return { ok: false, error: operation };
      }

      const applied = applyOperation(document, operation);
      if (!applied.ok) {
        return { ok: false, error: applied.error };
      }

      // AI output is a boundary: unlike a person mid-edit, it must leave the document complete.
      if (!surveyDocumentSchema.safeParse(applied.document).success) {
        return { ok: false, error: '修改后的问卷内容不完整' };
      }

      // A call that changes nothing is not worth showing to the user.
      if (applied.document === document || JSON.stringify(applied.document) === JSON.stringify(document)) {
        return { ok: false, error: '这条修改没有改变任何内容' };
      }

      document = applied.document;
      operations.push(operation);
      return { ok: true, operation };
    }
  };
}
