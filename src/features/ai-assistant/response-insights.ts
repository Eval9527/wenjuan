import { z } from 'zod';
import { getAiModelCandidates, type AiModelCandidate } from '@/features/ai-assistant/model-config';
import type { QuestionAnalytics, SurveyResponseAnalytics } from '@/features/responses/analytics';
import type { SurveyDocument } from '@/features/survey-schema/schema';

const MAX_OPEN_TEXT_SAMPLES = 30;
const MAX_OPEN_TEXT_LENGTH = 200;
const AUTO_MODEL_TIMEOUT_MS = 30_000;
const SINGLE_MODEL_TIMEOUT_MS = 45_000;
const AUTO_MAX_MODEL_SWITCHES = 3;

const openTextThemeSchema = z.object({
  theme: z.string().min(1),
  summary: z.string().min(1),
  count: z.number().int().nonnegative().optional()
});

export const aiSurveyInsightsSchema = z.object({
  headline: z.string().min(1),
  summary: z.string().min(1),
  keyFindings: z.array(z.string().min(1)),
  openTextThemes: z.array(openTextThemeSchema),
  recommendations: z.array(z.string().min(1)),
  source: z.enum(['ai', 'builtin']),
  modelAlias: z.string().min(1).optional(),
  notice: z.string().min(1).optional(),
  analyzedResponseCount: z.number().int().nonnegative()
});

export type AiSurveyInsights = z.infer<typeof aiSurveyInsightsSchema>;

const aiModelInsightsDraftSchema = z.object({
  headline: z.string().trim().min(1),
  summary: z.string().trim().min(1),
  keyFindings: z.array(z.string().trim().min(1)).default([]),
  openTextThemes: z.array(z.object({
    theme: z.string().trim().min(1),
    summary: z.string().trim().min(1),
    count: z.number().int().nonnegative().optional()
  })).default([]),
  recommendations: z.array(z.string().trim().min(1)).default([])
});

const aiSurveyInsightsJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    headline: { type: 'string', description: '一句话核心结论' },
    summary: { type: 'string', description: '2-3 句整体调研摘要' },
    keyFindings: {
      type: 'array',
      items: { type: 'string' },
      description: '关键数据发现列表'
    },
    openTextThemes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          theme: { type: 'string' },
          summary: { type: 'string' },
          count: { type: 'integer', minimum: 0 }
        },
        required: ['theme', 'summary']
      },
      description: '开放文本反馈主题归类（无开放文本时返回空数组）'
    },
    recommendations: {
      type: 'array',
      items: { type: 'string' },
      description: '可执行的行动建议列表'
    }
  },
  required: ['headline', 'summary', 'keyFindings', 'openTextThemes', 'recommendations']
} as const;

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

export type SurveyInsightsErrorCode =
  | 'aborted'
  | 'timeout'
  | 'invalid-selection'
  | 'no-models'
  | 'upstream-error'
  | 'invalid-response'
  | 'unknown';

export class SurveyInsightsError extends Error {
  constructor(message: string, public code: SurveyInsightsErrorCode = 'invalid-response') {
    super(message);
    this.name = 'SurveyInsightsError';
  }
}

function normalizeBaseUrl(baseUrl: string) {
  return baseUrl.replace(/\/+$/, '');
}

function getTopChoiceOption(question: Extract<QuestionAnalytics, { options: unknown }>) {
  const candidates = [
    ...question.options,
    ...question.unknownOptions.map((option) => ({
      ...option,
      label: `其他：${option.label}`
    }))
  ].filter((option) => option.count > 0);

  if (!candidates.length) {
    return null;
  }

  return candidates.sort((left, right) => right.count - left.count)[0] ?? null;
}

export function buildBuiltinSurveyInsights(
  document: SurveyDocument,
  analytics: SurveyResponseAnalytics,
  options?: { hideTextAnswers?: boolean; notice?: string }
): AiSurveyInsights {
  const hideTextAnswers = options?.hideTextAnswers === true;
  const responseCount = analytics.responseCount;
  const keyFindings: string[] = [];
  const recommendations: string[] = [];
  const openTextThemes: AiSurveyInsights['openTextThemes'] = [];

  let totalTextAnswers = 0;
  let textQuestionCount = 0;
  let topChoiceHighlight: { questionLabel: string; optionLabel: string; percentage: number; count: number } | null = null;
  let firstRatingHighlight: { questionLabel: string; average: number; maxRating: number; answeredCount: number } | null = null;
  let highEmptyQuestionLabel: string | null = null;
  let highEmptyRate = 0;
  let npsHighlight: string | undefined;
  let numberHighlight: string | undefined;

  for (const question of analytics.questions) {
    if (responseCount > 0) {
      const emptyRate = question.emptyCount / responseCount;
      if (emptyRate >= 0.3 && emptyRate > highEmptyRate) {
        highEmptyRate = emptyRate;
        highEmptyQuestionLabel = question.label;
      }
    }

    if (question.type === 'date') {
      keyFindings.push(`「${question.label}」共收到 ${question.answerCount} 个有效日期，${question.emptyCount} 人未填写。`);
      continue;
    }

    if (question.type === 'number') {
      if (question.average === null) {
        keyFindings.push(`「${question.label}」暂无有效数字。`);
      } else {
        const finding = `「${question.label}」均值为 ${Number(question.average.toFixed(2))}，最小值 ${question.min}，最大值 ${question.max}。`;
        keyFindings.push(finding);
        numberHighlight ??= finding;
      }
      continue;
    }

    if (question.type === 'nps') {
      if (question.npsScore === null) {
        keyFindings.push(`「${question.label}」暂无有效推荐评分。`);
      } else {
        const finding = `「${question.label}」NPS 得分为 ${question.npsScore}，推荐者占 ${question.promoters.percentage}%，中立者占 ${question.passives.percentage}%，贬损者占 ${question.detractors.percentage}%。`;
        keyFindings.push(finding);
        npsHighlight ??= finding;
      }
      continue;
    }

    if ('answers' in question) {
      textQuestionCount += 1;
      totalTextAnswers += question.answerCount;
      keyFindings.push(
        hideTextAnswers
          ? `「${question.label}」共收集到 ${question.answerCount} 条文本答复（示例问卷已隐藏具体内容）。`
          : `「${question.label}」共收集到 ${question.answerCount} 条文本答复，${question.emptyCount} 人未填写。`
      );
      continue;
    }

    if (question.type === 'rating') {
      if (question.average !== null) {
        const avgText = question.average.toFixed(1);
        keyFindings.push(
          `「${question.label}」平均分为 ${avgText} / ${question.maxRating} 分（共 ${question.answeredCount} 人评分）。`
        );
        if (!firstRatingHighlight) {
          firstRatingHighlight = {
            questionLabel: question.label,
            average: question.average,
            maxRating: question.maxRating,
            answeredCount: question.answeredCount
          };
        }
        if (question.average / question.maxRating < 0.7) {
          recommendations.push(`「${question.label}」均分偏低（${avgText}/${question.maxRating}），建议结合低分人群的反馈定位首要改进点。`);
        } else {
          recommendations.push(`「${question.label}」整体评价良好（${avgText}/${question.maxRating}），可继续巩固优势体验并关注少数低分样本。`);
        }
      } else {
        keyFindings.push(`「${question.label}」暂无有效评分。`);
      }
      continue;
    }

    const topOption = getTopChoiceOption(question);
    if (topOption) {
      keyFindings.push(
        `「${question.label}」最高票选项为「${topOption.label}」，共 ${topOption.count} 票（占全部答卷 ${topOption.percentage}%，${question.answeredCount} 人作答）。`
      );
      if (!topChoiceHighlight || topOption.percentage > topChoiceHighlight.percentage) {
        topChoiceHighlight = {
          questionLabel: question.label,
          optionLabel: topOption.label,
          percentage: topOption.percentage,
          count: topOption.count
        };
      }
      if (topOption.percentage >= 50) {
        recommendations.push(`围绕「${question.label}」中最集中的选项「${topOption.label}」（${topOption.percentage}%）优先配置资源或跟进方案。`);
      }
    } else {
      keyFindings.push(`「${question.label}」暂无有效选择记录。`);
    }
  }

  if (textQuestionCount > 0) {
    if (hideTextAnswers) {
      openTextThemes.push({
        theme: '开放文本反馈（已脱敏）',
        summary: '示例问卷仅统计文本答复数量，不向模型发送或展示具体内容。',
        ...(totalTextAnswers > 0 ? { count: totalTextAnswers } : {})
      });
    } else if (totalTextAnswers > 0) {
      openTextThemes.push({
        theme: '开放文本反馈汇总',
        summary: `共收到 ${totalTextAnswers} 条文本答复（覆盖 ${textQuestionCount} 道开放题），配置外部 AI 模型后可自动归类具体主题。`,
        count: totalTextAnswers
      });
    }
  }

  if (highEmptyQuestionLabel) {
    recommendations.push(
      `「${highEmptyQuestionLabel}」未作答比例达 ${Math.round(highEmptyRate * 100)}%，建议检查题干清晰度或精简问卷长度。`
    );
  }

  if (responseCount < 10) {
    recommendations.push(`当前样本量仅 ${responseCount} 份，结论仍存在波动，建议继续收集更多答卷以提升统计稳定性。`);
  }

  if (recommendations.length === 0) {
    recommendations.push('可导出 CSV 对交叉维度做进一步核对，并针对重点题目补充跟进回访。');
  }

  const headline = firstRatingHighlight
    ? `已分析 ${responseCount} 份答卷，「${firstRatingHighlight.questionLabel}」均分 ${firstRatingHighlight.average.toFixed(1)} / ${firstRatingHighlight.maxRating}`
    : topChoiceHighlight
      ? `已分析 ${responseCount} 份答卷，「${topChoiceHighlight.questionLabel}」中「${topChoiceHighlight.optionLabel}」占比最高（${topChoiceHighlight.percentage}%）`
      : `「${document.title}」已回收 ${responseCount} 份答卷，覆盖 ${analytics.questions.length} 道统计题`;

  const summaryParts = [
    `本次统计基于「${document.title}」已回收的 ${responseCount} 份答卷，共涵盖 ${analytics.questions.length} 道可统计题目。`
  ];
  if (npsHighlight) summaryParts.push(npsHighlight);
  if (numberHighlight) summaryParts.push(numberHighlight);
  if (topChoiceHighlight) {
    summaryParts.push(
      `选择题中，关注度最高的是「${topChoiceHighlight.questionLabel}」下的「${topChoiceHighlight.optionLabel}」（${topChoiceHighlight.count} 票，占比 ${topChoiceHighlight.percentage}%）。`
    );
  }
  if (firstRatingHighlight) {
    summaryParts.push(
      `评分题「${firstRatingHighlight.questionLabel}」平均得分为 ${firstRatingHighlight.average.toFixed(1)} / ${firstRatingHighlight.maxRating} 分。`
    );
  }
  if (textQuestionCount > 0) {
    summaryParts.push(
      hideTextAnswers
        ? `问卷包含 ${textQuestionCount} 道开放文本题，为保护示例隐私未展示具体内容。`
        : `问卷包含 ${textQuestionCount} 道开放文本题，累计收到 ${totalTextAnswers} 条文本答复。`
    );
  }

  return aiSurveyInsightsSchema.parse({
    headline,
    summary: summaryParts.join(''),
    keyFindings: keyFindings.slice(0, 6),
    openTextThemes,
    recommendations: recommendations.slice(0, 4),
    source: 'builtin',
    ...(options?.notice ? { notice: options.notice } : {}),
    analyzedResponseCount: responseCount
  });
}

function buildCompactPromptPayload(
  document: SurveyDocument,
  analytics: SurveyResponseAnalytics,
  hideTextAnswers: boolean
) {
  let remainingOpenTextBudget = hideTextAnswers ? 0 : MAX_OPEN_TEXT_SAMPLES;

  const questions = analytics.questions.map((question) => {
    if (question.type === 'date') {
      const dates = [...question.answers].sort();
      return {
        type: question.type, label: question.label, answerCount: question.answerCount, emptyCount: question.emptyCount,
        earliest: dates[0] ?? null, latest: dates.at(-1) ?? null
      };
    }
    if (question.type === 'number') {
      const { type, label, answeredCount, emptyCount, min, max, average } = question;
      return { type, label, answeredCount, emptyCount, min, max, average };
    }
    if (question.type === 'nps') {
      const { type, label, answeredCount, emptyCount, npsScore, average, detractors, passives, promoters, distribution } = question;
      return { type, label, answeredCount, emptyCount, npsScore, average, detractors, passives, promoters, distribution };
    }
    if ('answers' in question) {
      if (hideTextAnswers) {
        return {
          label: question.label,
          type: question.type,
          answerCount: question.answerCount,
          emptyCount: question.emptyCount,
          textHidden: true
        };
      }

      const takeCount = Math.min(question.answers.length, remainingOpenTextBudget);
      const sampleAnswers = question.answers
        .slice(0, takeCount)
        .map((answer) => answer.slice(0, MAX_OPEN_TEXT_LENGTH));
      remainingOpenTextBudget -= takeCount;

      return {
        label: question.label,
        type: question.type,
        answerCount: question.answerCount,
        emptyCount: question.emptyCount,
        sampleAnswers
      };
    }

    if (question.type === 'rating') {
      return {
        label: question.label,
        type: question.type,
        maxRating: question.maxRating,
        answeredCount: question.answeredCount,
        emptyCount: question.emptyCount,
        average: question.average !== null ? Number(question.average.toFixed(2)) : null,
        distribution: question.distribution
      };
    }

    return {
      label: question.label,
      type: question.type,
      answeredCount: question.answeredCount,
      emptyCount: question.emptyCount,
      options: [
        ...question.options,
        ...question.unknownOptions.map((option) => ({
          label: `其他：${option.label}`,
          count: option.count,
          percentage: option.percentage
        }))
      ]
    };
  });

  return {
    title: document.title,
    ...(document.description ? { description: document.description } : {}),
    responseCount: analytics.responseCount,
    hideTextAnswers,
    questions
  };
}

function buildSystemPrompt() {
  return [
    '你是 Wenjuan 问卷平台的资深调研分析助手。',
    '请根据提供的问卷标题、各题统计数据和可选的开放文本样本，生成结构化中文调研洞察。',
    '严格只输出一个 JSON 对象，不要输出 Markdown 代码块围栏以外的任何多余文字、解释或寒暄。',
    'JSON 字段结构必须为：',
    '{"headline":"一句话核心结论","summary":"2-3 句整体摘要","keyFindings":["关键发现..."],"openTextThemes":[{"theme":"主题名称","summary":"归类说明","count":3}],"recommendations":["可执行建议..."]}',
    '要求：所有结论必须忠实于输入统计数字，不要编造样本中不存在的数据；若没有开放文本样本，openTextThemes 返回空数组。'
  ].join('\n');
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

function extractJsonObject(text: string) {
  const trimmed = text.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const withoutFence = fencedMatch?.[1]?.trim() ?? trimmed;
  const start = withoutFence.indexOf('{');
  const end = withoutFence.lastIndexOf('}');

  if (start === -1 || end === -1 || end <= start) {
    throw new SurveyInsightsError('AI 没有返回有效的 JSON 分析结果', 'invalid-response');
  }

  return withoutFence.slice(start, end + 1);
}

function parseInsightsFromCompletion(content: string) {
  let raw: unknown;
  try {
    raw = JSON.parse(extractJsonObject(content)) as unknown;
  } catch (error) {
    if (error instanceof SurveyInsightsError) {
      throw error;
    }
    throw new SurveyInsightsError('AI 返回的洞察 JSON 无法解析', 'invalid-response');
  }

  const parsed = aiModelInsightsDraftSchema.safeParse(raw);
  if (!parsed.success) {
    throw new SurveyInsightsError('AI 返回的洞察结构不符合要求', 'invalid-response');
  }

  return parsed.data;
}

function buildInsightsRequest(candidate: AiModelCandidate, userPrompt: string) {
  const baseUrl = normalizeBaseUrl(candidate.baseUrl);
  const systemPrompt = buildSystemPrompt();

  if (candidate.api === 'google-generate-content') {
    return {
      url: `${baseUrl}/models/${encodeURIComponent(candidate.model)}:generateContent`,
      init: {
        method: 'POST',
        headers: {
          ...candidate.headers,
          'Content-Type': 'application/json',
          'X-goog-api-key': candidate.apiKey
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }]
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: userPrompt }]
            }
          ],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 4_096,
            thinkingConfig: {
              thinkingLevel: 'minimal'
            },
            responseMimeType: 'application/json',
            responseJsonSchema: aiSurveyInsightsJsonSchema
          }
        })
      } satisfies RequestInit
    };
  }

  return {
    url: `${baseUrl}/chat/completions`,
    init: {
      method: 'POST',
      headers: {
        ...candidate.headers,
        'Content-Type': 'application/json',
        Authorization: `Bearer ${candidate.apiKey}`
      },
      body: JSON.stringify({
        model: candidate.model,
        stream: false,
        temperature: 0.3,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ]
      })
    } satisfies RequestInit
  };
}

function parseProviderResponse(candidate: AiModelCandidate, payload: unknown) {
  if (candidate.api === 'google-generate-content') {
    const completion = googleGenerateContentSchema.safeParse(payload);
    if (!completion.success) {
      throw new SurveyInsightsError('Google AI 响应不是 generateContent 格式', 'invalid-response');
    }
    return normalizeCompletionContent(completion.data.candidates[0]?.content?.parts);
  }

  const completion = openAiChatCompletionSchema.safeParse(payload);
  if (!completion.success) {
    throw new SurveyInsightsError('AI 响应不是 OpenAI-compatible chat/completions 格式', 'invalid-response');
  }
  return normalizeCompletionContent(completion.data.choices[0]?.message?.content);
}

async function requestCandidateInsights({
  candidate,
  userPrompt,
  timeoutMs,
  signal,
  fetchImpl
}: {
  candidate: AiModelCandidate;
  userPrompt: string;
  timeoutMs: number;
  signal?: AbortSignal;
  fetchImpl: typeof fetch;
}) {
  const controller = new AbortController();
  const abortUpstream = () => controller.abort();
  if (signal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener('abort', abortUpstream, { once: true });
  }
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const request = buildInsightsRequest(candidate, userPrompt);
    const response = await fetchImpl(request.url, {
      ...request.init,
      signal: controller.signal
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new SurveyInsightsError(
        `AI 服务返回 ${response.status}${detail ? `：${detail.slice(0, 200)}` : ''}`,
        'upstream-error'
      );
    }

    const content = parseProviderResponse(candidate, await response.json());
    if (!content.trim()) {
      throw new SurveyInsightsError('AI 返回洞察内容为空', 'invalid-response');
    }

    return parseInsightsFromCompletion(content);
  } catch (error) {
    if (error instanceof SurveyInsightsError) {
      throw error;
    }

    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new SurveyInsightsError(
        signal?.aborted ? 'AI 洞察生成已中断。' : 'AI 洞察生成超时，请稍后重试。',
        signal?.aborted ? 'aborted' : 'timeout'
      );
    }

    throw new SurveyInsightsError(
      error instanceof Error ? error.message : 'AI 洞察生成失败',
      'unknown'
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abortUpstream);
  }
}

export async function generateSurveyInsights({
  document,
  analytics,
  hideTextAnswers = false,
  modelSelection = 'auto',
  signal,
  fetchImpl = fetch
}: {
  document: SurveyDocument;
  analytics: SurveyResponseAnalytics;
  hideTextAnswers?: boolean;
  modelSelection?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<AiSurveyInsights> {
  const candidates = getAiModelCandidates();
  if (candidates.length === 0) {
    throw new SurveyInsightsError('当前未配置可用的 AI 模型。', 'no-models');
  }

  const userPrompt = JSON.stringify(
    buildCompactPromptPayload(document, analytics, hideTextAnswers),
    null,
    2
  );

  const selection = modelSelection.trim() || 'auto';
  const isAuto = selection === 'auto';

  if (!isAuto) {
    const candidate = candidates.find((item) => item.id === selection);
    if (!candidate) {
      throw new SurveyInsightsError('请选择一个可用的 AI 模型。', 'invalid-selection');
    }

    const draft = await requestCandidateInsights({
      candidate,
      userPrompt,
      timeoutMs: candidate.singleTimeoutMs ?? SINGLE_MODEL_TIMEOUT_MS,
      signal,
      fetchImpl
    });

    return aiSurveyInsightsSchema.parse({
      ...draft,
      source: 'ai',
      modelAlias: candidate.alias,
      analyzedResponseCount: analytics.responseCount
    });
  }

  const attempts = candidates.slice(0, AUTO_MAX_MODEL_SWITCHES + 1);
  let hasTimeout = false;
  let hasNonTimeoutFailure = false;

  for (const candidate of attempts) {
    try {
      const draft = await requestCandidateInsights({
        candidate,
        userPrompt,
        timeoutMs: candidate.autoTimeoutMs ?? AUTO_MODEL_TIMEOUT_MS,
        signal,
        fetchImpl
      });

      return aiSurveyInsightsSchema.parse({
        ...draft,
        source: 'ai',
        modelAlias: candidate.alias,
        analyzedResponseCount: analytics.responseCount
      });
    } catch (error) {
      if (error instanceof SurveyInsightsError && error.code === 'aborted') {
        throw error;
      }

      if (error instanceof SurveyInsightsError && error.code === 'timeout') {
        hasTimeout = true;
        continue;
      }

      hasNonTimeoutFailure = true;
    }
  }

  if (hasTimeout && !hasNonTimeoutFailure) {
    throw new SurveyInsightsError('AI 洞察分析响应超时，请稍后重试。', 'timeout');
  }

  throw new SurveyInsightsError('AI 暂时没能生成答卷洞察，请稍后重试。', 'upstream-error');
}
