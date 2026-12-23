import { createStore } from 'zustand/vanilla';
import type { AiDraftChangeSet } from '@/features/ai-assistant/types';
import { createBlock, createEmptySurvey } from '@/features/survey-schema/factories';
import type { SurveyBlock, SurveyBlockType, SurveyDocument } from '@/features/survey-schema/schema';
import { commitHistory, createHistoryState, redoHistory, type HistoryState, undoHistory } from './history';
import { applyOperations, applySelectedOperations, type SurveyOperation } from './operations';

export type PreviewMode = 'desktop' | 'mobile';

export type DispatchOptions = {
  // Edits sharing a key within a short window become one undo step.
  coalesceKey?: string;
  selectBlockId?: string | null;
};

export type EditorStoreState = {
  survey: SurveyDocument;
  selectedBlockId: string | null;
  previewMode: PreviewMode;
  pendingChangeSet: AiDraftChangeSet | null;
  canUndo: boolean;
  canRedo: boolean;
  // The only way the document changes. Every action below is a thin wrapper that
  // builds operations; a batch is one undo step and is applied atomically.
  dispatch: (operations: SurveyOperation[], options?: DispatchOptions) => boolean;
  addBlock: (input: { type: SurveyBlockType; beforeBlockId?: string | null }) => void;
  updateSurveyTitle: (title: string) => void;
  updateSurveySettings: (changes: { description?: string | null; submitLabel?: string }) => void;
  updateBlock: (blockId: string, patch: Partial<SurveyBlock>) => void;
  removeBlock: (blockId: string) => void;
  duplicateBlock: (blockId: string) => void;
  moveBlock: (blockId: string, targetBlockId?: string) => void;
  selectBlock: (blockId: string | null) => void;
  setPreviewMode: (mode: PreviewMode) => void;
  setPendingChangeSet: (changeSet: AiDraftChangeSet | null) => void;
  discardPendingChangeSet: () => void;
  // Without `selectedIndexes` the whole change set is applied; with it, only the
  // operations the reviewer kept.
  applyPendingChangeSet: (selectedIndexes?: number[]) => void;
  applyChangeSet: (changeSet: AiDraftChangeSet, selectedIndexes?: number[]) => void;
  undo: () => void;
  redo: () => void;
};

type InternalEditorState = EditorStoreState & {
  history: HistoryState<SurveyDocument>;
};

function bumpVersion(nextSurvey: SurveyDocument): SurveyDocument {
  return {
    ...nextSurvey,
    meta: {
      ...nextSurvey.meta,
      version: nextSurvey.meta.version + 1,
      updatedAt: new Date().toISOString()
    }
  };
}

// Components position blocks as "before X" (drop targets); operations use "after X".
function toAfterBlockId(blocks: SurveyBlock[], beforeBlockId: string | null | undefined, movingBlockId?: string) {
  const others = blocks.filter((block) => block.id !== movingBlockId);
  const targetIndex = beforeBlockId ? others.findIndex((block) => block.id === beforeBlockId) : -1;

  if (targetIndex === -1) {
    return undefined;
  }

  return targetIndex === 0 ? null : others[targetIndex - 1].id;
}

function keepSelection(survey: SurveyDocument, selectedBlockId: string | null) {
  return survey.blocks.some((block) => block.id === selectedBlockId) ? selectedBlockId : null;
}

export function createEditorStore({
  surveyId,
  initialSurvey: providedInitialSurvey
}: {
  surveyId: string;
  initialSurvey?: SurveyDocument;
}) {
  const baseSurvey = providedInitialSurvey ?? createEmptySurvey({ id: surveyId });
  const initialSurvey = baseSurvey;
  const initialHistory = createHistoryState(initialSurvey);

  return createStore<InternalEditorState>()((set, get) => ({
    survey: initialSurvey,
    history: initialHistory,
    selectedBlockId: null,
    previewMode: 'desktop',
    pendingChangeSet: null,
    canUndo: false,
    canRedo: false,
    dispatch: (operations, options = {}) => {
      const state = get();
      const result = applyOperations(state.survey, operations);

      if (!result.ok) {
        return false;
      }

      if (result.document === state.survey) {
        return true;
      }

      const history = commitHistory(state.history, bumpVersion(result.document), {
        coalesceKey: options.coalesceKey
      });

      set({
        survey: history.present,
        history,
        canUndo: history.past.length > 0,
        canRedo: false,
        pendingChangeSet: null,
        selectedBlockId:
          options.selectBlockId !== undefined
            ? options.selectBlockId
            : keepSelection(history.present, state.selectedBlockId)
      });

      return true;
    },
    addBlock: ({ type, beforeBlockId }) => {
      const block = createBlock(type);

      get().dispatch(
        [{ type: 'addBlock', block, afterBlockId: toAfterBlockId(get().survey.blocks, beforeBlockId) }],
        { selectBlockId: block.id }
      );
    },
    updateSurveyTitle: (title) => {
      get().dispatch([{ type: 'updateSurvey', changes: { title } }], { coalesceKey: 'survey:title' });
    },
    updateSurveySettings: (changes) => {
      get().dispatch([{ type: 'updateSurvey', changes }], { coalesceKey: 'survey:settings' });
    },
    updateBlock: (blockId, patch) => {
      const changes = Object.fromEntries(
        Object.entries(patch)
          .filter(([field]) => field !== 'id' && field !== 'type')
          .map(([field, value]) => [field, value ?? null])
      );

      get().dispatch([{ type: 'updateBlock', blockId, changes }], {
        coalesceKey: `block:${blockId}:${Object.keys(changes).sort().join(',')}`
      });
    },
    removeBlock: (blockId) => {
      get().dispatch([{ type: 'removeBlock', blockId }]);
    },
    duplicateBlock: (blockId) => {
      const source = get().survey.blocks.find((block) => block.id === blockId);
      if (!source) {
        return;
      }

      const block: SurveyBlock = { ...source, id: `block-${crypto.randomUUID()}` };
      if ('options' in block) {
        block.options = block.options.map((option) => ({ ...option, id: `option-${crypto.randomUUID()}` }));
      }

      get().dispatch([{ type: 'addBlock', block, afterBlockId: blockId }], { selectBlockId: block.id });
    },
    moveBlock: (blockId, targetBlockId) => {
      get().dispatch([
        { type: 'moveBlock', blockId, afterBlockId: toAfterBlockId(get().survey.blocks, targetBlockId, blockId) }
      ]);
    },
    selectBlock: (blockId) => set(() => ({ selectedBlockId: blockId })),
    setPreviewMode: (mode) => set(() => ({ previewMode: mode })),
    setPendingChangeSet: (changeSet) => set(() => ({ pendingChangeSet: changeSet })),
    discardPendingChangeSet: () => set(() => ({ pendingChangeSet: null })),
    applyChangeSet: (changeSet, selectedIndexes) => {
      if (changeSet.basedOnVersion !== get().survey.meta.version) {
        return;
      }

      const selected = selectedIndexes ? new Set(selectedIndexes) : null;
      const { applied } = applySelectedOperations(
        get().survey,
        changeSet.operations,
        (index) => selected?.has(index) ?? true
      );

      if (applied.length === 0) {
        set({ pendingChangeSet: null });
        return;
      }

      get().dispatch(applied, { selectBlockId: null });
    },
    applyPendingChangeSet: (selectedIndexes) => {
      const changeSet = get().pendingChangeSet;
      if (changeSet) {
        get().applyChangeSet(changeSet, selectedIndexes);
      }
    },
    undo: () =>
      set((state) => {
        const history = undoHistory(state.history);
        if (history === state.history) {
          return state;
        }

        return {
          history,
          survey: history.present,
          canUndo: history.past.length > 0,
          canRedo: history.future.length > 0,
          selectedBlockId: keepSelection(history.present, state.selectedBlockId)
        };
      }),
    redo: () =>
      set((state) => {
        const history = redoHistory(state.history);
        if (history === state.history) {
          return state;
        }

        return {
          history,
          survey: history.present,
          canUndo: history.past.length > 0,
          canRedo: history.future.length > 0,
          selectedBlockId: keepSelection(history.present, state.selectedBlockId)
        };
      })
  }));
}
