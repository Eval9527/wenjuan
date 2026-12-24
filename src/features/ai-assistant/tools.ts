import { z } from 'zod';
import {
  blockDefinitions,
  blockTypes,
  getBlockDefinition,
  getBlockDisplayText,
  getBlockTypesWithField,
  isQuestionBlock,
  DEFAULT_MAX_RATING,
  MAX_RATING_STARS,
  MIN_RATING_STARS,
  type BlockField
} from '@/features/block-library/definitions';
import { applyOperation, type SurveyOperation } from '@/features/editor-core/operations';
import {
  maxRatingSchema, surveyDocumentSchema, visibilityConditionSchema,
  type ChoiceOption, type SurveyBlock, type SurveyDocument
} from '@/features/survey-schema/schema';
import type { AiReferencedBlock } from './types';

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

const BLOCK_TYPES = blockTypes as [SurveyBlock['type'], ...SurveyBlock['type'][]];

export const referenceInstruction = '当输入包含 referencedBlocks 时，这些是用户通过 @引用 标签明确选定的题目，优先精确围绕这些 blockId 执行操作，且绝不要在任何文案或摘要里输出内部 id。';
export const visibilityInstruction = '条件显隐使用 visibleWhen，blockId 指向前面的触发题，operator 用 equals、notEquals 或 includes，value 填选项文字或分数字符串。传 null 清除条件。';

export const conditionJsonSchema = {
  type: 'object',
  properties: {
    blockId: { type: 'string' },
    operator: { type: 'string', enum: visibilityConditionSchema.shape.operator.options },
    value: { type: 'string' }
  },
  required: ['blockId', 'operator', 'value']
};

// What each field means to the model. Which block types accept it comes from the
// block definitions, so a new block type shows up in the tools without edits here.
const fieldSchemas: Record<BlockField, { schema: Record<string, unknown>; description: string }> = {
  label: { schema: { type: 'string' }, description: '题目标题或标题文字。' },
  content: { schema: { type: 'string' }, description: '正文内容。' },
  level: { schema: { type: 'integer' }, description: '标题层级，1、2 或 3。' },
  align: { schema: { type: 'string', enum: ['left', 'center', 'right'] }, description: '对齐方式。' },
  description: { schema: { type: 'string' }, description: '题目补充说明；传空字符串表示清除。' },
  required: { schema: { type: 'boolean' }, description: '是否必填。' },
  placeholder: { schema: { type: 'string' }, description: '占位提示；传空字符串表示清除。' },
  min: { schema: { type: 'number' }, description: '允许填写的最小数字。' },
  max: { schema: { type: 'number' }, description: '允许填写的最大数字。' },
  unit: { schema: { type: 'string' }, description: '数字单位。' },
  minLabel: { schema: { type: 'string' }, description: '0 分端点文案。' },
  maxLabel: { schema: { type: 'string' }, description: '10 分端点文案。' },
  visibleWhen: {
    schema: { anyOf: [conditionJsonSchema, { type: 'null' }] },
    description: visibilityInstruction
  },
  maxRating: {
    schema: { type: 'integer', minimum: MIN_RATING_STARS, maximum: MAX_RATING_STARS },
    description: `最高星级，默认 ${DEFAULT_MAX_RATING} 星。`
  },
  options: {
    schema: { type: 'array', items: { type: 'string' } },
    description: '完整的选项文字列表，会整体替换原有选项。'
  }
};

const fieldProperties = Object.fromEntries(
  (Object.keys(fieldSchemas) as BlockField[]).map((field) => [
    field,
    {
      ...fieldSchemas[field].schema,
      description: `${fieldSchemas[field].description}适用题型：${getBlockTypesWithField(field).join('、')}。`
    }
  ])
);

const positionProperties = {
  afterBlockId: { type: 'string', description: '紧跟指定块，填该块的 id。“标题后面”必须填 type 为 title 的标题块 id。' },
  beforeBlockId: { type: 'string', description: '放在这个题目之前，填它的 id。' },
  position: { type: 'string', enum: ['start', 'end'], description: 'start 放到整份问卷最前面（标题之前），end 放到最后。标题后面用 afterBlockId。默认 end。' }
} as const;

export const surveyToolDefinitions: ToolDefinition[] = [
  {
    name: 'update_block',
    description:
      '修改一个已有题目的部分字段：改标题、设为必填或非必填、改占位提示、改说明、增减或替换选项都用这个工具。只传需要改的字段。不能修改题目类型。',
    parameters: {
      type: 'object',
      properties: { blockId: { type: 'string', description: '要修改的题目 id。' }, ...fieldProperties },
      required: ['blockId']
    }
  },
  {
    name: 'add_block',
    description: '新增一个题目或展示块。给已有题目增加选项必须用 update_block。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '给新题目起的临时 id，本次后续调用可以用它引用这个新题目。' },
        type: { type: 'string', enum: [...BLOCK_TYPES] },
        ...fieldProperties,
        ...positionProperties
      },
      required: ['type']
    }
  },
  {
    name: 'move_block',
    description: '移动已有块。移到标题后面要用 afterBlockId 指定标题块 id。交换相邻两题只调用一次，把前一题移到后一题之后即可。',
    parameters: {
      type: 'object',
      properties: { blockId: { type: 'string' }, ...positionProperties },
      required: ['blockId']
    }
  },
  {
    name: 'remove_block',
    description: '只删除用户明确指定的已有块。按题型删除前必须核对 type。“删除说明段落”只允许删除 type 为 paragraph 的块，没有 paragraph 就禁止调用，严禁用其他类型顶替。',
    parameters: {
      type: 'object',
      properties: { blockId: { type: 'string' } },
      required: ['blockId']
    }
  },
  {
    name: 'update_survey',
    description: '修改问卷标题、问卷说明或提交按钮文案。若页面顶部大标题也要一起改，必须在同一回复中再调用 update_block 修改已有 title 块的 label。',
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
    '你只能通过调用工具来修改问卷：在一次回复中发出完成用户指令所需的全部工具调用。不要输出解释文字，也不要把修改内容写成 JSON 文本回复。',
    '只做用户要求的修改：不要改动、重排或删除指令没有提到的题目。',
    '如果输入包含 focusedBlockId，说明用户当前正在针对该 id 对应的题目发起快捷优化，优先精确修改该 blockId，不要误改其他题目。',
    referenceInstruction,
    visibilityInstruction,
    '如果指令提到的对象在 currentDocument 中不存在，就跳过那一部分，不要用别的题目代替，也不要为它新增题目；如果整条指令都没有可做的事，就不调用任何工具。',
    'currentDocument.blocks 按页面顺序排列，index 是从 1 开始的序号，“第一题”“最后一题”按它判断。引用已有题目时使用它的 id。',
    `题型：${blockTypes.map((type) => `${type}（${blockDefinitions[type].ai.description}）`).join('、')}。`,
    '按题型删除先核对 type。说明段落只指 paragraph，若不存在则禁止调用 remove_block 删除其他类型的块来顶替。',
    'position=start 是整份问卷最前面（标题之前），标题后面必须用 afterBlockId 填标题块 id。放在某题之前用 beforeBlockId。',
    '交换相邻两题只调用一次 move_block，把前一题移到后一题之后，绝对不要对两题各调用一次。',
    '问卷标题与页面大标题一起改时必须调用两个工具，例如改为“报名”：先 update_survey 改 title 为“报名”，再 update_block 改顶部 title 块的 label 为“报名”。',
    '修改选项用 update_block，options 必须是完整列表，新增选项要单独成项并保留原选项。',
    '连续新增多个题目并要求相邻时，给前一个新题目设置临时 id，后一个用 afterBlockId 引用它。',
    '从空白问卷生成时，按这个顺序调用：update_survey 设置问卷标题 → add_block 新增一个 type 为 title 的标题块 → 依次 add_block 新增各个题目。标题块不计入题目数量。',
    '文案使用自然、简短、明确的中文。选择题必须给出 options。'
  ].join('\n');
}

export function getFocusedBlockId(currentDocument: SurveyDocument, focusBlockId?: string) {
  const id = focusBlockId?.trim();
  return id && currentDocument.blocks.some((block) => block.id === id) ? id : undefined;
}

export function getReferencedBlocks(document: SurveyDocument, references?: AiReferencedBlock[]) {
  if (!references?.length) return undefined;
  const ids = new Set(document.blocks.map((block) => block.id));
  const valid = references.filter((reference) => ids.has(reference.id));
  return valid.length ? valid : undefined;
}

export function buildToolUserPrompt(
  prompt: string,
  currentDocument: SurveyDocument,
  focusBlockId?: string,
  references?: AiReferencedBlock[]
) {
  const focusedBlockId = getFocusedBlockId(currentDocument, focusBlockId);
  const referencedBlocks = getReferencedBlocks(currentDocument, references);
  const blocks = currentDocument.blocks;
  const title = blocks.find((block) => block.type === 'title');
  const mentioned = blocks.filter((block) => prompt.includes(getBlockDisplayText(block)));
  const hints: string[] = [];
  if (!blocks.length) {
    hints.push('空白问卷，先设置问卷标题，再新增同名 title 块，然后逐题新增。');
  }
  if (title && /标题/.test(prompt)) {
    hints.push(`顶部标题块 id 为 ${title.id}，紧跟该标题用 afterBlockId=${title.id}。`);
  }
  if (blocks.length && /最后一/.test(prompt)) {
    hints.push(`最后一题的 blockId=${blocks.at(-1)?.id}。`);
  }
  if (/段落/.test(prompt) && /删|移除/.test(prompt) && !blocks.some((block) => block.type === 'paragraph')) {
    hints.push('当前没有任何说明段落，跳过删除段落，只执行其余指令。');
  }
  if (/交换|互换|对调/.test(prompt) && mentioned.length === 2) {
    const [first, second] = mentioned;
    if (blocks.indexOf(second) === blocks.indexOf(first) + 1) {
      hints.push(`这两题相邻，交换只需一次 move_block：blockId=${first.id}，afterBlockId=${second.id}。到此交换完成。`);
    }
  }
  const addingOption = /[加增添](?:一个|个)?新?选项|选项(?:列表)?(?:的)?(?:末尾|最后|后面)?(?:增加|加|追加)/.test(prompt);
  if (addingOption && mentioned.length === 1 && 'options' in mentioned[0]) {
    hints.push(`编辑已有选项用 update_block，blockId=${mentioned[0].id}。给列表末尾增加选项是追加一个独立元素，例如 ["甲","乙"] 增加“丙”后为 ["甲","乙","丙"]。`);
  }
  return JSON.stringify({
    instruction: prompt,
    focusedBlockId,
    referencedBlocks,
    ...(!focusedBlockId && !referencedBlocks && hints.length ? { hints } : {}),
    currentDocument: {
      title: currentDocument.title,
      ...(currentDocument.description ? { description: currentDocument.description } : {}),
      submitLabel: currentDocument.settings.submitLabel,
      blocks: currentDocument.blocks.map((block, index) => ({
        index: index + 1,
        ...('options' in block ? { ...block, options: block.options.map((option) => option.text) } : block)
      }))
    }
  });
}

const optionsSchema = z.array(z.union([z.string(), z.object({ text: z.string() })])).optional();

const fieldsSchema = z.object({
  label: z.string().nullish(),
  content: z.string().nullish(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullish().catch(undefined),
  align: z.enum(['left', 'center', 'right']).nullish(),
  description: z.string().nullish(),
  required: z.boolean().nullish(),
  placeholder: z.string().nullish(),
  maxRating: maxRatingSchema.nullish(),
  min: z.number().finite().nullish(),
  max: z.number().finite().nullish(),
  unit: z.string().nullish(),
  minLabel: z.string().nullish(),
  maxLabel: z.string().nullish(),
  visibleWhen: visibilityConditionSchema.nullish(),
  options: optionsSchema.nullish()
});

const positionSchema = z.object({
  afterBlockId: z.string().nullish(),
  beforeBlockId: z.string().nullish(),
  position: z.enum(['start', 'end', 'beforeBlockId', 'afterBlockId']).nullish()
});

const toolArgSchemas = {
  add_block: fieldsSchema.merge(positionSchema).extend({ id: z.string().nullish(), type: z.enum(BLOCK_TYPES) }),
  update_block: fieldsSchema.extend({ blockId: z.string().min(1) }),
  move_block: positionSchema.extend({ blockId: z.string().min(1) }),
  remove_block: z.object({ blockId: z.string().min(1) }),
  update_survey: z.object({
    title: z.string().nullish(),
    description: z.string().nullish(),
    submitLabel: z.string().nullish()
  })
};

type Fields = z.infer<typeof fieldsSchema>;

function createId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function text(value: string | null | undefined) {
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
  return getBlockDefinition(args.type).ai.build(id, {
    label: text(args.label),
    content: text(args.content),
    level: args.level ?? undefined,
    align: args.align ?? undefined,
    description: text(args.description),
    required: args.required ?? undefined,
    placeholder: text(args.placeholder),
    maxRating: args.maxRating ?? undefined,
    min: args.min ?? undefined,
    max: args.max ?? undefined,
    unit: text(args.unit),
    minLabel: text(args.minLabel),
    maxLabel: text(args.maxLabel),
    visibleWhen: args.visibleWhen ?? undefined,
    options: buildOptions(args.options ?? undefined)
  });
}

function buildChanges(block: SurveyBlock, args: Fields) {
  const changes: Record<string, unknown> = {};

  if (args.label != null) changes.label = args.label.trim();
  if (args.content != null) changes.content = args.content.trim();
  if (args.level != null) changes.level = args.level;
  if (args.align != null) changes.align = args.align;
  if (args.description !== undefined) changes.description = text(args.description) ?? null;
  if (args.placeholder !== undefined) changes.placeholder = text(args.placeholder) ?? null;
  if (args.maxRating != null) changes.maxRating = args.maxRating;
  if (args.min != null) changes.min = args.min;
  if (args.max != null) changes.max = args.max;
  if (args.unit !== undefined) changes.unit = text(args.unit) ?? null;
  if (args.minLabel !== undefined) changes.minLabel = text(args.minLabel) ?? null;
  if (args.maxLabel !== undefined) changes.maxLabel = text(args.maxLabel) ?? null;
  if (args.visibleWhen !== undefined) changes.visibleWhen = args.visibleWhen;
  if (args.required != null) changes.required = args.required ? true : null;
  if (args.options != null) {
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
  let lastAddedId: string | undefined;

  // Models sometimes refer to a block by its visible text instead of its id. That is
  // accepted when exactly one block has that text, since the intent is unambiguous.
  function resolveId(reference: string) {
    if (document.blocks.some((block) => block.id === reference)) {
      return reference;
    }

    const temporary = temporaryIds.get(reference);
    if (temporary) {
      return temporary;
    }

    const byText = document.blocks.filter((block) => getBlockDisplayText(block) === reference.trim());
    return byText.length === 1 ? byText[0].id : undefined;
  }

  // Zod parsed a fresh copy, so resolving aliases here leaves the original call intact.
  function resolveCondition(fields: Fields, targetIndex: number) {
    if (!fields.visibleWhen) return true;
    const id = resolveId(fields.visibleWhen.blockId);
    const sourceIndex = document.blocks.findIndex((block) => block.id === id);
    if (sourceIndex < 0 || sourceIndex >= targetIndex || !isQuestionBlock(document.blocks[sourceIndex])) return false;
    fields.visibleWhen.blockId = document.blocks[sourceIndex].id;
    return true;
  }

  // An explicit neighbour wins over start/end, because models often send both.
  function resolvePosition(
    args: z.infer<typeof positionSchema>,
    movingBlockId?: string
  ): { afterBlockId?: string | null } | string {
    if (args.afterBlockId) {
      // When adding several blocks in a row, models tend to invent a handle for the
      // block they just added without declaring it. Only a new block's position is
      // ever guessed this way; edits, moves and removals need an exact reference.
      const afterBlockId = resolveId(args.afterBlockId) ?? (movingBlockId ? undefined : lastAddedId);
      return afterBlockId ? { afterBlockId } : `找不到题目 ${args.afterBlockId}`;
    }

    if (args.beforeBlockId) {
      const beforeBlockId = resolveId(args.beforeBlockId);
      if (!beforeBlockId) return `找不到题目 ${args.beforeBlockId}`;

      const others = document.blocks.filter((block) => block.id !== movingBlockId);
      const index = others.findIndex((block) => block.id === beforeBlockId);
      return { afterBlockId: index <= 0 ? null : others[index - 1].id };
    }

    // Some providers repeat the anchor field name as position. An actual anchor
    // above is still required; a bare field name cannot identify a destination.
    if (args.position === 'beforeBlockId' || args.position === 'afterBlockId') {
      return '缺少定位题目的 id';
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
        const targetIndex = position.afterBlockId === undefined
          ? document.blocks.length
          : document.blocks.findIndex((block) => block.id === position.afterBlockId) + 1;
        if (!resolveCondition(args.data, targetIndex)) return '显示条件必须引用前面的题目';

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
        const index = document.blocks.findIndex((item) => item.id === blockId);
        const block = document.blocks[index];
        if (!blockId || !block) return `找不到题目 ${args.data.blockId}`;
        if (!resolveCondition(args.data, index)) return '显示条件必须引用前面的题目';

        const changes = buildChanges(block, args.data);
        return Object.keys(changes).length ? { type: 'updateBlock', blockId, changes } : '没有提供要修改的字段';
      }
      case 'move_block': {
        const args = toolArgSchemas.move_block.safeParse(call.args);
        if (!args.success) return '参数不符合 move_block 的定义';

        const blockId = resolveId(args.data.blockId);
        if (!blockId) return `找不到题目 ${args.data.blockId}`;

        const position = resolvePosition(args.data, blockId);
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
      if (operation.type === 'addBlock') {
        lastAddedId = operation.block.id;
      }
      return { ok: true, operation };
    }
  };
}
