import { accessForOwner, getRouteSurveyScope, surveyForbiddenResponse } from '@/features/demo-mode/access';
import { getDemoRequestContext, jsonWithDemoContext } from '@/features/demo-mode/http';
import { createDatabaseUnavailableResponse, isDatabaseUnavailableError } from '@/features/persistence/errors';
import { getPublishedSurveyWithMeta, listSurveyResponses } from '@/features/persistence/repository';
import { buildResponsesCsv } from '@/features/responses/export-csv';

function csvDisposition(title: string) {
  const cleaned = title.trim().replace(/[\\/:*?"<>|\r\n]+/g, '-');
  const filename = cleaned ? `${cleaned}-答卷数据.csv` : 'wenjuan-responses.csv';
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="responses.csv"; filename*=UTF-8''${encoded}`;
}

export async function GET(request: Request, { params }: { params: Promise<{ surveyId: string }> }) {
  const { surveyId } = await params;

  try {
    const demoContext = await getDemoRequestContext(request);
    const snapshot = await getPublishedSurveyWithMeta(surveyId);
    const access = snapshot ? accessForOwner(snapshot.ownerVisitorId, getRouteSurveyScope(demoContext)) : 'missing';
    if (access === 'denied') return surveyForbiddenResponse(demoContext);

    const published = snapshot?.published;
    if (!published) {
      return jsonWithDemoContext({ error: 'Published survey not found' }, { status: 404 }, demoContext);
    }

    const responses = await listSurveyResponses(surveyId);
    const csv = buildResponsesCsv(published.document, responses, { hideTextAnswers: access === 'read' });
    const headers = new Headers({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': csvDisposition(published.document.title),
      'Cache-Control': 'no-store'
    });
    if (demoContext?.setCookie) headers.append('Set-Cookie', demoContext.setCookie);
    return new Response(csv, { status: 200, headers });
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return createDatabaseUnavailableResponse();
    }
    throw error;
  }
}
