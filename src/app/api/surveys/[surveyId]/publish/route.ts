import {
  getRouteSurveyScope,
  resolveSurveyAccess,
  sampleReadOnlyResponse,
  surveyForbiddenResponse
} from '@/features/demo-mode/access';
import { getDemoRequestContext, jsonWithDemoContext } from '@/features/demo-mode/http';
import { createDatabaseUnavailableResponse, isDatabaseUnavailableError } from '@/features/persistence/errors';
import { publishSurveyDraft } from '@/features/persistence/repository';

export async function POST(request: Request, { params }: { params: Promise<{ surveyId: string }> }) {
  const { surveyId } = await params;

  try {
    const demoContext = await getDemoRequestContext(request);
    const access = demoContext ? await resolveSurveyAccess(surveyId, getRouteSurveyScope(demoContext)) : 'manage';

    if (access === 'denied') {
      return surveyForbiddenResponse(demoContext);
    }

    if (access === 'read') {
      return sampleReadOnlyResponse(demoContext);
    }

    if (access === 'missing') {
      return jsonWithDemoContext({ error: 'Survey draft not found' }, { status: 404 }, demoContext);
    }

    const published = await publishSurveyDraft(surveyId);
    return jsonWithDemoContext(published, undefined, demoContext);
  } catch (error) {
    if (error instanceof Error && error.message === 'Survey draft not found') {
      return Response.json({ error: 'Survey draft not found' }, { status: 404 });
    }

    if (isDatabaseUnavailableError(error)) {
      return createDatabaseUnavailableResponse();
    }

    throw error;
  }
}
