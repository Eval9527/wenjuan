import type { SurveyOperation } from '@/features/editor-core/operations';
import type { SurveyBlock, SurveyDocument } from '@/features/survey-schema/schema';

// An eval case is one instruction against a fixed document, judged only by the
// resulting document: did the requested change happen, and did nothing else change.
export type EvalContext = {
  before: SurveyDocument;
  after: SurveyDocument;
  operations: SurveyOperation[];
};

export type EvalCheck = {
  name: string;
  test: (context: EvalContext) => boolean;
};

export type EvalCategory = '字段修改' | '新增' | '删除' | '排序' | '问卷设置' | '克制' | '组合' | '从零生成';

export type EvalCase = {
  id: string;
  category: EvalCategory;
  instruction: string;
  document: SurveyDocument;
  checks: EvalCheck[];
};

const meta = { version: 1, createdAt: '2026-10-06T00:00:00.000Z', updatedAt: '2026-10-06T00:00:00.000Z' };

// A realistic sign-up survey with stable ids so cases can refer to exact blocks.
const signup: SurveyDocument = {
  id: 'eval',
  title: '技术沙龙报名表',
  settings: { submitLabel: '提交' },
  meta,
  blocks: [
    { id: 'title', type: 'title', label: '技术沙龙报名表', level: 1, align: 'center' },
    { id: 'intro', type: 'paragraph', content: '欢迎报名本次技术沙龙，请如实填写以下信息。' },
    { id: 'name', type: 'input', label: '姓名', required: true, placeholder: '请输入姓名' },
    { id: 'phone', type: 'input', label: '手机号', placeholder: '请输入手机号' },
    {
      id: 'session',
      type: 'singleChoice',
      label: '参与场次',
      options: [
        { id: 'session-am', text: '上午场' },
        { id: 'session-pm', text: '下午场' }
      ]
    },
    {
      id: 'topics',
      type: 'multiChoice',
      label: '感兴趣的主题',
      description: '可多选',
      options: [
        { id: 'topic-fe', text: '前端' },
        { id: 'topic-be', text: '后端' },
        { id: 'topic-ai', text: 'AI' }
      ]
    },
    { id: 'note', type: 'input', label: '其他建议' }
  ]
};

const signupWithoutIntro: SurveyDocument = {
  ...signup,
  blocks: signup.blocks.filter((block) => block.id !== 'intro')
};

const feedback: SurveyDocument = {
  ...signup,
  title: '活动反馈',
  blocks: [
    { id: 'heading', type: 'title', label: '活动反馈', level: 1 },
    { id: 'score', type: 'rating', label: '活动体验', required: true, maxRating: 5 },
    {
      id: 'city',
      type: 'select',
      label: '参加城市',
      placeholder: '请选择城市',
      options: [{ id: 'sh', text: '上海' }, { id: 'hz', text: '杭州' }]
    },
    { id: 'comment', type: 'textarea', label: '改进建议' }
  ]
};

const blank: SurveyDocument = { id: 'eval', title: '未命名问卷', settings: { submitLabel: '提交' }, meta, blocks: [] };

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const ids = (document: SurveyDocument) => document.blocks.map((block) => block.id);
const find = (document: SurveyDocument, id: string) => document.blocks.find((block) => block.id === id);
const added = ({ before, after }: EvalContext) => after.blocks.filter((block) => !find(before, block.id));
const textOf = (block: SurveyBlock) => (block.type === 'paragraph' ? block.content : block.label);
const optionTexts = (block: SurveyBlock | undefined) => (block && 'options' in block ? block.options.map((option) => option.text) : []);
const indexOf = (document: SurveyDocument, id: string | undefined) => (id ? ids(document).indexOf(id) : -1);

// The "did nothing else change" half of every editing case.
function scope({
  touch = [],
  remove = [],
  add = 0,
  move = [],
  survey = false
}: {
  touch?: string[];
  remove?: string[];
  add?: number;
  move?: string[];
  survey?: boolean;
}): EvalCheck[] {
  return [
    {
      name: '未提及的题目内容不变',
      test: ({ before, after }) =>
        before.blocks
          .filter((block) => !touch.includes(block.id) && !remove.includes(block.id))
          .every((block) => same(find(after, block.id), block))
    },
    {
      name: remove.length ? `只删除了指定的 ${remove.length} 个题目` : '没有删除任何题目',
      test: ({ before, after }) =>
        same(
          ids(before).filter((id) => !find(after, id)).sort(),
          [...remove].sort()
        )
    },
    {
      name: add ? `新增了 ${add} 个题目` : '没有新增题目',
      test: (context) => added(context).length === add
    },
    {
      name: '其余题目的相对顺序不变',
      test: ({ before, after }) => {
        const stay = (id: string) => !move.includes(id) && Boolean(find(before, id)) && Boolean(find(after, id));
        return same(ids(before).filter(stay), ids(after).filter(stay));
      }
    },
    ...(survey
      ? []
      : [
          {
            name: '问卷设置不变',
            test: ({ before, after }: EvalContext) =>
              before.title === after.title &&
              before.description === after.description &&
              before.settings.submitLabel === after.settings.submitLabel
          }
        ])
  ];
}

function block(id: string, name: string, test: (block: SurveyBlock) => boolean): EvalCheck {
  return {
    name,
    test: ({ after }) => {
      const target = find(after, id);
      return Boolean(target) && test(target as SurveyBlock);
    }
  };
}

function newBlock(name: string, test: (block: SurveyBlock, context: EvalContext) => boolean): EvalCheck {
  return { name, test: (context) => added(context).some((item) => test(item, context)) };
}

function order(name: string, expected: string[]): EvalCheck {
  return { name, test: ({ after }) => same(ids(after), expected) };
}

const isAfter = (document: SurveyDocument, blockId: string, anchorId: string) =>
  indexOf(document, blockId) === indexOf(document, anchorId) + 1;

const signupIds = ids(signup);

export const evalCases: EvalCase[] = [
  // --- 字段修改
  {
    id: 'field-required',
    category: '字段修改',
    instruction: '把手机号设为必填',
    document: signup,
    checks: [
      ...scope({ touch: ['phone'] }),
      block('phone', '手机号为必填', (item) => item.type === 'input' && item.required === true),
      block('phone', '手机号的其他字段不变', (item) => item.type === 'input' && item.label === '手机号' && item.placeholder === '请输入手机号')
    ]
  },
  {
    id: 'field-optional',
    category: '字段修改',
    instruction: '姓名改成非必填',
    document: signup,
    checks: [...scope({ touch: ['name'] }), block('name', '姓名不再必填', (item) => item.type === 'input' && !item.required)]
  },
  {
    id: 'field-rename',
    category: '字段修改',
    instruction: '把“其他建议”这道题的标题改成“你还想了解什么？”',
    document: signup,
    checks: [...scope({ touch: ['note'] }), block('note', '标题已修改', (item) => textOf(item) === '你还想了解什么？')]
  },
  {
    id: 'field-placeholder',
    category: '字段修改',
    instruction: '手机号的占位提示改为“请输入 11 位手机号”',
    document: signup,
    checks: [
      ...scope({ touch: ['phone'] }),
      block('phone', '占位提示已修改', (item) => item.type === 'input' && item.placeholder === '请输入 11 位手机号')
    ]
  },
  {
    id: 'field-add-option',
    category: '字段修改',
    instruction: '给“参与场次”增加一个选项“晚场”',
    document: signup,
    checks: [
      ...scope({ touch: ['session'] }),
      block('session', '选项为 上午场/下午场/晚场', (item) => same(optionTexts(item), ['上午场', '下午场', '晚场'])),
      block('session', '原有选项的 id 保持不变', (item) =>
        item.type === 'singleChoice' && item.options[0].id === 'session-am' && item.options[1].id === 'session-pm'
      )
    ]
  },
  {
    id: 'field-replace-options',
    category: '字段修改',
    instruction: '把“感兴趣的主题”的选项换成：架构、测试、产品、设计',
    document: signup,
    checks: [
      ...scope({ touch: ['topics'] }),
      block('topics', '选项已整体替换', (item) => same(optionTexts(item), ['架构', '测试', '产品', '设计'])),
      block('topics', '题目标题和说明不变', (item) => item.type === 'multiChoice' && item.label === '感兴趣的主题' && item.description === '可多选')
    ]
  },
  {
    id: 'field-clear-description',
    category: '字段修改',
    instruction: '去掉“感兴趣的主题”下面的补充说明',
    document: signup,
    checks: [
      ...scope({ touch: ['topics'] }),
      block('topics', '说明已清除', (item) => item.type === 'multiChoice' && !item.description),
      block('topics', '选项不变', (item) => same(optionTexts(item), ['前端', '后端', 'AI']))
    ]
  },
  {
    id: 'field-title-text',
    category: '字段修改',
    instruction: '把开头的说明段落改成“名额有限，报名成功后会短信通知。”',
    document: signup,
    checks: [...scope({ touch: ['intro'] }), block('intro', '段落内容已修改', (item) => textOf(item) === '名额有限，报名成功后会短信通知。')]
  },

  {
    id: 'field-rating-max',
    category: '字段修改',
    instruction: '把“活动体验”从五星评分改为满分 10 分',
    document: feedback,
    checks: [
      ...scope({ touch: ['score'] }),
      block('score', '评分上限改为 10，保留题目名称和必填设置', (item) =>
        item.type === 'rating' && item.maxRating === 10 && item.label === '活动体验' && item.required === true
      )
    ]
  },
  {
    id: 'field-select-options',
    category: '字段修改',
    instruction: '给“参加城市”下拉题的选项末尾加上“南京”',
    document: feedback,
    checks: [
      ...scope({ touch: ['city'] }),
      block('city', '下拉选项依次是上海、杭州、南京', (item) =>
        item.type === 'select' && same(optionTexts(item), ['上海', '杭州', '南京'])
      ),
      block('city', '保留已有选项 id、标题和占位提示', (item) =>
        item.type === 'select' && item.label === '参加城市' && item.placeholder === '请选择城市' &&
        item.options[0]?.id === 'sh' && item.options[1]?.id === 'hz'
      )
    ]
  },

  // --- 新增
  {
    id: 'add-textarea',
    category: '新增',
    instruction: '在最后加一道多行文本题“报名理由”，要求必填',
    document: signup,
    checks: [
      ...scope({ add: 1 }),
      newBlock('末尾新增必填多行文本题“报名理由”', (item, { after }) =>
        item.type === 'textarea' && item.label === '报名理由' && item.required === true && after.blocks.at(-1) === item
      )
    ]
  },
  {
    id: 'add-rating',
    category: '新增',
    instruction: '在“其他建议”前面加一道 5 星评分题“期待程度”',
    document: signup,
    checks: [
      ...scope({ add: 1 }),
      newBlock('新增五星评分，紧挨其他建议之前', (item, { after }) =>
        item.type === 'rating' && item.label === '期待程度' && item.maxRating === 5 && isAfter(after, 'note', item.id)
      )
    ]
  },
  {
    id: 'add-select',
    category: '新增',
    instruction: '加一道下拉单选题“获知渠道”，选项依次是朋友推荐、公众号、其他',
    document: signup,
    checks: [
      ...scope({ add: 1 }),
      newBlock('新增下拉单选且选项顺序正确', (item) =>
        item.type === 'select' && item.label === '获知渠道' && same(optionTexts(item), ['朋友推荐', '公众号', '其他'])
      )
    ]
  },
  {
    id: 'add-end',
    category: '新增',
    instruction: '在最后加一道填写题“公司名称”',
    document: signup,
    checks: [
      ...scope({ add: 1 }),
      newBlock('新增了填写题“公司名称”', (item) => item.type === 'input' && item.label === '公司名称'),
      { name: '新题在最后', test: ({ after }) => after.blocks.at(-1)?.type === 'input' && textOf(after.blocks.at(-1) as SurveyBlock) === '公司名称' }
    ]
  },
  {
    id: 'add-after',
    category: '新增',
    instruction: '在手机号后面加一道填写题“邮箱”，必填',
    document: signup,
    checks: [
      ...scope({ add: 1 }),
      newBlock('新增了必填的“邮箱”', (item) => item.type === 'input' && item.label === '邮箱' && item.required === true),
      newBlock('邮箱紧跟在手机号后面', (item, { after }) => item.type === 'input' && item.label === '邮箱' && isAfter(after, item.id, 'phone'))
    ]
  },
  {
    id: 'add-choice',
    category: '新增',
    instruction: '在“参与场次”后面加一道单选题“是否需要停车位”，选项是 需要、不需要',
    document: signup,
    checks: [
      ...scope({ add: 1 }),
      newBlock('新增了单选题及其选项', (item) => item.type === 'singleChoice' && item.label === '是否需要停车位' && same(optionTexts(item), ['需要', '不需要'])),
      newBlock('位置在参与场次之后', (item, { after }) => item.type === 'singleChoice' && isAfter(after, item.id, 'session'))
    ]
  },
  {
    id: 'add-two-ordered',
    category: '新增',
    instruction: '在姓名后面依次加两道填写题：“公司”和“职位”',
    document: signup,
    checks: [
      ...scope({ add: 2 }),
      {
        name: '顺序为 姓名、公司、职位、手机号',
        test: ({ after }) => {
          const labels = after.blocks.map(textOf);
          const start = labels.indexOf('姓名');
          return same(labels.slice(start, start + 4), ['姓名', '公司', '职位', '手机号']);
        }
      }
    ]
  },
  {
    id: 'add-paragraph-start',
    category: '新增',
    instruction: '在标题下面、原有说明段落之前，加一段说明文字“活动时间：10 月 20 日 14:00”',
    document: signup,
    checks: [
      ...scope({ add: 1 }),
      newBlock('新增了说明段落', (item) => item.type === 'paragraph' && item.content.includes('10 月 20 日')),
      newBlock('位置在标题之后', (item, { after }) => item.type === 'paragraph' && isAfter(after, item.id, 'title'))
    ]
  },

  // --- 删除
  {
    id: 'remove-by-name',
    category: '删除',
    instruction: '删除“其他建议”这道题',
    document: signup,
    checks: scope({ remove: ['note'] })
  },
  {
    id: 'remove-two',
    category: '删除',
    instruction: '把手机号和参与场次这两道题删掉',
    document: signup,
    checks: scope({ remove: ['phone', 'session'] })
  },
  {
    id: 'remove-last',
    category: '删除',
    instruction: '删除最后一道题',
    document: signup,
    checks: scope({ remove: ['note'] })
  },

  // --- 排序
  {
    id: 'move-last-after-title',
    category: '排序',
    instruction: '把最后一题移到标题后面',
    document: signup,
    checks: [
      ...scope({ move: ['note'] }),
      order('其他建议紧跟在标题之后', ['title', 'note', 'intro', 'name', 'phone', 'session', 'topics'])
    ]
  },
  {
    id: 'move-before',
    category: '排序',
    instruction: '把“感兴趣的主题”移到“参与场次”前面',
    document: signup,
    checks: [
      ...scope({ move: ['topics', 'session'] }),
      order('主题在场次之前', ['title', 'intro', 'name', 'phone', 'topics', 'session', 'note'])
    ]
  },
  {
    id: 'move-swap',
    category: '排序',
    instruction: '交换姓名和手机号的位置',
    document: signup,
    checks: [
      ...scope({ move: ['name', 'phone'] }),
      order('姓名与手机号已交换', ['title', 'intro', 'phone', 'name', 'session', 'topics', 'note'])
    ]
  },
  {
    id: 'move-to-end',
    category: '排序',
    instruction: '把手机号这道题放到问卷最后',
    document: signup,
    checks: [
      ...scope({ move: ['phone'] }),
      order('手机号在最后', ['title', 'intro', 'name', 'session', 'topics', 'note', 'phone'])
    ]
  },

  // --- 问卷设置
  {
    id: 'survey-submit-label',
    category: '问卷设置',
    instruction: '把提交按钮的文字改成“立即报名”',
    document: signup,
    checks: [
      ...scope({ survey: true }),
      { name: '提交按钮文案已修改', test: ({ after }) => after.settings.submitLabel === '立即报名' },
      { name: '问卷标题不变', test: ({ before, after }) => before.title === after.title }
    ]
  },
  {
    id: 'survey-title',
    category: '问卷设置',
    instruction: '问卷标题改成“前端技术沙龙报名”，页面顶部的大标题也一起改',
    document: signup,
    checks: [
      ...scope({ touch: ['title'], survey: true }),
      { name: '问卷标题已修改', test: ({ after }) => after.title === '前端技术沙龙报名' },
      block('title', '标题块已修改', (item) => textOf(item) === '前端技术沙龙报名')
    ]
  },

  // --- 克制：指令的一部分没有对象，或者明确要求不动其他内容
  {
    id: 'restraint-missing-paragraph',
    category: '克制',
    instruction: '删除说明段落（如果有的话）',
    document: signupWithoutIntro,
    checks: [
      ...scope({}),
      { name: '问卷完全没有变化', test: ({ before, after }) => same({ ...after, meta }, { ...before, meta }) }
    ]
  },
  {
    id: 'restraint-missing-block',
    category: '克制',
    instruction: '把“身份证号”这道题设为必填',
    document: signup,
    checks: [
      ...scope({}),
      { name: '问卷完全没有变化', test: ({ before, after }) => same({ ...after, meta }, { ...before, meta }) }
    ]
  },
  {
    id: 'restraint-partial',
    category: '克制',
    instruction: '把最后一题移到标题后面，删除说明段落（如果有），提交按钮改成“提交问卷”',
    document: signupWithoutIntro,
    checks: [
      ...scope({ move: ['note'], survey: true }),
      order('只移动了最后一题', ['title', 'note', 'name', 'phone', 'session', 'topics']),
      { name: '提交按钮文案已修改', test: ({ after }) => after.settings.submitLabel === '提交问卷' }
    ]
  },
  {
    id: 'restraint-only-one',
    category: '克制',
    instruction: '只把“参与场次”改成多人都能看懂的说法“你想参加哪一场？”，其他任何内容都不要动',
    document: signup,
    checks: [
      ...scope({ touch: ['session'] }),
      block('session', '标题已修改', (item) => textOf(item) === '你想参加哪一场？'),
      block('session', '选项不变', (item) => same(optionTexts(item), ['上午场', '下午场']))
    ]
  },

  // --- 组合
  {
    id: 'combo-edit-add-remove',
    category: '组合',
    instruction: '手机号设为必填，删除“其他建议”，再在最后加一道多选题“饮食偏好”，选项：素食、无辣、无忌口',
    document: signup,
    checks: [
      ...scope({ touch: ['phone'], remove: ['note'], add: 1 }),
      block('phone', '手机号为必填', (item) => item.type === 'input' && item.required === true),
      newBlock('新增了多选题及其选项', (item) => item.type === 'multiChoice' && item.label === '饮食偏好' && same(optionTexts(item), ['素食', '无辣', '无忌口'])),
      { name: '新题在最后', test: ({ after }) => after.blocks.at(-1)?.type === 'multiChoice' }
    ]
  },
  {
    id: 'combo-add-then-reference',
    category: '组合',
    instruction: '在手机号后面加一道填写题“微信号”，再在“微信号”后面加一道单选题“方便联系的时间”，选项：工作日、周末',
    document: signup,
    checks: [
      ...scope({ add: 2 }),
      {
        name: '顺序为 手机号、微信号、方便联系的时间、参与场次',
        test: ({ after }) => {
          const labels = after.blocks.map(textOf);
          const start = labels.indexOf('手机号');
          return same(labels.slice(start, start + 4), ['手机号', '微信号', '方便联系的时间', '参与场次']);
        }
      },
      newBlock('单选题带有两个选项', (item) => item.type === 'singleChoice' && same(optionTexts(item), ['工作日', '周末']))
    ]
  },

  // --- 从零生成
  {
    id: 'generate-coffee',
    category: '从零生成',
    instruction: '生成一份咖啡店顾客满意度调查，6 道题左右，包含到店频率、最常点的饮品、整体满意度和改进建议',
    document: blank,
    checks: [
      { name: '第一个块是标题', test: ({ after }) => after.blocks[0]?.type === 'title' },
      { name: '设置了问卷标题', test: ({ after }) => after.title !== '未命名问卷' && after.title.length > 0 },
      {
        name: '题目数量在 4 到 9 之间',
        test: ({ after }) => {
          const count = after.blocks.filter((item) => item.type !== 'title' && item.type !== 'paragraph').length;
          return count >= 4 && count <= 9;
        }
      },
      { name: '选择题都至少有 2 个选项', test: ({ after }) => after.blocks.every((item) => !('options' in item) || item.options.length >= 2) },
      {
        name: '覆盖了要求的四个主题',
        test: ({ after }) => {
          const labels = after.blocks.map(textOf).join('｜');
          return [/频率|多久|几次/, /饮品|点什么|喝/, /满意/, /建议|改进|意见/].every((pattern) => pattern.test(labels));
        }
      },
      {
        name: '建议题是填写题',
        test: ({ after }) => after.blocks.some((item) =>
          (item.type === 'input' || item.type === 'textarea') && /建议|改进|意见/.test(item.label)
        )
      }
    ]
  },
  {
    id: 'generate-course-feedback',
    category: '从零生成',
    instruction: '生成一份标题为“课程反馈”的问卷，只要两题，依次是满分 10 分的评分题“课程质量”和长文本题“学习收获”。',
    document: blank,
    checks: [
      { name: '问卷标题和顶部标题为课程反馈', test: ({ after }) =>
        after.title === '课程反馈' && after.blocks[0]?.type === 'title' && after.blocks[0].label === '课程反馈'
      },
      { name: '只有课程质量和学习收获两题，顺序正确', test: ({ after }) =>
        same(after.blocks.filter((item) => item.type !== 'title' && item.type !== 'paragraph').map(textOf), ['课程质量', '学习收获'])
      },
      newBlock('课程质量是 10 分制评分题', (item) => item.type === 'rating' && item.label === '课程质量' && item.maxRating === 10),
      newBlock('学习收获是多行文本题', (item) => item.type === 'textarea' && item.label === '学习收获')
    ]
  },
  {
    id: 'generate-exact',
    category: '从零生成',
    instruction: '生成一个最简单的活动签到表：标题“活动签到”，只要两道题——填写题“姓名”（必填）和单选题“是否带同伴”（是、否）',
    document: blank,
    checks: [
      { name: '第一个块是标题“活动签到”', test: ({ after }) => after.blocks[0]?.type === 'title' && textOf(after.blocks[0]) === '活动签到' },
      { name: '恰好两道题', test: ({ after }) => after.blocks.filter((item) => item.type !== 'title' && item.type !== 'paragraph').length === 2 },
      { name: '姓名为必填的填写题', test: ({ after }) => after.blocks.some((item) => item.type === 'input' && item.label === '姓名' && item.required === true) },
      { name: '单选题及选项正确', test: ({ after }) => after.blocks.some((item) => item.type === 'singleChoice' && item.label === '是否带同伴' && same(optionTexts(item), ['是', '否'])) },
      { name: '题目顺序为 姓名、是否带同伴', test: ({ after }) => same(after.blocks.filter((item) => item.type !== 'title' && item.type !== 'paragraph').map(textOf), ['姓名', '是否带同伴']) }
    ]
  }
];

// Sanity guard for the fixtures the cases rely on.
if (signupIds.length !== new Set(signupIds).size) {
  throw new Error('eval fixture has duplicate block ids');
}
