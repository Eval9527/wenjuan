import { getDemoModeConfig, isDemoMode } from '@/features/demo-mode/config';
import { jsonWithDemoContext, type DemoRequestContext } from '@/features/demo-mode/http';
import {
  DEMO_SAMPLE_OWNER_ID,
  demoSampleCatalog,
  ensureDemoSamples,
  isDemoSampleOwner
} from '@/features/demo-mode/samples';
import { DEMO_VISITOR_COOKIE_NAME, verifySignedVisitorCookie } from '@/features/demo-mode/visitor';
import { getSurveyOwnership, listSurveyDrafts, type SurveyListItem } from '@/features/persistence/repository';

// Private/local deployments are single-tenant: no isolation. The public demo scopes
// every management action to the signed visitor cookie.
export type SurveyScope =
  | { isolated: false }
  | { isolated: true; visitorId: string | null };

// `read` covers the public sample surveys: viewable, fillable and copyable by anyone,
// editable by no one.
export type SurveyAccess = 'manage' | 'read' | 'missing' | 'denied';

export const SURVEY_FORBIDDEN_CODE = 'SURVEY_FORBIDDEN';
export const SAMPLE_READ_ONLY_CODE = 'SAMPLE_READ_ONLY';

export function getRouteSurveyScope(context: DemoRequestContext | null): SurveyScope {
  return context ? { isolated: true, visitorId: context.visitorId } : { isolated: false };
}

export async function getPageSurveyScope(): Promise<SurveyScope> {
  if (!isDemoMode()) {
    return { isolated: false };
  }

  const { cookies } = await import('next/headers');
  const cookieStore = await cookies();

  return {
    isolated: true,
    visitorId: verifySignedVisitorCookie(cookieStore.get(DEMO_VISITOR_COOKIE_NAME)?.value)
  };
}

// Demo deployments cap responses per survey; private ones have no cap.
export function getScopeResponseLimit(scope: SurveyScope) {
  return scope.isolated ? getDemoModeConfig().maxResponsesPerSurvey : null;
}

export function getScopeOwnerVisitorId(scope: SurveyScope) {
  return scope.isolated ? scope.visitorId : null;
}

export async function resolveSurveyAccess(surveyId: string, scope: SurveyScope): Promise<SurveyAccess> {
  if (scope.isolated) {
    await ensureDemoSamples();
  }

  const ownership = await getSurveyOwnership(surveyId);

  if (!ownership) {
    return 'missing';
  }

  if (!scope.isolated) {
    return 'manage';
  }

  if (isDemoSampleOwner(ownership.ownerVisitorId)) {
    return 'read';
  }

  return scope.visitorId && ownership.ownerVisitorId === scope.visitorId ? 'manage' : 'denied';
}

// The visitor's own surveys first, then the shared samples, so a first visit is never empty.
export async function listSurveysInScope(scope: SurveyScope): Promise<SurveyListItem[]> {
  if (!scope.isolated) {
    return listSurveyDrafts();
  }

  await ensureDemoSamples();

  const own = scope.visitorId ? await listSurveyDrafts({ ownerVisitorId: scope.visitorId }) : [];
  const samples = await listSurveyDrafts({ ownerVisitorId: DEMO_SAMPLE_OWNER_ID });

  const catalogOrder = new Map(demoSampleCatalog.map((sample, index) => [sample.surveyId, index]));
  const orderOf = (surveyId: string) => catalogOrder.get(surveyId) ?? demoSampleCatalog.length;

  return [
    ...own,
    ...samples
      .sort((left, right) => orderOf(left.surveyId) - orderOf(right.surveyId))
      .map((survey) => ({ ...survey, isSample: true }))
  ];
}

export function sampleReadOnlyResponse(context: DemoRequestContext | null) {
  return jsonWithDemoContext(
    { error: '示例问卷不可修改，可以复制为自己的问卷后再编辑。', code: SAMPLE_READ_ONLY_CODE },
    { status: 403 },
    context
  );
}

export function surveyForbiddenResponse(context: DemoRequestContext | null) {
  return jsonWithDemoContext(
    { error: '这份问卷属于其他访客，无法在当前浏览器中管理。', code: SURVEY_FORBIDDEN_CODE },
    { status: 403 },
    context
  );
}
