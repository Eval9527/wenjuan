import type { Metadata } from 'next';
import { cache } from 'react';
import { EditorWorkspace } from '@/components/editor/EditorWorkspace';
import { DatabaseUnavailableNotice } from '@/components/system/DatabaseUnavailableNotice';
import { getPageSurveyScope, getSurveyWorkspaceInScope } from '@/features/demo-mode/access';
import { isDatabaseUnavailableError } from '@/features/persistence/errors';
import { surveyDocumentSchema } from '@/features/survey-schema/schema';
import { createSurveyFromTemplate } from '@/features/survey-schema/templates';

// React shares this promise between metadata and the page only within the request.
const loadEditorPageState = cache(async (surveyId: string) => {
  try {
    const workspace = await getSurveyWorkspaceInScope(surveyId, await getPageSurveyScope());
    if (workspace.status === 'forbidden' || workspace.status === 'missing') return workspace;

    return {
      ...workspace,
      document: surveyDocumentSchema.parse(workspace.document),
      published: workspace.published
        ? { ...workspace.published, document: surveyDocumentSchema.parse(workspace.published.document) }
        : null
    };
  } catch (error) {
    if (isDatabaseUnavailableError(error)) return { status: 'unavailable' as const };
    throw error;
  }
});

export async function generateMetadata({
  params
}: {
  params: Promise<{ surveyId: string }>;
}): Promise<Metadata> {
  const { surveyId } = await params;
  const workspace = await loadEditorPageState(surveyId);
  if (workspace.status === 'unavailable') {
    return {
      title: '演示数据库暂时不可用',
      description: '当前无法读取问卷数据，请稍后刷新重试。',
      robots: { index: false, follow: false }
    };
  }

  const title = workspace.status === 'ready'
    ? `编辑问卷：${(workspace.published?.document ?? workspace.document).title}`
    : '编辑问卷';

  return {
    title,
    description: '在 Wenjuan 编辑器中通过 AI 助手、题型组件和实时预览完善问卷草稿。',
    robots: { index: false, follow: false }
  };
}

export default async function EditorPage({
  params,
  searchParams
}: {
  params: Promise<{ surveyId: string }>;
  searchParams?: Promise<{ aiPrompt?: string; template?: string }>;
}) {
  const { surveyId } = await params;
  const [initialWorkspaceData, query] = await Promise.all([loadEditorPageState(surveyId), searchParams]);
  if (initialWorkspaceData.status === 'unavailable') {
    return <DatabaseUnavailableNotice retryHref={`/editor/${encodeURIComponent(surveyId)}`} />;
  }

  const resolvedSearchParams = query ?? {};
  const initialAiPrompt =
    typeof resolvedSearchParams.aiPrompt === 'string' ? resolvedSearchParams.aiPrompt.trim() : undefined;
  const initialTemplateKey =
    typeof resolvedSearchParams.template === 'string' ? resolvedSearchParams.template.trim() : undefined;

  const hydratedWorkspaceData =
    initialWorkspaceData.status === 'missing'
      ? {
          ...initialWorkspaceData,
          document: createSurveyFromTemplate({
            id: surveyId,
            template: initialAiPrompt ? undefined : initialTemplateKey
          })
        }
      : initialWorkspaceData;

  return (
    <EditorWorkspace
      initialData={hydratedWorkspaceData}
      key={surveyId}
      initialAiPrompt={initialAiPrompt || undefined}
      initialTemplateKey={initialTemplateKey || undefined}
      surveyId={surveyId}
    />
  );
}
