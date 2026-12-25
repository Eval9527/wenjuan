import {
  accessForOwner,
  getRouteSurveyScope,
  getSurveyWorkspaceInScope,
  resolveSurveyAccess,
  sampleReadOnlyResponse,
  surveyForbiddenResponse
} from '@/features/demo-mode/access';
import {
  demoQuotaResponse,
  getDemoRequestContext,
  jsonWithDemoContext,
  type DemoRequestContext
} from '@/features/demo-mode/http';
import { assertSurveyCreateQuota, recordSurveyCreateUsage } from '@/features/demo-mode/quota';
import { surveyDocumentSchema } from '@/features/survey-schema/schema';
import { createDatabaseUnavailableResponse, isDatabaseUnavailableError } from '@/features/persistence/errors';
import {
  deleteSurvey,
  getSurveyMeta,
  saveSurveyDraft,
  setSurveyCollectionClosed
} from '@/features/persistence/repository';

export async function GET(request: Request, { params }: { params: Promise<{ surveyId: string }> }) {
  const { surveyId } = await params;

  try {
    const demoContext = await getDemoRequestContext(request);
    const { status, ...workspace } = await getSurveyWorkspaceInScope(surveyId, getRouteSurveyScope(demoContext));

    if (status === 'forbidden') {
      return surveyForbiddenResponse(demoContext);
    }

    if (status === 'missing') {
      return jsonWithDemoContext({ error: 'Survey draft not found' }, { status: 404 }, demoContext);
    }

    return jsonWithDemoContext(workspace, undefined, demoContext);
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return createDatabaseUnavailableResponse();
    }

    throw error;
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ surveyId: string }> }) {
  const { surveyId } = await params;
  let demoContext: DemoRequestContext | null = null;

  try {
    demoContext = await getDemoRequestContext(request);
    const meta = await getSurveyMeta(surveyId);
    const access = meta ? accessForOwner(meta.ownerVisitorId, getRouteSurveyScope(demoContext)) : 'missing';

    if (access === 'denied') {
      return surveyForbiddenResponse(demoContext);
    }

    if (access === 'read') {
      return sampleReadOnlyResponse(demoContext);
    }

    if (meta?.publishedVersion != null) {
      return jsonWithDemoContext(
        { error: 'Published survey is read only. Duplicate it before editing.' },
        { status: 409 },
        demoContext
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = surveyDocumentSchema.safeParse(body?.document);

    if (!parsed.success) {
      return jsonWithDemoContext({ error: 'Invalid survey document' }, { status: 400 }, demoContext);
    }

    // The editor creates a survey lazily on first save, so a missing survey counts
    // against the visitor's creation quota just like POST /api/surveys.
    const isCreating = access === 'missing';

    if (isCreating && demoContext) {
      await assertSurveyCreateQuota({ store: demoContext.store, visitorId: demoContext.visitorId });
    }

    const saved = await saveSurveyDraft({
      surveyId,
      version: parsed.data.meta.version,
      document: parsed.data,
      ownerVisitorId: demoContext?.visitorId ?? null
    });

    if (isCreating && demoContext) {
      await recordSurveyCreateUsage({
        store: demoContext.store,
        visitorId: demoContext.visitorId,
        ipHash: demoContext.ipHash,
        surveyId
      });
    }

    return jsonWithDemoContext(saved, undefined, demoContext);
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

export async function PATCH(request: Request, { params }: { params: Promise<{ surveyId: string }> }) {
  const { surveyId } = await params;

  try {
    const demoContext = await getDemoRequestContext(request);
    const meta = await getSurveyMeta(surveyId);
    if (!meta) {
      return jsonWithDemoContext({ error: 'Survey not found' }, { status: 404 }, demoContext);
    }
    const access = accessForOwner(meta.ownerVisitorId, getRouteSurveyScope(demoContext));

    if (access === 'denied') {
      return surveyForbiddenResponse(demoContext);
    }

    if (access === 'read') {
      return sampleReadOnlyResponse(demoContext);
    }

    const body = await request.json().catch(() => null);
    if (typeof body?.closed !== 'boolean') {
      return jsonWithDemoContext({ error: 'Invalid closed status' }, { status: 400 }, demoContext);
    }

    if (meta.publishedVersion === null) {
      return jsonWithDemoContext({ error: '仅已发布问卷支持停止或恢复收集。' }, { status: 400 }, demoContext);
    }

    const updated = await setSurveyCollectionClosed(surveyId, body.closed);
    if (!updated) {
      return jsonWithDemoContext({ error: '仅已发布问卷支持停止或恢复收集。' }, { status: 400 }, demoContext);
    }

    return jsonWithDemoContext(updated, undefined, demoContext);
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return createDatabaseUnavailableResponse();
    }

    throw error;
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ surveyId: string }> }) {
  const { surveyId } = await params;

  try {
    const demoContext = await getDemoRequestContext(request);
    const access = await resolveSurveyAccess(surveyId, getRouteSurveyScope(demoContext));

    if (access === 'denied') {
      return surveyForbiddenResponse(demoContext);
    }

    if (access === 'read') {
      return sampleReadOnlyResponse(demoContext);
    }

    if (access === 'missing') {
      return jsonWithDemoContext({ error: 'Survey not found' }, { status: 404 }, demoContext);
    }

    const deleted = await deleteSurvey(surveyId);
    if (!deleted) {
      return jsonWithDemoContext({ error: 'Survey not found' }, { status: 404 }, demoContext);
    }

    return jsonWithDemoContext({ deleted: true, surveyId }, undefined, demoContext);
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return createDatabaseUnavailableResponse();
    }

    throw error;
  }
}
