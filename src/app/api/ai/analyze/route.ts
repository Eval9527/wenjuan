import { getAiModelCandidates } from '@/features/ai-assistant/model-config';
import {
  aiSurveyInsightsSchema,
  buildBuiltinSurveyInsights,
  generateSurveyInsights,
  SurveyInsightsError
} from '@/features/ai-assistant/response-insights';
import {
  getRouteSurveyScope,
  resolveSurveyAccess,
  surveyForbiddenResponse
} from '@/features/demo-mode/access';
import { getDemoRequestContext, jsonWithDemoContext } from '@/features/demo-mode/http';
import { assertAiQuota, DemoQuotaExceededError, recordAiUsage } from '@/features/demo-mode/quota';
import { getPublishedSurvey, listSurveyResponses } from '@/features/persistence/repository';
import { buildSurveyResponseAnalytics } from '@/features/responses/analytics';
import { redactTextAnswers } from '@/features/responses/redaction';

const BUILTIN_NO_MODEL_NOTICE = '当前未配置 AI 模型，已基于答卷统计自动生成基础洞察。';
const BUILTIN_QUOTA_NOTICE = 'AI 使用超过了演示站限制，已基于答卷统计自动生成基础洞察。';
const EMPTY_RESPONSES_ERROR = '暂时还没有收到答卷，收集答卷后再生成 AI 洞察。';
const UNPUBLISHED_ERROR = '问卷尚未发布，发布并收集答卷后再生成 AI 洞察。';
const GENERIC_ANALYZE_ERROR = 'AI 暂时没能生成答卷洞察，请稍后重试。';

function parseModelSelection(body: unknown) {
  if (!body || typeof body !== 'object' || !('modelSelection' in body)) {
    return 'auto';
  }

  const value = (body as { modelSelection?: unknown }).modelSelection;
  return typeof value === 'string' && value.trim() ? value.trim() : 'auto';
}

export async function POST(request: Request) {
  const demoContext = await getDemoRequestContext(request);
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return jsonWithDemoContext({ error: '请求参数格式不正确。' }, { status: 400 }, demoContext);
  }

  const surveyId = body && typeof body === 'object' && 'surveyId' in body && typeof (body as { surveyId?: unknown }).surveyId === 'string'
    ? (body as { surveyId: string }).surveyId.trim()
    : '';

  if (!surveyId) {
    return jsonWithDemoContext({ error: '缺少问卷 ID。' }, { status: 400 }, demoContext);
  }

  const modelSelection = parseModelSelection(body);
  const access = await resolveSurveyAccess(surveyId, getRouteSurveyScope(demoContext));

  if (access === 'missing') {
    return jsonWithDemoContext({ error: '未找到对应的问卷。' }, { status: 404 }, demoContext);
  }

  if (access === 'denied') {
    return surveyForbiddenResponse(demoContext);
  }

  const publishedSurvey = await getPublishedSurvey(surveyId);
  if (!publishedSurvey) {
    return jsonWithDemoContext({ error: UNPUBLISHED_ERROR }, { status: 400 }, demoContext);
  }

  const responses = await listSurveyResponses(surveyId);
  if (responses.length === 0) {
    return jsonWithDemoContext({ error: EMPTY_RESPONSES_ERROR }, { status: 400 }, demoContext);
  }

  const hideTextAnswers = access === 'read';
  const safeResponses = hideTextAnswers
    ? redactTextAnswers(publishedSurvey.document, responses)
    : responses;
  const analytics = buildSurveyResponseAnalytics(publishedSurvey.document, safeResponses);

  if (getAiModelCandidates().length === 0) {
    const builtin = buildBuiltinSurveyInsights(publishedSurvey.document, analytics, {
      hideTextAnswers,
      notice: BUILTIN_NO_MODEL_NOTICE
    });
    return jsonWithDemoContext(aiSurveyInsightsSchema.parse(builtin), undefined, demoContext);
  }

  try {
    if (demoContext) {
      await assertAiQuota({ store: demoContext.store, ipHash: demoContext.ipHash });
    }
  } catch (error) {
    if (error instanceof DemoQuotaExceededError && error.code === 'AI_DAILY_LIMIT') {
      const builtin = buildBuiltinSurveyInsights(publishedSurvey.document, analytics, {
        hideTextAnswers,
        notice: BUILTIN_QUOTA_NOTICE
      });
      return jsonWithDemoContext(aiSurveyInsightsSchema.parse(builtin), undefined, demoContext);
    }

    if (error instanceof DemoQuotaExceededError) {
      return jsonWithDemoContext(
        { error: error.userMessage, code: error.code },
        { status: error.status },
        demoContext
      );
    }

    throw error;
  }

  try {
    const insights = await generateSurveyInsights({
      document: publishedSurvey.document,
      analytics,
      hideTextAnswers,
      modelSelection,
      signal: request.signal
    });

    if (insights.source === 'ai' && demoContext) {
      await recordAiUsage({
        store: demoContext.store,
        visitorId: demoContext.visitorId,
        ipHash: demoContext.ipHash
      });
    }

    return jsonWithDemoContext(aiSurveyInsightsSchema.parse(insights), undefined, demoContext);
  } catch (error) {
    if (error instanceof SurveyInsightsError) {
      const status =
        error.code === 'invalid-selection'
          ? 400
          : error.code === 'aborted'
            ? 499
            : error.code === 'timeout'
              ? 504
              : 502;

      return jsonWithDemoContext({ error: error.message }, { status }, demoContext);
    }

    return jsonWithDemoContext({ error: GENERIC_ANALYZE_ERROR }, { status: 502 }, demoContext);
  }
}
