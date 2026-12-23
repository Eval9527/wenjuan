'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BlockTypeIcon } from '@/components/editor/BlockTypeIcon';
import { blockDefinitions, getBlockDisplayText } from '@/features/block-library/definitions';
import type { SurveyBlock } from '@/features/survey-schema/schema';

export type BlockReferenceTag = {
  id: string;
  label: string;
  type: SurveyBlock['type'];
  index: number;
};

export function AiBlockMentionPicker({
  blocks,
  selectedIds,
  open,
  query,
  onSelect,
  onClose
}: {
  blocks: SurveyBlock[];
  selectedIds: ReadonlySet<string>;
  open: boolean;
  query: string;
  onSelect: (tag: BlockReferenceTag) => void;
  onClose: () => void;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const items = useMemo<BlockReferenceTag[]>(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return blocks
      .map((block, index) => ({
        id: block.id,
        label: getBlockDisplayText(block),
        type: block.type,
        index: index + 1
      }))
      .filter((item) => {
        if (!normalizedQuery) return true;
        return (
          item.label.toLowerCase().includes(normalizedQuery) ||
          blockDefinitions[item.type].name.toLowerCase().includes(normalizedQuery) ||
          String(item.index) === normalizedQuery
        );
      });
  }, [blocks, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;

    function handleMouseDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        onClose();
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (items.length === 0) return;

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % items.length);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
      } else if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
        event.preventDefault();
        const chosen = items[activeIndex];
        if (chosen) {
          onSelect(chosen);
        }
      }
    }

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [activeIndex, items, onClose, onSelect, open]);

  if (!open) {
    return null;
  }

  return (
    <div
      aria-label="选择要引用的题目"
      className="absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-xl border border-black/[0.1] bg-white shadow-[0_14px_34px_-10px_rgba(20,20,19,0.2)]"
      data-testid="ai-mention-picker"
      ref={containerRef}
      role="listbox"
    >
      <div className="flex items-center justify-between border-b border-black/[0.06] bg-[#faf9f6] px-3 py-2 text-[11.5px] font-medium text-[#6e6d68]">
        <span>选择要引用的题目组件</span>
        <span className="text-[11px] text-[#9b9a94]">↑↓ 选择 · Enter 确认</span>
      </div>
      {items.length > 0 ? (
        <div className="max-h-52 overflow-y-auto p-1.5">
          {items.map((item, idx) => {
            const isSelected = selectedIds.has(item.id);
            const isActive = idx === activeIndex;
            return (
              <button
                aria-selected={isActive}
                className={[
                  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors',
                  isActive ? 'bg-[#eef2ff] text-[#312e81]' : 'text-[#161615] hover:bg-[#f5f4f0]'
                ].join(' ')}
                key={item.id}
                onMouseDown={(event) => {
                  event.preventDefault();
                  onSelect(item);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                role="option"
                type="button"
              >
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#f3f2ee] text-[#4a4a45]">
                  <BlockTypeIcon size={13} type={item.type} />
                </span>
                <span className="w-5 shrink-0 text-[11px] font-semibold tabular-nums text-[#8c8b85]">
                  {String(item.index).padStart(2, '0')}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
                <span className="w-[56px] shrink-0 rounded bg-[#f5f4f0] py-0.5 text-center text-[10.5px] font-medium text-[#6e6d68]">
                  {blockDefinitions[item.type].name}
                </span>
                {isSelected ? (
                  <span className="text-[11px] font-semibold text-[#4f46e5]">已选</span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="px-3 py-5 text-center text-xs text-[#8c8b85]">
          {blocks.length === 0 ? '当前画布还没有题目可供引用' : '没有匹配的题目'}
        </div>
      )}
    </div>
  );
}
