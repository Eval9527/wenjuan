import type {
  ChoiceOption,
  DateBlock,
  InputBlock,
  MultiChoiceBlock,
  SelectBlock,
  SingleChoiceBlock,
  SurveyBlock,
  SurveyBlockType,
  TextareaBlock,
  VisibilityCondition
} from '@/features/survey-schema/schema';

// One entry per block type: everything that is not a zod schema or a React
// component lives here, so the editor palette, the AI tools, answer validation and
// analytics all read the same facts. (Schemas are in survey-schema/schema.ts, where
// the discriminated union needs them statically; renderers are in registry.ts.)

// How a respondent answers a block. `none` marks display-only blocks.
export type AnswerKind = 'none' | 'text' | 'single' | 'multiple' | 'rating' | 'date' | 'number' | 'nps';

export const DEFAULT_MAX_RATING = 5;
export const MIN_RATING_STARS = 3;
export const MAX_RATING_STARS = 10;
export const DEFAULT_NPS_MIN_LABEL = '完全不愿意';
export const DEFAULT_NPS_MAX_LABEL = '非常愿意';

// The editable fields a block type can have, as the AI tools name them.
export type BlockField =
  | 'label' | 'content' | 'level' | 'align' | 'description' | 'required' | 'placeholder' | 'options' | 'maxRating'
  | 'min' | 'max' | 'unit' | 'minLabel' | 'maxLabel' | 'visibleWhen';

// Field values after the AI layer has trimmed them and resolved option ids.
export type BlockFieldValues = {
  label?: string;
  content?: string;
  level?: 1 | 2 | 3;
  align?: 'left' | 'center' | 'right';
  description?: string;
  required?: boolean;
  placeholder?: string;
  maxRating?: number;
  min?: number;
  max?: number;
  unit?: string;
  minLabel?: string;
  maxLabel?: string;
  visibleWhen?: VisibilityCondition;
  options?: ChoiceOption[];
};

export type BlockDefinition<T extends SurveyBlock = SurveyBlock> = {
  type: T['type'];
  // Short name used in the palette, outline and change previews.
  name: string;
  // Name used where the block is described as a question ("单选题").
  questionName: string;
  palette: { group: string; icon: string; hint: string };
  answer: AnswerKind;
  // The block a person gets when adding this type from the palette.
  create: (id: string) => T;
  // The one line of text that identifies this block to a person.
  displayText: (block: T) => string;
  ai: {
    description: string;
    fields: readonly BlockField[];
    // Builds a block from model-provided fields, or explains what is missing.
    build: (id: string, fields: BlockFieldValues) => T | string;
  };
};

function createId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function defaultOptions(): ChoiceOption[] {
  return [
    { id: createId('option'), text: '选项 1' },
    { id: createId('option'), text: '选项 2' }
  ];
}

const commonQuestionFields = ['label', 'description', 'required', 'visibleWhen'] as const;

function questionFields(fields: BlockFieldValues) {
  return {
    ...(fields.visibleWhen ? { visibleWhen: fields.visibleWhen } : {}),
    ...(fields.description ? { description: fields.description } : {}),
    ...(fields.required ? { required: true } : {})
  };
}

function inputDefinition(config: {
  type: 'input' | 'textarea' | 'date';
  name: string;
  questionName: string;
  icon: string;
  hint: string;
}): BlockDefinition<InputBlock | TextareaBlock | DateBlock> {
  return {
    type: config.type,
    name: config.name,
    questionName: config.questionName,
    palette: { group: '用户输入', icon: config.icon, hint: config.hint },
    answer: config.type === 'date' ? 'date' : 'text',
    create: (id) => ({
      id, type: config.type, label: config.questionName, placeholder: config.type === 'date' ? '请选择日期' : '请输入'
    }),
    displayText: (block) => block.label,
    ai: {
      description: config.questionName,
      fields: [...commonQuestionFields, 'placeholder'],
      build: (id, fields) => {
        if (!fields.label) return `${config.questionName}缺少标题`;
        return {
          id,
          type: config.type,
          label: fields.label,
          ...questionFields(fields),
          ...(fields.placeholder ? { placeholder: fields.placeholder } : {})
        };
      }
    }
  };
}

type ChoiceBlock = SingleChoiceBlock | MultiChoiceBlock | SelectBlock;

function choiceDefinition(config: {
  type: ChoiceBlock['type'];
  name: string;
  icon: string;
  hint: string;
  answer: 'single' | 'multiple';
}): BlockDefinition<ChoiceBlock> {
  const isSelect = config.type === 'select';
  return {
    type: config.type,
    name: config.name,
    questionName: `${config.name}题`,
    palette: { group: '用户选择', icon: config.icon, hint: config.hint },
    answer: config.answer,
    create: (id) => ({
      id,
      type: config.type,
      label: `${config.name}题`,
      options: defaultOptions(),
      ...(isSelect ? { placeholder: '请选择' } : {})
    }),
    displayText: (block) => block.label,
    ai: {
      description: config.name,
      fields: isSelect
        ? [...commonQuestionFields, 'options', 'placeholder']
        : [...commonQuestionFields, 'options'],
      build: (id, fields) => {
        if (!fields.label) return '选择题缺少标题';
        if (!fields.options?.length) return '选择题缺少选项';
        return {
          id,
          type: config.type,
          label: fields.label,
          ...questionFields(fields),
          options: fields.options,
          ...(isSelect && fields.placeholder ? { placeholder: fields.placeholder } : {})
        };
      }
    }
  };
}

export const blockDefinitions: { [T in SurveyBlockType]: BlockDefinition<Extract<SurveyBlock, { type: T }>> } = {
  title: {
    type: 'title',
    name: '标题',
    questionName: '标题',
    palette: { group: '文本显示', icon: 'H1', hint: '添加一个 H1/H2/H3 标题块' },
    answer: 'none',
    create: (id) => ({ id, type: 'title', label: '新标题', level: 1, align: 'center' }),
    displayText: (block) => block.label,
    ai: {
      description: '页面里的标题块',
      fields: ['label', 'level', 'align'],
      build: (id, fields) => {
        const label = fields.label ?? fields.content;
        return label
          ? { id, type: 'title', label, level: fields.level ?? 1, align: fields.align ?? 'center' }
          : '标题缺少文字';
      }
    }
  },
  paragraph: {
    type: 'paragraph',
    name: '段落',
    questionName: '段落',
    palette: { group: '文本显示', icon: 'P', hint: '添加一段可多行输入的说明文字' },
    answer: 'none',
    create: (id) => ({ id, type: 'paragraph', content: '这是一段说明文字', align: 'left' }),
    displayText: (block) => block.content.split(/\n/).find((line) => line.trim())?.trim() ?? '空段落',
    ai: {
      description: '说明段落',
      fields: ['content', 'align'],
      build: (id, fields) => {
        const content = fields.content ?? fields.label;
        return content
          ? { id, type: 'paragraph', content, ...(fields.align ? { align: fields.align } : {}) }
          : '段落缺少正文';
      }
    }
  },
  input: inputDefinition({
    type: 'input',
    name: '填写框',
    questionName: '填写题',
    icon: 'T',
    hint: '允许用户输入一行文字'
  }) as BlockDefinition<InputBlock>,
  textarea: inputDefinition({
    type: 'textarea',
    name: '多行文本',
    questionName: '多行文本题',
    icon: '¶',
    hint: '允许用户输入多行文字'
  }) as BlockDefinition<TextareaBlock>,
  singleChoice: choiceDefinition({
    type: 'singleChoice',
    name: '单选',
    icon: '◉',
    hint: '在多个选项中选择一个',
    answer: 'single'
  }) as BlockDefinition<SingleChoiceBlock>,
  multiChoice: choiceDefinition({
    type: 'multiChoice',
    name: '多选',
    icon: '☑',
    hint: '在多个选项中选择多个',
    answer: 'multiple'
  }) as BlockDefinition<MultiChoiceBlock>,
  select: choiceDefinition({
    type: 'select',
    name: '下拉单选',
    icon: '▾',
    hint: '从下拉列表中选择一项',
    answer: 'single'
  }) as BlockDefinition<SelectBlock>,
  rating: {
    type: 'rating',
    name: '星级评分',
    questionName: '星级评分题',
    palette: { group: '评分量表', icon: '★', hint: '点击星星进行评分' },
    answer: 'rating',
    create: (id) => ({ id, type: 'rating', label: '星级评分题', maxRating: DEFAULT_MAX_RATING }),
    displayText: (block) => block.label,
    ai: {
      description: '星级评分题',
      fields: [...commonQuestionFields, 'maxRating'],
      build: (id, fields) => {
        if (!fields.label) return '星级评分题缺少标题';
        return {
          id,
          type: 'rating',
          label: fields.label,
          ...questionFields(fields),
          maxRating: fields.maxRating ?? DEFAULT_MAX_RATING
        };
      }
    }
  },
  date: inputDefinition({
    type: 'date',
    name: '日期',
    questionName: '日期题',
    icon: 'CAL',
    hint: '选择一个日历日期'
  }) as BlockDefinition<DateBlock>,
  number: {
    type: 'number',
    name: '数字',
    questionName: '数字题',
    palette: { group: '用户输入', icon: '123', hint: '填写数字，可设置范围和单位' },
    answer: 'number',
    create: (id) => ({ id, type: 'number', label: '数字题', placeholder: '请输入数字' }),
    displayText: (block) => block.label,
    ai: {
      description: '数字题，可设置上下限和单位',
      fields: [...commonQuestionFields, 'placeholder', 'min', 'max', 'unit'],
      build: (id, fields) => {
        if (!fields.label) return '数字题缺少标题';
        return {
          id, type: 'number', label: fields.label,
          ...questionFields(fields),
          ...(fields.placeholder ? { placeholder: fields.placeholder } : {}),
          ...(fields.min !== undefined ? { min: fields.min } : {}),
          ...(fields.max !== undefined ? { max: fields.max } : {}),
          ...(fields.unit ? { unit: fields.unit } : {})
        };
      }
    }
  },
  nps: {
    type: 'nps',
    name: 'NPS 推荐',
    questionName: 'NPS 题',
    palette: { group: '评分量表', icon: 'NPS', hint: '用 0 到 10 分衡量推荐意愿' },
    answer: 'nps',
    create: (id) => ({
      id, type: 'nps', label: '您有多大可能向朋友推荐我们？',
      minLabel: DEFAULT_NPS_MIN_LABEL, maxLabel: DEFAULT_NPS_MAX_LABEL
    }),
    displayText: (block) => block.label,
    ai: {
      description: 'NPS 推荐意愿题，固定 0 到 10 分',
      fields: [...commonQuestionFields, 'minLabel', 'maxLabel'],
      build: (id, fields) => {
        if (!fields.label) return 'NPS 题缺少标题';
        return {
          id, type: 'nps', label: fields.label,
          ...questionFields(fields),
          minLabel: fields.minLabel ?? DEFAULT_NPS_MIN_LABEL,
          maxLabel: fields.maxLabel ?? DEFAULT_NPS_MAX_LABEL
        };
      }
    }
  }
};

export const blockTypes = Object.keys(blockDefinitions) as SurveyBlockType[];

export function getBlockDefinition(type: SurveyBlockType): BlockDefinition {
  return blockDefinitions[type] as unknown as BlockDefinition;
}

export function getBlockDisplayText(block: SurveyBlock) {
  return getBlockDefinition(block.type).displayText(block);
}

export function getAnswerKind(block: SurveyBlock): AnswerKind {
  return blockDefinitions[block.type].answer;
}

export function isQuestionBlock(block: SurveyBlock): block is Exclude<SurveyBlock, { type: 'title' | 'paragraph' }> {
  return getAnswerKind(block) !== 'none';
}

export function createDefaultBlock(type: SurveyBlockType): SurveyBlock {
  return getBlockDefinition(type).create(createId('block'));
}

// Block types that have a given field, for describing tools to a model.
export function getBlockTypesWithField(field: BlockField) {
  return blockTypes.filter((type) => blockDefinitions[type].ai.fields.includes(field));
}
