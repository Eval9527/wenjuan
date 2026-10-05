import { getRouteSurveyScope, listSurveysInScope, resolveSurveyAccess } from '@/features/demo-mode/access';
import {
  demoQuotaResponse,
  getDemoRequestContext,
  jsonWithDemoContext,
  type DemoRequestContext
} from '@/features/demo-mode/http';
import { assertSurveyCreateQuota, recordSurveyCreateUsage } from '@/features/demo-mode/quota';
import { createDatabaseUnavailableResponse, isDatabaseUnavailableError } from '@/features/persistence/errors';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import { saveSurveyDraft } from '@/features/persistence/repository';

function createShortSurveyId() {
  return `wj-${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
}

export async function GET(request: Request) {
  try {
    const demoContext = await getDemoRequestContext(request);

    return jsonWithDemoContext(
      { surveys: await listSurveysInScope(getRouteSurveyScope(demoContext)) },
      undefined,
      demoContext
    );
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return createDatabaseUnavailableResponse();
    }

    throw error;
  }
}

export async function POST(request: Request) {
  let demoContext: DemoRequestContext | null = null;

  try {
    demoContext = await getDemoRequestContext(request);
    const body = await request.json().catch(() => ({}));
    const surveyId =
      typeof body?.surveyId === 'string' && body.surveyId.trim() ? body.surveyId.trim() : createShortSurveyId();

    // saveSurveyDraft upserts, so an explicit id must not be allowed to reset an existing survey.
    if ((await resolveSurveyAccess(surveyId, getRouteSurveyScope(demoContext))) !== 'missing') {
      return jsonWithDemoContext({ error: 'Survey already exists' }, { status: 409 }, demoContext);
    }

    if (demoContext) {
      await assertSurveyCreateQuota({
        store: demoContext.store,
        visitorId: demoContext.visitorId
      });
    }

    const document = createEmptySurvey({ id: surveyId });
    const saved = await saveSurveyDraft({
      surveyId,
      version: document.meta.version,
      document,
      ownerVisitorId: demoContext?.visitorId ?? null
    });

    if (demoContext) {
      await recordSurveyCreateUsage({
        store: demoContext.store,
        visitorId: demoContext.visitorId,
        ipHash: demoContext.ipHash,
        surveyId
      });
    }

    return jsonWithDemoContext(saved, { status: 201 }, demoContext);
  } catch (error) {
    const quotaResponse = demoQuotaResponse(error, demoContext);
    if (quotaResponse) {
      return quotaResponse;
    }

    if (isDatabaseUnavailableError(error)) {
      return createDatabaseUnavailableResponse();
    }

    throw error;
  }
}
