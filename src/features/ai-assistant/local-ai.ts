import { z } from 'zod';
import { buildChangeSetFromTarget } from './change-set';
import { conditionJsonSchema, getFocusedBlockId, getReferencedBlocks, referenceInstruction, visibilityInstruction } from './tools';
import { aiDraftChangeSetSchema, type AiConversationTurn, type AiDraftChangeSet, type AiReferencedBlock } from './types';
import { getAiModelCandidates, type AiModelCandidate } from './model-config';
import {
  blockDefinitions,
  blockTypes,
  DEFAULT_MAX_RATING,
  DEFAULT_NPS_MIN_LABEL,
  DEFAULT_NPS_MAX_LABEL,
  isQuestionBlock,
  MAX_RATING_STARS,
  MIN_RATING_STARS
} from '@/features/block-library/definitions';
import {
  maxRatingSchema,
  surveyDocumentSchema,
  visibilityConditionSchema,
  type ChoiceOption,
  type SurveyBlock,
  type SurveyBlockType,
  type SurveyDocument
} from '@/features/survey-schema/schema';

const blockDraftSchema = z.object({
  id: z.string().optional(),
  existingId: z.string().optional(),
  type: z.enum(blockTypes as [SurveyBlockType, ...SurveyBlockType[]]),
  label: z.string().optional(),
  content: z.string().optional(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3), z.string()]).optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  description: z.string().optional(),
  required: z.boolean().optional(),
  placeholder: z.string().optional(),
  maxRating: maxRatingSchema.optional(),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  unit: z.string().optional(),
  minLabel: z.string().optional(),
  maxLabel: z.string().optional(),
  visibleWhen: visibilityConditionSchema.nullish(),
  options: z.array(z.union([
    z.string(),
    z.object({ id: z.string().optional(), text: z.string().optional(), label: z.string().optional() })
  ])).optional()
});

const aiSurveyDraftSchema = z.object({
  summary: z.string().optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  submitLabel: z.string().optional(),
  blocks: z.array(blockDraftSchema).min(1)
});

const openAiChatCompletionSchema = z.object({
  choices: z.array(z.object({
    message: z.object({
      content: z.union([
        z.string(),
        z.array(z.object({
          type: z.string().optional(),
          text: z.string().optional()
        }))
      ]).nullable().optional()
    }).optional()
  })).min(1)
});

const googleGenerateContentSchema = z.object({
  candidates: z.array(z.object({
    content: z.object({
      parts: z.array(z.object({
        text: z.string().optional(),
        thought: z.boolean().optional()
      }))
    }).optional()
  })).min(1)
});

const aiSurveyDraftJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    summary: {
      type: 'string',
      description: '一句简短的中文修改总结'
    },
    title: {
      type: 'string',
      description: '问卷全局标题'
    },
    description: {
      type: 'string',
      description: '可选的问卷说明'
    },
    submitLabel: {
      type: 'string',
      description: '提交按钮的中文文案'
    },
    blocks: {
      type: 'array',
      minItems: 1,
      description: '完整的建议后问卷题目列表',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          existingId: { type: 'string' },
          type: {
            type: 'string',
            enum: blockTypes
          },
          label: { type: 'string' },
          content: { type: 'string' },
          level: {
            anyOf: [
              { type: 'integer', enum: [1, 2, 3] },
              { type: 'string', enum: ['1', '2', '3', 'h1', 'h2', 'h3'] }
            ]
          },
          align: {
            type: 'string',
            enum: ['left', 'center', 'right']
          },
          description: { type: 'string' },
          required: { type: 'boolean' },
          placeholder: { type: 'string' },
          maxRating: { type: 'integer', minimum: MIN_RATING_STARS, maximum: MAX_RATING_STARS },
          min: { type: 'number' },
          max: { type: 'number' },
          unit: { type: 'string' },
          minLabel: { type: 'string' },
          maxLabel: { type: 'string' },
          visibleWhen: { anyOf: [conditionJsonSchema, { type: 'null' }] },
          options: {
            type: 'array',
            items: {
              anyOf: [
                { type: 'string' },
                {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    id: { type: 'string' },
                    text: { type: 'string' },
                    label: { type: 'string' }
                  }
                }
              ]
            }
          }
        },
        required: ['type']
      }
    }
  },
  required: ['blocks']
} as const;

type AiSurveyDraft = z.infer<typeof aiSurveyDraftSchema>;
type BlockDraft = z.infer<typeof blockDraftSchema>;

type LocalAiConfig = AiModelCandidate & {
  baseUrl: string;
  apiKey: string;
  headers: Record<string, string>;
  model: string;
  timeoutMs: number;
  debug: boolean;
};

export type LocalAiErrorCode = 'aborted' | 'timeout' | 'invalid-response' | 'no-changes' | 'upstream-error' | 'unknown';

export class LocalAiError extends Error {
  constructor(message: string, public code: LocalAiErrorCode = 'invalid-response') {
    super(message);
    this.name = 'LocalAiError';
  }
}

function createId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function nonEmptyString(value: unknown, fallback: string) {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function optionalNonEmptyString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function normalizeBaseUrl(baseUrl: string) {
  return baseUrl.replace(/\/+$/, '');
}

function isDebugEnabled(value: string | undefined) {
  return value === '1' || value?.toLowerCase() === 'true';
}

function createAiRequestId() {
  return `ai-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
}

function logAiDebug(config: LocalAiConfig, payload: Record<string, unknown>) {
  if (!config.debug) {
    return;
  }

  console.info('[wenjuan-ai]', payload);
}

export function getLocalAiConfig(env: NodeJS.ProcessEnv = process.env): LocalAiConfig | null {
  const candidate = getAiModelCandidates(env)[0];

  if (!candidate) {
    return null;
  }

  return {
    ...candidate,
    baseUrl: normalizeBaseUrl(candidate.baseUrl),
    timeoutMs: candidate.singleTimeoutMs ?? 45_000,
    debug: isDebugEnabled(env.WENJUAN_AI_DEBUG)
  };
}

function buildSystemPrompt() {
  return [
    '你是 Wenjuan AI-first 问卷编辑器的问卷设计助手。',
    '你的任务是根据用户指令和 currentDocument，输出一份“建议后的问卷草稿”。',
    '只输出 JSON，不要输出 Markdown、解释、寒暄或额外文本。',
    'JSON 结构必须是：',
    '{"summary":"一句中文总结","title":"问卷标题","description":"可选问卷说明","submitLabel":"提交按钮文案","blocks":[...]}',
    `blocks 只允许以下 type：${blockTypes.map((type) => `${type}（${blockDefinitions[type].ai.description}）`).join('、')}。`,
    'title 使用 label 和 level(1/2/3)，默认 align 为 center；paragraph 使用 content。所有问题使用 label，可设 description 和 required。',
    'input 是单行填写，textarea 是多行文本。singleChoice、multiChoice、select 必须提供 options。input、textarea、select、date、number 可以设置 placeholder。',
    'date 填写日期，number 可设 min、max 和 unit。nps 固定 0 到 10 分，可设 minLabel 和 maxLabel。',
    referenceInstruction,
    visibilityInstruction,
    `rating 使用 maxRating 表示满分，取 ${MIN_RATING_STARS} 到 ${MAX_RATING_STARS} 的整数，默认 ${DEFAULT_MAX_RATING}。`,
    'options 可以是字符串数组，也可以是 {"text":"选项文案"} 数组。',
    '如果修改已有题目，尽量保留已有题目的 id 或放在 existingId 中；新增题目可以不写 id。',
    '不要直接删除问卷 id、settings 或 meta；系统会在服务端补齐这些字段。',
    '必须返回至少 1 个 block，并保持中文文案自然、短、明确。'
  ].join('\n');
}

function buildUserPrompt(
  prompt: string,
  currentDocument: SurveyDocument,
  focusedBlockId?: string,
  referencedBlocks?: AiReferencedBlock[]
) {
  return JSON.stringify({
    prompt,
    focusedBlockId,
    referencedBlocks,
    currentDocument,
    constraints: {
      ...(focusedBlockId ? { focus: '只优化 focusedBlockId 对应的题目，保留其 id 和其他题目，返回完整问卷。摘要和题目文案中不要出现内部 id。' } : {}),
      flow: 'AI 结果必须先成为 changeset preview，用户点击应用后才会写入编辑器。',
      allowedBlockTypes: blockTypes,
      uiLanguage: 'zh-CN'
    }
  }, null, 2);
}

function normalizeCompletionContent(content: unknown) {
  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (part && typeof part === 'object' && 'text' in part) {
          if ('thought' in part && part.thought === true) {
            return '';
          }
          return typeof part.text === 'string' ? part.text : '';
        }
        return '';
      })
      .join('');
  }

  return '';
}

export function recentConversation(history: AiConversationTurn[] = []) {
  return history.slice(-8).map(({ role, content }) => ({ role, content: content.slice(0, 1000) }));
}

export function googleConversation(history?: AiConversationTurn[]) {
  return recentConversation(history).map(({ role, content }) => ({
    role: role === 'assistant' ? 'model' : 'user',
    parts: [{ text: content }]
  }));
}

function buildAiRequest(config: LocalAiConfig, user: string, history?: AiConversationTurn[]) {
  if (config.api === 'google-generate-content') {
    return {
      url: `${config.baseUrl}/models/${encodeURIComponent(config.model)}:generateContent`,
      init: {
        method: 'POST',
        headers: {
          ...config.headers,
          'Content-Type': 'application/json',
          'X-goog-api-key': config.apiKey
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: buildSystemPrompt() }]
          },
          contents: [
            ...googleConversation(history),
            {
              role: 'user',
              parts: [{ text: user }]
            }
          ],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 8_192,
            thinkingConfig: {
              thinkingLevel: 'minimal'
            },
            responseMimeType: 'application/json',
            responseJsonSchema: aiSurveyDraftJsonSchema
          }
        })
      } satisfies RequestInit
    };
  }

  return {
    url: `${config.baseUrl}/chat/completions`,
    init: {
      method: 'POST',
      headers: {
        ...config.headers,
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`
      },
      body: JSON.stringify({
        model: config.model,
        stream: false,
        temperature: 0.2,
        messages: [
          { role: 'system', content: buildSystemPrompt() },
          ...recentConversation(history),
          { role: 'user', content: user }
        ]
      })
    } satisfies RequestInit
  };
}

function parseAiResponse(config: LocalAiConfig, payload: unknown) {
  if (config.api === 'google-generate-content') {
    const completion = googleGenerateContentSchema.safeParse(payload);
    if (!completion.success) {
      throw new LocalAiError('Google AI 响应不是 generateContent 格式');
    }

    return normalizeCompletionContent(completion.data.candidates[0]?.content?.parts);
  }

  const completion = openAiChatCompletionSchema.safeParse(payload);
  if (!completion.success) {
    throw new LocalAiError('AI 响应不是 OpenAI-compatible chat/completions 格式');
  }

  return normalizeCompletionContent(completion.data.choices[0]?.message?.content);
}

function extractJsonObject(text: string) {
  const trimmed = text.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const withoutFence = fencedMatch?.[1]?.trim() ?? trimmed;
  const start = withoutFence.indexOf('{');
  const end = withoutFence.lastIndexOf('}');

  if (start === -1 || end === -1 || end <= start) {
    throw new LocalAiError('本地 AI 没有返回 JSON 对象');
  }

  return withoutFence.slice(start, end + 1);
}

function parseJsonFromCompletion(content: string) {
  try {
    return JSON.parse(extractJsonObject(content)) as unknown;
  } catch (error) {
    if (error instanceof LocalAiError) {
      throw error;
    }
    throw new LocalAiError('本地 AI 返回的 JSON 无法解析');
  }
}

async function fetchLocalAiDraft({
  user,
  history,
  config,
  fetchImpl = fetch,
  signal
}: {
  user: string;
  history?: AiConversationTurn[];
  config: LocalAiConfig;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}) {
  const controller = new AbortController();
  const abortUpstream = () => controller.abort();
  if (signal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener('abort', abortUpstream, { once: true });
  }
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const request = buildAiRequest(config, user, history);
    const response = await fetchImpl(request.url, {
      ...request.init,
      signal: controller.signal
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new LocalAiError(`AI 服务返回 ${response.status}${detail ? `：${detail.slice(0, 200)}` : ''}`, 'upstream-error');
    }

    const content = parseAiResponse(config, await response.json());
    if (!content.trim()) {
      throw new LocalAiError('AI 返回内容为空');
    }

    const parsed = parseJsonFromCompletion(content);
    const draft = aiSurveyDraftSchema.safeParse(parsed);
    if (!draft.success) {
      throw new LocalAiError('AI JSON 不符合问卷草稿结构');
    }

    return draft.data;
  } catch (error) {
    if (error instanceof LocalAiError) {
      throw error;
    }

    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new LocalAiError(signal?.aborted ? 'AI 请求已中断' : 'AI 请求超时', signal?.aborted ? 'aborted' : 'timeout');
    }

    throw new LocalAiError(error instanceof Error ? error.message : 'AI 调用失败', 'unknown');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abortUpstream);
  }
}

function normalizeLevel(value: BlockDraft['level']) {
  if (value === 1 || value === 2 || value === 3) {
    return value;
  }

  if (typeof value === 'string') {
    const normalized = value.toLowerCase().replace(/^h/, '');
    if (normalized === '1' || normalized === '2' || normalized === '3') {
      return Number(normalized) as 1 | 2 | 3;
    }
  }

  return 1;
}

function pickStableBlockId(draft: BlockDraft, currentIds: Set<string>, usedIds: Set<string>) {
  const candidate = draft.existingId ?? draft.id;
  if (candidate && currentIds.has(candidate) && !usedIds.has(candidate)) {
    usedIds.add(candidate);
    return candidate;
  }

  if (candidate && !usedIds.has(candidate) && /^block-[\w-]+$/.test(candidate)) {
    usedIds.add(candidate);
    return candidate;
  }

  const id = createId('block');
  usedIds.add(id);
  return id;
}

function normalizeOptions(
  draftOptions: BlockDraft['options'],
  fallbackOptions?: ChoiceOption[]
): ChoiceOption[] {
  const usedIds = new Set<string>();
  const normalized = (draftOptions ?? [])
    .map((option) => {
      const text = typeof option === 'string' ? option.trim() : nonEmptyString(option.text ?? option.label, '选项');
      const explicitId = typeof option === 'string' ? undefined : option.id;
      const candidateId = explicitId ?? fallbackOptions?.find((item) => item.text === text && !usedIds.has(item.id))?.id;
      const id = candidateId && !usedIds.has(candidateId) ? candidateId : createId('option');
      usedIds.add(id);
      return { id, text };
    })
    .filter((option) => option.text);

  if (normalized.length > 0) {
    return normalized;
  }

  if (fallbackOptions?.length) {
    return fallbackOptions.map((option) => ({ ...option }));
  }

  return [
    { id: createId('option'), text: '选项 1' },
    { id: createId('option'), text: '选项 2' }
  ];
}

function normalizeBlock(draft: BlockDraft, currentBlocksById: Map<string, SurveyBlock>, usedIds: Set<string>): SurveyBlock {
  const currentIds = new Set(currentBlocksById.keys());
  const id = pickStableBlockId(draft, currentIds, usedIds);
  const previousBlock = currentBlocksById.get(id);
  const align = draft.align ?? (previousBlock && 'align' in previousBlock ? previousBlock.align : undefined);

  switch (draft.type) {
    case 'title':
      return {
        id,
        type: 'title' as const,
        label: nonEmptyString(draft.label ?? draft.content, previousBlock?.type === 'title' ? previousBlock.label : '新标题'),
        level: normalizeLevel(draft.level ?? (previousBlock?.type === 'title' ? previousBlock.level : undefined)),
        align: align ?? 'center'
      };
    case 'paragraph':
      return {
        id,
        type: 'paragraph' as const,
        content: nonEmptyString(draft.content ?? draft.label, previousBlock?.type === 'paragraph' ? previousBlock.content : '这是一段说明文字'),
        ...(align ? { align } : {})
      };
  }

  const previous = previousBlock && isQuestionBlock(previousBlock) ? previousBlock : undefined;
  const definition = blockDefinitions[draft.type];
  const description = optionalNonEmptyString(draft.description ?? previous?.description);
  const required = draft.required ?? previous?.required;
  const visibleWhen = draft.visibleWhen === undefined ? previous?.visibleWhen : draft.visibleWhen;
  const placeholder = optionalNonEmptyString(
    draft.placeholder ?? (previous && 'placeholder' in previous ? previous.placeholder : undefined)
  );
  const question = {
    id,
    label: nonEmptyString(draft.label, previous?.label ?? definition.questionName),
    ...(visibleWhen ? { visibleWhen } : {}),
    ...(description ? { description } : {}),
    ...(required !== undefined ? { required } : {}),
    ...(definition.ai.fields.includes('placeholder') && placeholder ? { placeholder } : {})
  };

  switch (draft.type) {
    case 'input':
    case 'textarea':
    case 'date':
      return { ...question, type: draft.type };
    case 'number': {
      const prior = previous?.type === 'number' ? previous : undefined;
      const min = draft.min ?? prior?.min;
      const max = draft.max ?? prior?.max;
      const unit = optionalNonEmptyString(draft.unit ?? prior?.unit);
      return {
        ...question, type: draft.type,
        ...(min !== undefined ? { min } : {}),
        ...(max !== undefined ? { max } : {}),
        ...(unit ? { unit } : {})
      };
    }
    case 'nps': {
      const prior = previous?.type === 'nps' ? previous : undefined;
      return {
        ...question, type: draft.type,
        minLabel: optionalNonEmptyString(draft.minLabel) ?? prior?.minLabel ?? DEFAULT_NPS_MIN_LABEL,
        maxLabel: optionalNonEmptyString(draft.maxLabel) ?? prior?.maxLabel ?? DEFAULT_NPS_MAX_LABEL
      };
    }
    case 'rating':
      return {
        ...question,
        type: draft.type,
        maxRating: draft.maxRating ?? (previous?.type === 'rating' ? previous.maxRating : undefined) ?? DEFAULT_MAX_RATING
      };
    case 'singleChoice':
    case 'multiChoice':
    case 'select':
      return {
        ...question,
        type: draft.type,
        options: normalizeOptions(draft.options, previous && 'options' in previous ? previous.options : undefined)
      };
    default:
      throw new LocalAiError(`不支持的题目类型：${draft.type satisfies never}`);
  }
}

function normalizeDraftDocument(draft: AiSurveyDraft, currentDocument: SurveyDocument) {
  const currentBlocksById = new Map(currentDocument.blocks.map((block) => [block.id, block]));
  const usedIds = new Set<string>();
  const draftTitle = optionalNonEmptyString(draft.title);
  const draftBlocks: BlockDraft[] = currentDocument.blocks.length === 0 && draftTitle && !draft.blocks.some((block) => block.type === 'title')
    ? [{ type: 'title' as const, label: draftTitle, level: 1 as const }, ...draft.blocks]
    : draft.blocks;
  const aliases = new Map<string, string>();
  const blocks: SurveyBlock[] = [];
  for (const blockDraft of draftBlocks) {
    const block = normalizeBlock(blockDraft, currentBlocksById, usedIds);
    if (isQuestionBlock(block) && block.visibleWhen && blockDraft.visibleWhen) {
      const reference = block.visibleWhen.blockId;
      const matches = blocks.filter((source) => isQuestionBlock(source) && source.label === reference.trim());
      const sourceId = aliases.get(reference) ?? (matches.length === 1 ? matches[0].id : undefined);
      if (sourceId) {
        block.visibleWhen = { ...block.visibleWhen, blockId: sourceId };
      } else {
        const previous = currentBlocksById.get(block.id);
        if (!previous || !isQuestionBlock(previous) || previous.visibleWhen?.blockId !== reference) {
          throw new LocalAiError('显示条件必须引用前面的题目');
        }
      }
    }
    if (isQuestionBlock(block)) {
      aliases.set(block.id, block.id);
      if (blockDraft.id) aliases.set(blockDraft.id, block.id);
    }
    blocks.push(block);
  }
  const now = new Date().toISOString();

  const parsedDocument = surveyDocumentSchema.safeParse({
    ...currentDocument,
    title: nonEmptyString(draft.title, currentDocument.title),
    ...(optionalNonEmptyString(draft.description) ? { description: optionalNonEmptyString(draft.description) } : currentDocument.description ? { description: currentDocument.description } : {}),
    blocks,
    settings: {
      ...currentDocument.settings,
      submitLabel: nonEmptyString(draft.submitLabel, currentDocument.settings.submitLabel)
    },
    meta: {
      ...currentDocument.meta,
      version: currentDocument.meta.version + 1,
      updatedAt: now
    }
  });

  if (!parsedDocument.success) {
    throw new LocalAiError('本地 AI 草稿无法转换为有效问卷文档');
  }

  return parsedDocument.data;
}

function buildChangeSetFromDraft(prompt: string, currentDocument: SurveyDocument, draft: AiSurveyDraft): AiDraftChangeSet {
  const targetDocument = normalizeDraftDocument(draft, currentDocument);
  let changeSet: ReturnType<typeof buildChangeSetFromTarget>;

  try {
    changeSet = buildChangeSetFromTarget({
      prompt,
      currentDocument,
      targetDocument,
      summary: optionalNonEmptyString(draft.summary)
    });
  } catch {
    throw new LocalAiError('本地 AI 草稿无法转换为有效修改预览');
  }

  if (changeSet.operations.length === 0) {
    throw new LocalAiError('本地 AI 没有生成任何可预览的问卷修改', 'no-changes');
  }

  const parsedChangeSet = aiDraftChangeSetSchema.safeParse(changeSet);

  if (!parsedChangeSet.success) {
    throw new LocalAiError('本地 AI 草稿无法转换为有效修改预览');
  }

  return parsedChangeSet.data;
}

export async function buildLocalAiChangeSet({
  prompt,
  focusBlockId,
  referencedBlocks,
  history,
  currentDocument,
  env = process.env,
  candidate,
  timeoutMs,
  fetchImpl = fetch,
  signal
}: {
  prompt: string;
  focusBlockId?: string;
  referencedBlocks?: AiReferencedBlock[];
  history?: AiConversationTurn[];
  currentDocument: SurveyDocument;
  env?: NodeJS.ProcessEnv;
  candidate?: AiModelCandidate;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}) {
  const config = candidate
    ? {
      ...candidate,
      baseUrl: normalizeBaseUrl(candidate.baseUrl),
      timeoutMs: timeoutMs ?? candidate.singleTimeoutMs ?? 45_000,
      debug: isDebugEnabled(env.WENJUAN_AI_DEBUG)
    }
    : getLocalAiConfig(env);
  if (!config) {
    return null;
  }

  const requestId = createAiRequestId();
  const startedAt = Date.now();
  logAiDebug(config, {
    event: 'request',
    requestId,
    model: config.model,
    baseUrl: config.baseUrl,
    promptLength: prompt.length,
    documentId: currentDocument.id,
    documentVersion: currentDocument.meta.version,
    blockCount: currentDocument.blocks.length
  });

  try {
    const focusedBlockId = getFocusedBlockId(currentDocument, focusBlockId);
    const references = getReferencedBlocks(currentDocument, referencedBlocks);
    const user = buildUserPrompt(prompt, currentDocument, focusedBlockId, references);
    const draft = await fetchLocalAiDraft({ user, history, config, fetchImpl, signal });
    // Fall back to the operation summary if the model echoed the internal id.
    if ((focusedBlockId && draft.summary?.includes(focusedBlockId)) || references?.some(({ id }) => draft.summary?.includes(id))) {
      delete draft.summary;
    }
    const changeSet = buildChangeSetFromDraft(prompt, currentDocument, draft);
    logAiDebug(config, {
      event: 'success',
      requestId,
      model: config.model,
      durationMs: Date.now() - startedAt,
      operationCount: changeSet.operations.length,
      nextBlockCount: changeSet.nextDocument.blocks.length
    });
    return changeSet;
  } catch (error) {
    logAiDebug(config, {
      event: 'failure',
      requestId,
      model: config.model,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : 'unknown error'
    });
    throw error;
  }
}
