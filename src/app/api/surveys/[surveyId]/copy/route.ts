import { accessForOwner, getRouteSurveyScope, surveyForbiddenResponse } from '@/features/demo-mode/access';
import {
  demoQuotaResponse,
  getDemoRequestContext,
  jsonWithDemoContext,
  type DemoRequestContext
} from '@/features/demo-mode/http';
import { assertSurveyCreateQuota, recordSurveyCreateUsage } from '@/features/demo-mode/quota';
import { createDatabaseUnavailableResponse, isDatabaseUnavailableError } from '@/features/persistence/errors';
import { duplicateSurveyDocument, getSurveyCopySource } from '@/features/persistence/repository';

export async function POST(request: Request, { params }: { params: Promise<{ surveyId: string }> }) {
  const { surveyId } = await params;
  let demoContext: DemoRequestContext | null = null;

  try {
    demoContext = await getDemoRequestContext(request);

    const source = await getSurveyCopySource(surveyId);
    if (source && accessForOwner(source.ownerVisitorId, getRouteSurveyScope(demoContext)) === 'denied') {
      return surveyForbiddenResponse(demoContext);
    }

    if (demoContext) {
      await assertSurveyCreateQuota({
        store: demoContext.store,
        visitorId: demoContext.visitorId
      });
    }

    if (!source) {
      return jsonWithDemoContext({ error: 'Survey draft not found' }, { status: 404 }, demoContext);
    }
    const duplicated = await duplicateSurveyDocument(source.document, demoContext?.visitorId ?? null);

    if (demoContext) {
      await recordSurveyCreateUsage({
        store: demoContext.store,
        visitorId: demoContext.visitorId,
        ipHash: demoContext.ipHash,
        surveyId: duplicated.surveyId
      });
    }

    return jsonWithDemoContext(
      { surveyId: duplicated.surveyId, document: duplicated.document },
      { status: 201 },
      demoContext
    );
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
