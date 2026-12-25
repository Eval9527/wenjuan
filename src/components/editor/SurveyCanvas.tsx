'use client';

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { getBlockDisplayText, isQuestionBlock } from '@/features/block-library/definitions';
import { blockRegistry } from '@/features/block-library/registry';
import { resolveDragMove, restrictToVerticalTranslate } from '@/features/editor-core/drag-sort';
import type { SurveyBlock } from '@/features/survey-schema/schema';
import { isPaletteBlockType, PALETTE_BLOCK_DRAG_TYPE } from './editor-dnd';
import { useEditorStore } from './editor-store-context';

function EmptyCanvasState() {
  return (
    <div className="flex flex-col items-center justify-center py-24 px-8 text-center">
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-black/8 bg-[#faf9f6] text-[#4f46e5] shadow-xs">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3Z" />
        </svg>
      </div>
      <h2 className="m-0 text-[19px] font-[700] tracking-tight text-[#141413]">从一句话或一个题型开始</h2>
      <p className="mt-2.5 mb-0 max-w-sm text-sm leading-6 text-[#6b6b66]">
        在右侧向 AI 描述你的调研目的，或从左侧组件库点击、拖拽题型到这张问卷纸张上。
      </p>
    </div>
  );
}

function CanvasDropIndicator() {
  return (
    <div className="editor-canvas-drop-indicator" data-testid="canvas-drop-indicator">
      <span>释放后插入到这里</span>
    </div>
  );
}

function hasPaletteBlockDrag(dataTransfer: DataTransfer) {
  return Array.from(dataTransfer.types ?? []).includes(PALETTE_BLOCK_DRAG_TYPE) ||
    isPaletteBlockType(dataTransfer.getData(PALETTE_BLOCK_DRAG_TYPE));
}

const SortableCanvasBlockCard = memo(function SortableCanvasBlockCard({
  block,
  questionNumber,
  logicLabel,
  isSelected,
  onSelect,
  readOnly,
  registerCanvasElement
}: {
  block: SurveyBlock;
  questionNumber?: number;
  logicLabel?: string;
  isSelected: boolean;
  onSelect: (blockId: string) => void;
  readOnly: boolean;
  registerCanvasElement: (blockId: string, element: HTMLElement | null) => void;
}) {
  const Renderer = blockRegistry[block.type];
  const {
    attributes,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: block.id, disabled: readOnly });
  const displayLabel = getBlockDisplayText(block);

  const setCanvasNode = useCallback(
    (node: HTMLElement | null) => {
      setNodeRef(node);
      registerCanvasElement(block.id, node);
    },
    [block.id, registerCanvasElement, setNodeRef]
  );

  return (
    <article
      data-selected={isSelected ? 'true' : 'false'}
      className={[
        'editor-canvas-card',
        isSelected ? 'editor-canvas-card--selected' : ''
      ].join(' ')}
      data-testid="canvas-block-card"
      onClick={() => {
        if (!readOnly) {
          onSelect(block.id);
        }
      }}
      ref={setCanvasNode}
      style={{
        cursor: isDragging ? 'grabbing' : 'pointer',
        opacity: isDragging ? 0.6 : 1,
        transform: CSS.Translate.toString(restrictToVerticalTranslate(transform)),
        transition,
        zIndex: isDragging ? 100 : 1
      }}
    >
      <button
        aria-label={`拖拽排序 ${displayLabel}`}
        className="editor-drag-handle"
        disabled={readOnly}
        onClick={(event) => event.stopPropagation()}
        ref={setActivatorNodeRef}
        type="button"
        {...attributes}
        {...listeners}
      >
        <svg width="16" height="20" viewBox="0 0 16 20" fill="currentColor">
          <circle cx="6" cy="4" r="1.5" />
          <circle cx="10" cy="4" r="1.5" />
          <circle cx="6" cy="10" r="1.5" />
          <circle cx="10" cy="10" r="1.5" />
          <circle cx="6" cy="16" r="1.5" />
          <circle cx="10" cy="16" r="1.5" />
        </svg>
      </button>

      {logicLabel ? (
        <div className="editor-logic-badge" data-testid="canvas-logic-badge">
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 3v12" />
            <circle cx="18" cy="6" r="3" />
            <circle cx="6" cy="18" r="3" />
            <path d="M18 9a9 9 0 0 1-9 9" />
          </svg>
          <span>{logicLabel}</span>
        </div>
      ) : null}

      <Renderer block={block} mode="editor-preview" questionNumber={questionNumber} />
    </article>
  );
});

export function SurveyCanvas({ readOnly = false }: { readOnly?: boolean }) {
  const survey = useEditorStore((state) => state.survey);
  const previewMode = useEditorStore((state) => state.previewMode);
  const selectedBlockId = useEditorStore((state) => state.selectedBlockId);
  const selectBlock = useEditorStore((state) => state.selectBlock);
  const addBlock = useEditorStore((state) => state.addBlock);
  const moveBlock = useEditorStore((state) => state.moveBlock);
  const canvasElementRefs = useRef(new Map<string, HTMLElement>());
  const [paletteDropTarget, setPaletteDropTarget] = useState<{
    active: boolean;
    beforeBlockId?: string;
  } | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8
      }
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates
    })
  );

  function handleDragEnd(event: DragEndEvent) {
    if (readOnly) {
      return;
    }

    const resolution = resolveDragMove(
      survey.blocks.map((block) => block.id),
      String(event.active.id),
      event.over ? String(event.over.id) : null
    );

    if (!resolution.shouldMove) {
      return;
    }

    moveBlock(String(event.active.id), resolution.targetBlockId);
  }

  const registerCanvasElement = useCallback((blockId: string, element: HTMLElement | null) => {
    if (!element) {
      canvasElementRefs.current.delete(blockId);
      return;
    }

    canvasElementRefs.current.set(blockId, element);
  }, []);

  function handlePaletteDragOver(event: DragEvent<HTMLDivElement>) {
    if (readOnly || !hasPaletteBlockDrag(event.dataTransfer)) {
      return;
    }

    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    const beforeBlockId = getDropBeforeBlockId(event.clientY);
    setPaletteDropTarget((current) => {
      if (current?.active && current.beforeBlockId === beforeBlockId) {
        return current;
      }

      return {
        active: true,
        beforeBlockId
      };
    });
  }

  function getDropBeforeBlockId(dropClientY: number) {
    for (const block of survey.blocks) {
      const element = canvasElementRefs.current.get(block.id);

      if (!element) {
        continue;
      }

      const rect = element.getBoundingClientRect();
      const midpointY = rect.top + rect.height / 2;

      if (dropClientY < midpointY) {
        return block.id;
      }
    }

    return undefined;
  }

  function handlePaletteDrop(event: DragEvent<HTMLDivElement>) {
    if (readOnly) {
      return;
    }

    const blockType = event.dataTransfer.getData(PALETTE_BLOCK_DRAG_TYPE);

    if (!isPaletteBlockType(blockType)) {
      setPaletteDropTarget(null);
      return;
    }

    event.preventDefault();
    addBlock({
      type: blockType,
      beforeBlockId: getDropBeforeBlockId(event.clientY)
    });
    setPaletteDropTarget(null);
  }

  function handlePaletteDragLeave(event: DragEvent<HTMLDivElement>) {
    if (
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    ) {
      return;
    }

    setPaletteDropTarget(null);
  }

  useEffect(() => {
    if (!selectedBlockId) {
      return;
    }

    canvasElementRefs.current.get(selectedBlockId)?.scrollIntoView?.({
      block: 'nearest',
      inline: 'nearest'
    });
  }, [selectedBlockId, survey.blocks.length]);

  const sortableIds = useMemo(() => survey.blocks.map((block) => block.id), [survey.blocks]);

  return (
    <main className="editor-canvas-stage" onClick={() => {
      if (!readOnly) {
        selectBlock('');
      }
    }}>
      <div
        className="editor-preview-frame"
        data-preview-mode={previewMode}
        data-testid="preview-frame"
        onDragLeave={handlePaletteDragLeave}
        onDragOver={handlePaletteDragOver}
        onDrop={handlePaletteDrop}
        onClick={(e) => e.stopPropagation()}
      >
        {survey.blocks.length ? (
          <DndContext collisionDetection={closestCenter} onDragEnd={handleDragEnd} sensors={sensors}>
            <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
              <div className="editor-canvas-list" data-testid="editor-canvas-list">
                {(() => {
                  let questionIndex = 0;
                  const blockLabelMap = new Map(survey.blocks.map((item) => [item.id, getBlockDisplayText(item)]));
                  return survey.blocks.map((block) => {
                    const questionNumber = isQuestionBlock(block) ? ++questionIndex : undefined;
                    const visibleWhen = 'visibleWhen' in block ? block.visibleWhen : undefined;
                    const logicLabel = visibleWhen
                      ? `分叉显示 · 当「${blockLabelMap.get(visibleWhen.blockId) ?? '前置题'}」${
                          visibleWhen.operator === 'notEquals' ? '≠' : visibleWhen.operator === 'includes' ? '包含' : '='
                        } ${visibleWhen.value}`
                      : undefined;
                    return (
                      <Fragment key={block.id}>
                        {paletteDropTarget?.active && paletteDropTarget.beforeBlockId === block.id ? (
                          <CanvasDropIndicator />
                        ) : null}
                        <SortableCanvasBlockCard
                          block={block}
                          isSelected={selectedBlockId === block.id}
                          logicLabel={logicLabel}
                          onSelect={selectBlock}
                          questionNumber={questionNumber}
                          readOnly={readOnly}
                          registerCanvasElement={registerCanvasElement}
                        />
                      </Fragment>
                    );
                  });
                })()}
                {paletteDropTarget?.active && !paletteDropTarget.beforeBlockId ? (
                  <CanvasDropIndicator />
                ) : null}
              </div>
            </SortableContext>
          </DndContext>
        ) : (
          <div className="editor-canvas-list" data-testid="editor-canvas-list">
            {paletteDropTarget?.active ? <CanvasDropIndicator /> : null}
            <EmptyCanvasState />
          </div>
        )}
      </div>
    </main>
  );
}
