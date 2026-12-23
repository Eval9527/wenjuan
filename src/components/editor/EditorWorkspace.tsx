'use client';

import Link from 'next/link';
import EditorLoading from '@/app/editor/[surveyId]/loading';
import { DatabaseUnavailableNotice } from '@/components/system/DatabaseUnavailableNotice';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EditorShell, type EditorPersistenceState, type EditorPublishState } from '@/components/editor/EditorShell';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import { surveyDocumentSchema, type SurveyDocument } from '@/features/survey-schema/schema';

const AUTOSAVE_DELAY = 2500;
const PUBLISH_SUCCESS_RETURN_DELAY = 1600;
const TOAST_DURATION = 2200;

function createPublishState(publishedVersion: number | null, hasUnpublishedChanges = false): EditorPublishState {
  if (!publishedVersion) {
    return {
      status: 'idle',
      message: '尚未发布',
      publishedVersion: null
    };
  }

  return {
    status: 'published',
    message: hasUnpublishedChanges ? `已发布 v${publishedVersion}，当前草稿待重新发布` : `已发布 v${publishedVersion}`,
    publishedVersion
  };
}

type WorkspaceProps = {
  surveyId: string;
  initialAiPrompt?: string;
  initialTemplateKey?: string;
};

type EditableWorkspaceData =
  | {
      status: 'ready';
      document: SurveyDocument;
      version: number;
      published: { version: number; publishedAt?: string; document: SurveyDocument } | null;
      responseCount: number;
      readOnly: boolean;
    }
  | { status: 'missing'; document?: SurveyDocument };

export type EditorWorkspaceInitialData =
  | EditableWorkspaceData
  | { status: 'forbidden' }
  | { status: 'unavailable' };

type LoadFailure = { status: 'error'; message: string };

async function fetchWorkspace(surveyId: string): Promise<EditorWorkspaceInitialData | LoadFailure> {
  try {
    const response = await fetch(`/api/surveys/${surveyId}`);
    if (response.status === 404) return { status: 'missing' };
    if (response.status === 403) return { status: 'forbidden' };
    if (!response.ok) throw new Error('Survey load failed');

    const payload = await response.json();
    const document = surveyDocumentSchema.parse(payload.document);
    return {
      status: 'ready',
      document,
      version: payload.version ?? document.meta.version,
      readOnly: payload.readOnly === true,
      published: payload.published?.document
        ? { version: payload.published.version, document: surveyDocumentSchema.parse(payload.published.document) }
        : null,
      responseCount: typeof payload.responseCount === 'number' ? payload.responseCount : 0
    };
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? '加载失败，已回退为空白问卷' : '加载失败' };
  }
}

export function EditorWorkspace({
  initialData,
  ...props
}: WorkspaceProps & { initialData?: EditorWorkspaceInitialData }) {
  const { surveyId } = props;
  const [fetched, setFetched] = useState<{ surveyId: string; data: EditorWorkspaceInitialData | LoadFailure }>();

  useEffect(() => {
    if (initialData) return;
    let cancelled = false;
    void fetchWorkspace(surveyId).then((data) => {
      if (!cancelled) setFetched({ surveyId, data });
    });
    return () => {
      cancelled = true;
    };
  }, [initialData, surveyId]);

  const data = initialData ?? (fetched?.surveyId === surveyId ? fetched.data : undefined);
  if (!data) return <EditorLoading />;
  if (data.status === 'unavailable') {
    return <DatabaseUnavailableNotice retryHref={`/editor/${encodeURIComponent(surveyId)}`} />;
  }
  if (data.status === 'forbidden') {
    return (
      <main
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          background: '#eef2f8',
          color: '#101828'
        }}
      >
        <div className="ui-panel" style={{ maxWidth: 420, textAlign: 'center', padding: 24 }}>
          <strong>无法编辑这份问卷</strong>
          <p style={{ margin: '8px 0 16px', color: '#667085' }}>
            这份问卷属于其他访客，只能在创建它的浏览器中编辑。
          </p>
          <Link className="ui-btn ui-btn-primary" href="/">
            返回工作台
          </Link>
        </div>
      </main>
    );
  }

  return <WorkspaceEditor {...props} data={data} key={surveyId} />;
}

function WorkspaceEditor({
  surveyId,
  initialAiPrompt,
  initialTemplateKey,
  data
}: WorkspaceProps & { data: EditableWorkspaceData | LoadFailure }) {
  const ready = data.status === 'ready' ? data : null;
  const published = ready?.published;
  const isSampleReadOnly = ready?.readOnly ?? false;
  const [initialSurvey] = useState(() =>
    published?.document ?? (data.status === 'error' ? undefined : data.document) ?? createEmptySurvey({ id: surveyId })
  );
  const [persistenceState, setPersistenceState] = useState<EditorPersistenceState>(() => {
    if (data.status === 'error') return data;
    if (data.status === 'missing') return { status: 'idle', message: '新问卷，等待首次保存' };
    return {
      status: 'saved',
      message: published ? '已加载已发布版本，只读预览' : isSampleReadOnly ? '示例问卷，只读预览' : '草稿已加载'
    };
  });
  const allowHistoryBackRef = useRef(false);
  const pushedHistoryGuardRef = useRef(false);

  useEffect(() => {
    const shouldWarn = persistenceState.status === 'saving' || persistenceState.status === 'error';
    const message = '当前更改还没有保存完成，确定要离开编辑器吗？';

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (!shouldWarn) {
        return;
      }

      event.preventDefault();
      event.returnValue = message;
    }

    function handlePopState() {
      if (allowHistoryBackRef.current) {
        return;
      }

      if (!shouldWarn) {
        allowHistoryBackRef.current = true;
        window.history.back();
        return;
      }

      if (window.confirm(message)) {
        allowHistoryBackRef.current = true;
        window.history.back();
        return;
      }

      window.history.pushState({ wenjuanEditorGuard: true }, '', window.location.href);
    }

    if (!pushedHistoryGuardRef.current) {
      window.history.pushState({ ...(window.history.state ?? {}), wenjuanEditorGuard: true }, '', window.location.href);
      pushedHistoryGuardRef.current = true;
    }

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [persistenceState.status]);

  const [publishState, setPublishState] = useState<EditorPublishState>(() =>
    createPublishState(published?.version ?? null, Boolean(ready && published && ready.version > published.version))
  );
  const [toastMessage, setToastMessage] = useState('');
  const latestSurveyRef = useRef(initialSurvey);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestSequenceRef = useRef(0);
  const publishedVersionRef = useRef<number | null>(published?.version ?? null);
  const publishReturnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const returnToPreviousPageOrHome = useCallback(() => {
    allowHistoryBackRef.current = true;

    if (window.history.length <= 2) {
      window.location.href = '/';
      return;
    }

    window.history.go(-2);
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }

      if (publishReturnTimerRef.current) {
        clearTimeout(publishReturnTimerRef.current);
      }

      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);

    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }

    toastTimerRef.current = setTimeout(() => setToastMessage(''), TOAST_DURATION);
  }, []);

  const saveLatestSurvey = useCallback(
    async ({ manual = false }: { manual?: boolean } = {}) => {
      if (publishedVersionRef.current || isSampleReadOnly) {
        return null;
      }

      const survey = latestSurveyRef.current;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      const requestId = ++requestSequenceRef.current;

      if (manual) {
        setPersistenceState({
          status: 'saving',
          message: `正在保存 v${survey.meta.version}...`
        });
        showToast('正在保存草稿...');
      }

      try {
        const response = await fetch(`/api/surveys/${surveyId}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            document: survey
          })
        });

        if (!response.ok) {
          throw new Error('Survey save failed');
        }

        const payload = await response.json();

        if (requestId !== requestSequenceRef.current) {
          return null;
        }

        setPersistenceState({
          status: 'saved',
          message: `已保存 v${payload.version}`
        });

        if (manual) {
          showToast(`草稿已保存 v${payload.version}`);
        }

        return payload;
      } catch (error) {
        if (requestId !== requestSequenceRef.current) {
          return null;
        }

        setPersistenceState({
          status: 'error',
          message: error instanceof Error ? '保存失败，请稍后重试' : '保存失败'
        });

        if (manual) {
          showToast('保存失败，请稍后重试');
        }

        throw error;
      }
    },
    [isSampleReadOnly, showToast, surveyId]
  );

  const handleSurveyChange = useCallback(
    (survey: SurveyDocument) => {
      if (publishedVersionRef.current || isSampleReadOnly) {
        return;
      }

      latestSurveyRef.current = survey;
      setPersistenceState({
        status: 'saving',
        message: `正在保存 v${survey.meta.version}...`
      });
      setPublishState(
        createPublishState(
          publishedVersionRef.current,
          Boolean(publishedVersionRef.current && survey.meta.version > publishedVersionRef.current)
        )
      );

      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }

      saveTimerRef.current = setTimeout(() => {
        void saveLatestSurvey();
      }, AUTOSAVE_DELAY);
    },
    [isSampleReadOnly, saveLatestSurvey]
  );

  const handleManualSave = useCallback(() => {
    void saveLatestSurvey({ manual: true });
  }, [saveLatestSurvey]);

  const handlePublish = useCallback(async () => {
    setPublishState((current) => ({
      ...current,
      status: 'publishing',
      message: '正在发布...'
    }));
    showToast('正在发布问卷...');

    try {
      await saveLatestSurvey();

      const response = await fetch(`/api/surveys/${surveyId}/publish`, {
        method: 'POST'
      });

      if (!response.ok) {
        throw new Error('Survey publish failed');
      }

      const payload = await response.json();
      publishedVersionRef.current = payload.version;
      setPublishState({
        status: 'published',
        message: '发布成功',
        publishedVersion: payload.version
      });
      showToast('发布成功，正在返回...');

      if (publishReturnTimerRef.current) {
        clearTimeout(publishReturnTimerRef.current);
      }
      publishReturnTimerRef.current = setTimeout(returnToPreviousPageOrHome, PUBLISH_SUCCESS_RETURN_DELAY);
    } catch (error) {
      setPublishState((current) => ({
        ...current,
        status: 'error',
        message: error instanceof Error ? '发布失败，请稍后重试' : '发布失败'
      }));
      showToast('发布失败，请稍后重试');
    }
  }, [returnToPreviousPageOrHome, saveLatestSurvey, showToast, surveyId]);

  return (
    <EditorShell
      initialSurvey={initialSurvey}
      onBack={returnToPreviousPageOrHome}
      onPublish={handlePublish}
      onSave={handleManualSave}
      onSurveyChange={handleSurveyChange}
      persistenceState={persistenceState}
      publishState={publishState}
      responseCount={ready?.responseCount ?? 0}
      sampleReadOnly={isSampleReadOnly}
      initialAiPrompt={initialAiPrompt}
      initialTemplateKey={initialTemplateKey}
      surveyId={surveyId}
      toastMessage={toastMessage}
    />
  );
}
