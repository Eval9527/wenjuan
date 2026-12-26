'use client';

import Link from 'next/link';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import EditorLoading from '@/app/editor/[surveyId]/loading';
import { DatabaseUnavailableNotice } from '@/components/system/DatabaseUnavailableNotice';
import { startTransition, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { EditorShell, type EditorPersistenceState, type EditorPublishState } from '@/components/editor/EditorShell';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import { surveyDocumentSchema, type SurveyDocument } from '@/features/survey-schema/schema';

const AUTOSAVE_DELAY = 2500;
const PUBLISH_SUCCESS_RETURN_DELAY = 500;
const TOAST_DURATION = 2200;

class UserFacingSaveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserFacingSaveError';
  }
}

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
          flex: 1,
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
  const isLeavingRef = useRef(false);

  useEffect(() => {
    if (persistenceState.status !== 'saving' && persistenceState.status !== 'error') return;

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      // The toolbar has already confirmed an intentional departure.
      if (isLeavingRef.current) return;

      event.preventDefault();
      event.returnValue = '当前更改还没有保存完成，确定要离开编辑器吗？';
    }

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [persistenceState.status]);

  const [publishState, setPublishState] = useState<EditorPublishState>(() =>
    createPublishState(published?.version ?? null, Boolean(ready && published && ready.version > published.version))
  );
  const [toastMessage, setToastMessage] = useState('');
  const latestSurveyRef = useRef(initialSurvey);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedVersionRef = useRef(ready?.version ?? null);
  const inFlightSavePromiseRef = useRef<Promise<{ ok: boolean; errorMessage: string }> | null>(null);
  const publishingRef = useRef(false);
  const publishedVersionRef = useRef<number | null>(published?.version ?? null);
  const publishReturnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const router = useContext(AppRouterContext);

  const returnToPreviousPageOrHome = useCallback(() => {
    if (isLeavingRef.current) return;
    const referrer = document.referrer ? new URL(document.referrer) : null;
    const fromSurveys = referrer?.origin === window.location.origin && referrer.pathname === '/surveys';
    const target = fromSurveys ? '/surveys' : '/';
    isLeavingRef.current = true;
    if (router) {
      startTransition(() => {
        router.replace(target);
        router.refresh();
      });
      return;
    }
    window.location.replace(target);
  }, [router]);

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

  const showToast = useCallback((message: string, duration = TOAST_DURATION) => {
    setToastMessage(message);

    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }

    toastTimerRef.current = setTimeout(() => setToastMessage(''), duration);
  }, []);

  const saveLatestSurvey = useCallback(() => {
    if (publishedVersionRef.current || isSampleReadOnly) return Promise.resolve({ ok: false, errorMessage: '' });
    if (inFlightSavePromiseRef.current) return inFlightSavePromiseRef.current;

    async function savePendingChanges(): Promise<{ ok: boolean; errorMessage: string }> {
      try {
        // Compare immutable documents because undo followed by a new edit can reuse a version.
        let survey: SurveyDocument;
        do {
          survey = latestSurveyRef.current;
          if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
          }
          const response = await fetch(`/api/surveys/${surveyId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ document: survey })
          });
          if (!response.ok) {
            const payload = await response.json().catch(() => null);
            const serverMessage =
              response.status === 429 || response.status === 403 || response.status === 409
                ? typeof payload?.error === 'string' && payload.error.trim()
                  ? payload.error.trim()
                  : ''
                : '';
            if (serverMessage) {
              throw new UserFacingSaveError(serverMessage);
            }
            throw new Error('Survey save failed');
          }
          lastSavedVersionRef.current = survey.meta.version;
        } while (survey !== latestSurveyRef.current);

        setPersistenceState({ status: 'saved', message: `已保存 v${survey.meta.version}` });
        return { ok: true, errorMessage: '' };
      } catch (error) {
        const userMessage = error instanceof UserFacingSaveError ? error.message : '';
        lastSavedVersionRef.current = null;
        setPersistenceState({ status: 'error', message: userMessage || '保存失败，请稍后重试' });
        return { ok: false, errorMessage: userMessage };
      }
    }

    inFlightSavePromiseRef.current = savePendingChanges().finally(() => {
      inFlightSavePromiseRef.current = null;
    });
    return inFlightSavePromiseRef.current;
  }, [isSampleReadOnly, surveyId]);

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
      if (!publishingRef.current) setPublishState(createPublishState(null));

      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }

      saveTimerRef.current = setTimeout(() => {
        void saveLatestSurvey();
      }, AUTOSAVE_DELAY);
    },
    [isSampleReadOnly, saveLatestSurvey]
  );

  const handleManualSave = useCallback(async () => {
    if (publishingRef.current || publishedVersionRef.current || isSampleReadOnly) return;
    setPersistenceState({ status: 'saving', message: `正在保存 v${latestSurveyRef.current.meta.version}...` });
    showToast('正在保存草稿...');
    const result = await saveLatestSurvey();
    if (!publishingRef.current) {
      showToast(result.ok ? `草稿已保存 v${lastSavedVersionRef.current}` : result.errorMessage || '保存失败，请稍后重试');
    }
  }, [isSampleReadOnly, saveLatestSurvey, showToast]);

  const handleAiNotify = useCallback(
    (message: string) => {
      showToast(message, 4500);
    },
    [showToast]
  );

  const handlePublish = useCallback(async () => {
    if (publishingRef.current || publishedVersionRef.current || isSampleReadOnly) return;
    publishingRef.current = true;
    setPublishState((current) => ({
      ...current,
      status: 'publishing',
      message: '正在发布...'
    }));
    showToast('正在发布问卷...');

    try {
      const needsSave =
        inFlightSavePromiseRef.current !== null ||
        saveTimerRef.current !== null ||
        lastSavedVersionRef.current !== latestSurveyRef.current.meta.version;
      if (needsSave) {
        const saveResult = await saveLatestSurvey();
        if (!saveResult.ok) {
          throw saveResult.errorMessage
            ? new UserFacingSaveError(saveResult.errorMessage)
            : new Error('Survey save failed');
        }
      }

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
      const errorMessage = error instanceof UserFacingSaveError ? error.message : '发布失败，请稍后重试';
      setPublishState((current) => ({
        ...current,
        status: 'error',
        message: errorMessage
      }));
      showToast(errorMessage);
    } finally {
      publishingRef.current = false;
    }
  }, [isSampleReadOnly, returnToPreviousPageOrHome, saveLatestSurvey, showToast, surveyId]);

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
      onNotify={handleAiNotify}
      toastMessage={toastMessage}
    />
  );
}
