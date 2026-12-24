'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEditorStore } from '@/features/editor-core/store';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import type { SurveyDocument } from '@/features/survey-schema/schema';
import { AiAssistantPanel } from './AiAssistantPanel';
import { BlockPalette } from './BlockPalette';
import { EditorTopBar, type EditorPersistenceState, type EditorPublishState } from './EditorTopBar';
import { EditorStoreContext } from './editor-store-context';
import { InspectorPanel } from './InspectorPanel';
import { SurveyCanvas } from './SurveyCanvas';

export { type EditorPersistenceState } from './EditorTopBar';
export { type EditorPublishState } from './EditorTopBar';

function clearEditorUrlParams(paramNames: string[]) {
  if (typeof window === 'undefined' || !paramNames.length) {
    return;
  }

  const url = new URL(window.location.href);
  let changed = false;

  for (const paramName of paramNames) {
    if (url.searchParams.has(paramName)) {
      url.searchParams.delete(paramName);
      changed = true;
    }
  }

  if (changed) {
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }
}

function SideTab({
  active,
  children,
  onClick,
  disabled = false
}: {
  active: boolean;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      aria-selected={active}
      className={[
        'editor-side-tab',
        active ? 'editor-side-tab--active' : ''
      ].join(' ')}
      disabled={disabled}
      onClick={onClick}
      role="tab"
      type="button"
    >
      {children}
    </button>
  );
}

export function EditorShell({
  surveyId,
  initialSurvey,
  persistenceState,
  publishState,
  initialAiPrompt,
  initialTemplateKey,
  onPublish,
  onSave,
  onBack,
  onSurveyChange,
  toastMessage,
  onNotify,
  sampleReadOnly = false
}: {
  surveyId: string;
  initialSurvey?: SurveyDocument;
  persistenceState?: EditorPersistenceState;
  publishState?: EditorPublishState;
  initialAiPrompt?: string;
  initialTemplateKey?: string;
  onPublish?: () => void;
  onSave?: () => void;
  onBack?: () => void;
  responseCount?: number;
  onSurveyChange?: (survey: SurveyDocument) => void;
  toastMessage?: string;
  onNotify?: (message: string) => void;
  sampleReadOnly?: boolean;
}) {
  const storeRef = useRef<ReturnType<typeof createEditorStore> | null>(null);
  const externalAiPromptSeqRef = useRef(0);
  const [activeTab, setActiveTab] = useState<'ai' | 'inspector'>('ai');
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [localToast, setLocalToast] = useState('');
  const localToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [externalAiPrompt, setExternalAiPrompt] = useState<{
    id: number;
    prompt: string;
    focusBlockId?: string;
  } | null>(null);
  const isLocked = Boolean(publishState?.publishedVersion) || sampleReadOnly;
  const isEditorInteractionLocked = isLocked || isAiGenerating;

  useEffect(() => {
    return () => {
      if (localToastTimerRef.current) {
        clearTimeout(localToastTimerRef.current);
      }
    };
  }, []);

  const handleNotify = useCallback((message: string) => {
    if (onNotify) {
      onNotify(message);
      return;
    }

    setLocalToast(message);
    if (localToastTimerRef.current) {
      clearTimeout(localToastTimerRef.current);
    }
    localToastTimerRef.current = setTimeout(() => setLocalToast(''), 4200);
  }, [onNotify]);

  const handleQuickAiPrompt = useCallback((prompt: string, focusBlockId?: string) => {
    if (isEditorInteractionLocked) {
      return;
    }

    externalAiPromptSeqRef.current += 1;
    setExternalAiPrompt({ id: externalAiPromptSeqRef.current, prompt, focusBlockId });
    setActiveTab('ai');
  }, [isEditorInteractionLocked]);

  const handleExternalPromptConsumed = useCallback(() => {
    setExternalAiPrompt(null);
  }, []);

  useEffect(() => {
    if (initialTemplateKey) {
      clearEditorUrlParams(['template']);
    }
  }, [initialTemplateKey]);

  if (!storeRef.current) {
    storeRef.current = createEditorStore({
      surveyId,
      initialSurvey: initialSurvey ?? createEmptySurvey({ id: surveyId })
    });
  }

  useEffect(() => {
    if (!storeRef.current) return;
    return storeRef.current.subscribe((state, previousState) => {
      if (state.selectedBlockId && state.selectedBlockId !== previousState.selectedBlockId) {
        setActiveTab('inspector');
      }
    });
  }, []);

  useEffect(() => {
    if (isEditorInteractionLocked) {
      return;
    }

    function isEditableTarget(target: EventTarget | null) {
      if (!(target instanceof HTMLElement)) {
        return false;
      }

      const tagName = target.tagName;
      if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
        return true;
      }

      if (target.isContentEditable) {
        return true;
      }

      const contentEditableAttr = target.getAttribute('contenteditable');
      if (contentEditableAttr === 'true' || contentEditableAttr === '' || contentEditableAttr === 'plaintext-only') {
        return true;
      }

      return Boolean(target.closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]'));
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.isComposing) {
        return;
      }

      const key = event.key.toLowerCase();
      const hasPrimaryModifier = event.metaKey || event.ctrlKey;

      if (hasPrimaryModifier && key === 's') {
        event.preventDefault();
        onSave?.();
        return;
      }

      if (isEditableTarget(event.target)) {
        return;
      }

      const store = storeRef.current?.getState();
      if (!store) {
        return;
      }

      if (hasPrimaryModifier && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          store.redo();
        } else {
          store.undo();
        }
        return;
      }

      if (hasPrimaryModifier && key === 'y') {
        event.preventDefault();
        store.redo();
        return;
      }

      if ((event.key === 'Delete' || event.key === 'Backspace') && store.selectedBlockId) {
        event.preventDefault();
        store.removeBlock(store.selectedBlockId);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isEditorInteractionLocked, onSave]);

  const activePanel = useMemo(() => {
    if (activeTab === 'ai') {
      return (
        <AiAssistantPanel
          externalPrompt={externalAiPrompt}
          initialPrompt={initialAiPrompt}
          isGenerating={isAiGenerating}
          onExternalPromptConsumed={handleExternalPromptConsumed}
          onGenerationStateChange={setIsAiGenerating}
          onNotify={handleNotify}
          readOnly={isLocked}
          readOnlyMessage={
            sampleReadOnly ? '示例问卷为只读。复制为自己的问卷后，就可以让 AI 生成和修改。' : undefined
          }
        />
      );
    }

    return <InspectorPanel onQuickAiPrompt={handleQuickAiPrompt} readOnly={isEditorInteractionLocked} />;
  }, [
    activeTab,
    externalAiPrompt,
    handleExternalPromptConsumed,
    handleNotify,
    handleQuickAiPrompt,
    initialAiPrompt,
    isAiGenerating,
    isEditorInteractionLocked,
    isLocked,
    sampleReadOnly
  ]);

  useEffect(() => {
    if (isAiGenerating) {
      setActiveTab('ai');
    }
  }, [isAiGenerating]);

  useEffect(() => {
    if (!onSurveyChange || !storeRef.current) {
      return;
    }

    return storeRef.current.subscribe((state, previousState) => {
      if (state.survey !== previousState.survey) {
        onSurveyChange(state.survey);
      }
    });
  }, [onSurveyChange]);

  return (
    <EditorStoreContext.Provider value={storeRef.current}>
      <div className="editor-shell">
        <EditorTopBar
          sampleReadOnly={sampleReadOnly}
          onPublish={onPublish}
          onSave={onSave}
          onBack={onBack}
          persistenceState={persistenceState}
          publishState={publishState}
          interactionLocked={isAiGenerating}
          surveyId={surveyId}
          toastMessage={toastMessage || localToast}
        />
        <div className="editor-main-area">
          <BlockPalette readOnly={isEditorInteractionLocked} lockReason={isAiGenerating ? 'ai-generating' : sampleReadOnly ? 'sample' : 'published'} />
          <SurveyCanvas readOnly={isEditorInteractionLocked} />
          <aside className="editor-side-panel editor-side-panel--right">
            <div aria-label="面板切换" className="editor-side-tabs" role="tablist">
              <SideTab active={activeTab === 'ai'} onClick={() => setActiveTab('ai')}>
                <span className="inline-flex items-center justify-center gap-1.5">
                  <svg aria-hidden="true" className="text-[#4f46e5]" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
                  </svg>
                  <span>AI 助手</span>
                </span>
              </SideTab>
              <SideTab active={activeTab === 'inspector'} disabled={isAiGenerating} onClick={() => setActiveTab('inspector')}>组件属性</SideTab>
            </div>
            <div className="editor-side-scroll flex-1 p-4">
              {activePanel}
            </div>
          </aside>
        </div>
      </div>
    </EditorStoreContext.Provider>
  );
}
