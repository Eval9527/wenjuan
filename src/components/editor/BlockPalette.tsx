'use client';

import {
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  DndContext,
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
import { resolveDragMove, restrictToVerticalTranslate } from '@/features/editor-core/drag-sort';
import { blockDefinitions, blockTypes, getBlockDisplayText } from '@/features/block-library/definitions';
import type { SurveyBlock } from '@/features/survey-schema/schema';
import { BlockTypeIcon } from './BlockTypeIcon';
import { PALETTE_BLOCK_DRAG_TYPE } from './editor-dnd';
import { useEditorStore } from './editor-store-context';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

// Palette groups in the order their first block type is declared.
const groups = [...new Set(blockTypes.map((type) => blockDefinitions[type].palette.group))].map((title) => ({
  title,
  items: blockTypes
    .filter((type) => blockDefinitions[type].palette.group === title)
    .map((type) => ({ type, label: blockDefinitions[type].name, ...blockDefinitions[type].palette }))
}));

const SortableOutlineItem = memo(function SortableOutlineItem({
  block,
  index,
  isSelected,
  onSelect,
  readOnly,
  registerOutlineElement
}: {
  block: SurveyBlock;
  index: number;
  isSelected: boolean;
  onSelect: (blockId: string) => void;
  readOnly: boolean;
  registerOutlineElement: (blockId: string, element: HTMLElement | null) => void;
}) {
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

  const setOutlineNode = useCallback(
    (node: HTMLDivElement | null) => {
      setNodeRef(node);
      registerOutlineElement(block.id, node);
    },
    [block.id, registerOutlineElement, setNodeRef]
  );

  return (
    <div
      data-testid="outline-block-row"
      ref={setOutlineNode}
      className={[
        'editor-outline-row',
        isSelected ? 'editor-outline-row--active' : '',
        isDragging ? 'editor-outline-row--dragging' : ''
      ].join(' ')}
      style={{
        opacity: isDragging ? 0.72 : 1,
        transform: CSS.Translate.toString(restrictToVerticalTranslate(transform)),
        transition,
        zIndex: isDragging ? 10 : 1,
        position: 'relative'
      }}
    >
      <button
        aria-label={`拖拽排序 ${displayLabel}`}
        className="editor-outline-handle"
        disabled={readOnly}
        ref={setActivatorNodeRef}
        type="button"
        {...attributes}
        {...listeners}
      >
        <span aria-hidden="true" className="editor-handle-dots">
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
        </span>
      </button>
      <button className="editor-outline-main" disabled={readOnly} onClick={() => onSelect(block.id)} type="button">
        <span className="w-5 text-[11px] font-medium tabular-nums text-[#9b9a94] shrink-0">{index + 1}.</span>
        <span className="flex-1 text-left truncate">{displayLabel}</span>
        <span className="w-[56px] text-center text-[11px] font-medium bg-[#f6f5f1] border border-black/[0.06] py-0.5 rounded-md text-[#6b6b66] shrink-0">
          {blockDefinitions[block.type].name}
        </span>
      </button>
    </div>
  );
});

export function BlockPalette({
  readOnly = false,
  lockReason = 'published'
}: {
  readOnly?: boolean;
  lockReason?: 'ai-generating' | 'published' | 'sample';
}) {
  const addBlock = useEditorStore((state) => state.addBlock);
  const blocks = useEditorStore((state) => state.survey.blocks);
  const selectedBlockId = useEditorStore((state) => state.selectedBlockId);
  const selectBlock = useEditorStore((state) => state.selectBlock);
  const moveBlock = useEditorStore((state) => state.moveBlock);
  const [activeTab, setActiveTab] = useState<'components' | 'layers'>('components');
  const outlineElementRefs = useRef(new Map<string, HTMLElement>());

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const sortableIds = useMemo(() => blocks.map((b) => b.id), [blocks]);

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    const resolution = resolveDragMove(sortableIds, String(active.id), over ? String(over.id) : null);
    if (resolution.shouldMove && !readOnly) {
      moveBlock(String(active.id), resolution.targetBlockId);
    }
  }

  const registerOutlineElement = useCallback((blockId: string, element: HTMLElement | null) => {
    if (!element) {
      outlineElementRefs.current.delete(blockId);
      return;
    }

    outlineElementRefs.current.set(blockId, element);
  }, []);

  useEffect(() => {
    if (activeTab !== 'layers' || !selectedBlockId) {
      return;
    }

    outlineElementRefs.current.get(selectedBlockId)?.scrollIntoView?.({
      block: 'nearest',
      inline: 'nearest'
    });
  }, [activeTab, blocks.length, selectedBlockId]);

  return (
    <aside className="editor-side-panel editor-side-panel--left">
      <div aria-label="左侧面板切换" className="editor-side-tabs" role="tablist">
        <button
          className={['editor-side-tab', activeTab === 'components' ? 'editor-side-tab--active' : ''].join(' ')}
          onClick={() => setActiveTab('components')}
          type="button"
        >
          组件库
        </button>
        <button
          className={['editor-side-tab', activeTab === 'layers' ? 'editor-side-tab--active' : ''].join(' ')}
          onClick={() => setActiveTab('layers')}
          type="button"
        >
          大纲视图
        </button>
      </div>

      <div className="editor-side-scroll flex-1 p-4">
        {activeTab === 'components' ? (
          <div className="flex flex-col gap-6">
            <div className="space-y-1">
              <h2 className="m-0 text-[18px] font-[800] leading-6 text-[#0f172a]">添加题目</h2>
              <p className="m-0 text-xs leading-5 text-[#64748b]">选择组件后会插入到中间问卷画布。</p>
            </div>
            {readOnly && (
              <div className="rounded-lg bg-[#fff7ed] px-3 py-2 text-sm text-[#b54708]">
                {lockReason === 'ai-generating'
                  ? 'AI 正在生成问卷，请稍等，生成完成后就能继续添加组件。'
                  : lockReason === 'sample'
                    ? '示例问卷为只读，复制为自己的问卷后即可添加组件。'
                    : '当前问卷已发布，暂时不能添加组件。'}
              </div>
            )}

            {groups.map((group) => (
              <section className="editor-palette-group" key={group.title}>
                <h3 className="mb-2.5 text-[11.5px] font-semibold tracking-wider text-[#8c8b85] uppercase">{group.title}</h3>
                <div className="grid grid-cols-2 gap-2">
                  {group.items.map((item) => (
                    <button
                      aria-label={item.label}
                      className="editor-palette-item"
                      disabled={readOnly}
                      draggable={!readOnly}
                      key={item.type}
                      onClick={() => addBlock({ type: item.type })}
                      onDragStart={(event) => {
                        if (readOnly) {
                          return;
                        }

                        event.dataTransfer.effectAllowed = 'copy';
                        event.dataTransfer.setData(PALETTE_BLOCK_DRAG_TYPE, item.type);
                      }}
                      type="button"
                    >
                      <span className="editor-palette-icon" aria-hidden="true">
                        <BlockTypeIcon size={15} type={item.type} />
                      </span>
                      <span className="min-w-0 flex-1 text-[13px] font-medium text-[#1f1f1d] truncate">{item.label}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <h2 className="m-0 text-[18px] font-[800] leading-6 text-[#0f172a] mb-2">问卷大纲</h2>
            {blocks.length === 0 ? (
              <div className="text-sm text-[#94a3b8] text-center py-4">空空如也，快去添加组件吧</div>
            ) : (
              <DndContext collisionDetection={closestCenter} onDragEnd={handleDragEnd} sensors={sensors}>
                <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
                  {blocks.map((block, index) => (
                    <SortableOutlineItem
                      key={block.id}
                      block={block}
                      index={index}
                      isSelected={selectedBlockId === block.id}
                      onSelect={selectBlock}
                      readOnly={readOnly}
                      registerOutlineElement={registerOutlineElement}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
