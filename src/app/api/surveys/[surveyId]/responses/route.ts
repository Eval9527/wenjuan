import { getRouteSurveyScope, resolveSurveyAccess, surveyForbiddenResponse } from '@/features/demo-mode/access';
import { getDemoModeConfig } from '@/features/demo-mode/config';
import {
  demoQuotaResponse,
  getDemoRequestContext,
  jsonWithDemoContext,
  type DemoRequestContext
} from '@/features/demo-mode/http';
import { assertSubmitQuota, recordSubmitUsage } from '@/features/demo-mode/quota';
import { createDatabaseUnavailableResponse, isDatabaseUnavailableError } from '@/features/persistence/errors';
import {
  getPublishedSurvey,
  listSurveyResponses,
  submitSurveyResponse,
  SURVEY_CLOSED_CODE,
  SURVEY_CLOSED_MESSAGE,
  SurveyCollectionClosedError
} from '@/features/persistence/repository';
import { trimRollingSampleResponses } from '@/features/demo-mode/samples';
import { redactTextAnswers } from '@/features/responses/redaction';
import { validateSurveyAnswers } from '@/features/responses/validation';

function getLimit(request: Request) {
  const url = new URL(request.url);
  const raw = Number(url.searchParams.get('limit') ?? '5');

  if (!Number.isFinite(raw) || raw < 1) {
    return 5;
  }

  return Math.min(Math.floor(raw), 20);
}

export async function GET(request: Request, { params }: { params: Promise<{ surveyId: string }> }) {
  const { surveyId } = await params;

  try {
    const demoContext = await getDemoRequestContext(request);

    const access = await resolveSurveyAccess(surveyId, getRouteSurveyScope(demoContext));

    if (access === 'denied') {
      return surveyForbiddenResponse(demoContext);
    }

    const published = await getPublishedSurvey(surveyId);

    if (!published) {
      return jsonWithDemoContext({ error: 'Published survey not found' }, { status: 404 }, demoContext);
    }

    if (published.closedAt) {
      return jsonWithDemoContext(
        { error: SURVEY_CLOSED_MESSAGE, code: SURVEY_CLOSED_CODE },
        { status: 403 },
        demoContext
      );
    }

    const responses = await listSurveyResponses(surveyId);
    const recent = responses.slice(0, getLimit(request));

    return jsonWithDemoContext({
      responseCount: responses.length,
      responses: access === 'read' ? redactTextAnswers(published.document, recent) : recent
    }, undefined, demoContext);
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return createDatabaseUnavailableResponse();
    }

    throw error;
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ surveyId: string }> }) {
  const { surveyId } = await params;
  let demoContext: DemoRequestContext | null = null;

  try {
    demoContext = await getDemoRequestContext(request);
    const body = await request.json().catch(() => null);
    const published = await getPublishedSurvey(surveyId);

    if (!published) {
      return jsonWithDemoContext({ error: 'Published survey not found' }, { status: 404 }, demoContext);
    }

    if (published.closedAt) {
      return jsonWithDemoContext(
        { error: SURVEY_CLOSED_MESSAGE, code: SURVEY_CLOSED_CODE },
        { status: 403 },
        demoContext
      );
    }

    const validation = validateSurveyAnswers(published.document, body?.answers ?? {});

    if (!validation.ok) {
      return jsonWithDemoContext({ error: validation.error, code: 'INVALID_ANSWERS' }, { status: 400 }, demoContext);
    }

    if (demoContext) {
      await assertSubmitQuota({
        store: demoContext.store,
        visitorId: demoContext.visitorId,
        ipHash: demoContext.ipHash,
        surveyId
      });

      const existingResponses = await listSurveyResponses(surveyId);
      if (existingResponses.length >= getDemoModeConfig().maxResponsesPerSurvey) {
        return jsonWithDemoContext(
          { error: '当前问卷已达到演示站答卷上限。', code: 'SURVEY_RESPONSE_LIMIT' },
          { status: 429 },
          demoContext
        );
      }
    }

    const response = await submitSurveyResponse(surveyId, validation.answers);
    const responseCount = await trimRollingSampleResponses(surveyId, await listSurveyResponses(surveyId));

    if (demoContext) {
      await recordSubmitUsage({
        store: demoContext.store,
        visitorId: demoContext.visitorId,
        ipHash: demoContext.ipHash,
        surveyId
      });
    }

    return jsonWithDemoContext({
      responseId: response.id,
      responseCount,
      submittedAt: response.submittedAt
    }, undefined, demoContext);
  } catch (error) {
    const quotaResponse = demoQuotaResponse(error, demoContext);
    if (quotaResponse) {
      return quotaResponse;
    }

    if (error instanceof SurveyCollectionClosedError) {
      return jsonWithDemoContext(
        { error: error.message, code: error.code },
        { status: 403 },
        demoContext
      );
    }

    if (error instanceof Error && error.message === 'Published survey not found') {
      return jsonWithDemoContext({ error: 'Published survey not found' }, { status: 404 }, demoContext);
    }

    if (isDatabaseUnavailableError(error)) {
      return createDatabaseUnavailableResponse();
    }

    throw error;
  }
}
