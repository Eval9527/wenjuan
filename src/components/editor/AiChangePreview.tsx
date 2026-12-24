'use client';

import { useMemo, useState } from 'react';
import type { AiDraftChangeSet, ChangeOperation } from '@/features/ai-assistant/types';
import { applySelectedOperations } from '@/features/editor-core/operations';
import { blockDefinitions, DEFAULT_MAX_RATING, getBlockDisplayText } from '@/features/block-library/definitions';
import { blockRegistry } from '@/features/block-library/registry';
import type { ChoiceOption, SurveyBlock, SurveyDocument } from '@/features/survey-schema/schema';

type ChangeTone = 'add' | 'remove' | 'move' | 'update';

function getOperationTone(operation: ChangeOperation): ChangeTone {
  switch (operation.type) {
    case 'addBlock':
      return 'add';
    case 'removeBlock':
      return 'remove';
    case 'moveBlock':
      return 'move';
    case 'updateBlock':
    case 'updateSurvey':
      return 'update';
    default:
      return operation satisfies never;
  }
}

export function blockTypeLabel(type: SurveyBlock['type']) {
  return blockDefinitions[type].name;
}

export function blockDisplayText(block: SurveyBlock | undefined) {
  return block ? getBlockDisplayText(block) : '-';
}

function formatBoolean(value: boolean | undefined) {
  return value ? '是' : '否';
}

function formatMaxRating(block?: SurveyBlock) {
  return block?.type === 'rating' ? `${block.maxRating ?? DEFAULT_MAX_RATING} 星` : '无';
}

function formatOptions(options: ChoiceOption[] | undefined) {
  if (!options?.length) {
    return '无';
  }

  return options.map((option) => option.text).join(' / ');
}

function buildUpdateDetails({
  operation,
  currentBlock,
  nextBlock
}: {
  operation: Extract<ChangeOperation, { type: 'updateBlock' }>;
  currentBlock?: SurveyBlock;
  nextBlock?: SurveyBlock;
}) {
  return Object.keys(operation.changes).map((field) => {
    switch (field) {
      case 'label':
        return `题目标题：${blockDisplayText(currentBlock)} → ${blockDisplayText(nextBlock)}`;
      case 'content':
        return `段落内容：${blockDisplayText(currentBlock)} → ${blockDisplayText(nextBlock)}`;
      case 'description':
        return `题目描述：${
          currentBlock && 'description' in currentBlock ? currentBlock.description ?? '无' : '无'
        } → ${nextBlock && 'description' in nextBlock ? nextBlock.description ?? '无' : '无'}`;
      case 'placeholder':
        return `占位提示：${
          currentBlock && 'placeholder' in currentBlock ? currentBlock.placeholder ?? '无' : '无'
        } → ${nextBlock && 'placeholder' in nextBlock ? nextBlock.placeholder ?? '无' : '无'}`;
      case 'maxRating':
        return `最高星级：${formatMaxRating(currentBlock)} → ${formatMaxRating(nextBlock)}`;
      case 'min':
        return `最小值：${currentBlock && 'min' in currentBlock ? currentBlock.min ?? '不限' : '不限'} → ${nextBlock && 'min' in nextBlock ? nextBlock.min ?? '不限' : '不限'}`;
      case 'max':
        return `最大值：${currentBlock && 'max' in currentBlock ? currentBlock.max ?? '不限' : '不限'} → ${nextBlock && 'max' in nextBlock ? nextBlock.max ?? '不限' : '不限'}`;
      case 'unit':
        return `单位：${currentBlock && 'unit' in currentBlock ? currentBlock.unit ?? '无' : '无'} → ${nextBlock && 'unit' in nextBlock ? nextBlock.unit ?? '无' : '无'}`;
      case 'minLabel':
        return `低分文案：${currentBlock && 'minLabel' in currentBlock ? currentBlock.minLabel ?? '默认' : '默认'} → ${nextBlock && 'minLabel' in nextBlock ? nextBlock.minLabel ?? '默认' : '默认'}`;
      case 'maxLabel':
        return `高分文案：${currentBlock && 'maxLabel' in currentBlock ? currentBlock.maxLabel ?? '默认' : '默认'} → ${nextBlock && 'maxLabel' in nextBlock ? nextBlock.maxLabel ?? '默认' : '默认'}`;
      case 'visibleWhen':
        return nextBlock && 'visibleWhen' in nextBlock && nextBlock.visibleWhen
          ? `分叉显示条件：当目标题${nextBlock.visibleWhen.operator === 'notEquals' ? '不等于' : nextBlock.visibleWhen.operator === 'includes' ? '包含' : '等于'}「${nextBlock.visibleWhen.value}」时显示`
          : '分叉显示条件：已清除（始终显示）';
      case 'required':
        return `是否必填：${
          formatBoolean(currentBlock && 'required' in currentBlock ? currentBlock.required : undefined)
        } → ${formatBoolean(nextBlock && 'required' in nextBlock ? nextBlock.required : undefined)}`;
      case 'level':
        return `标题层级：${
          currentBlock && currentBlock.type === 'title' ? `H${currentBlock.level}` : 'H1'
        } → ${nextBlock && nextBlock.type === 'title' ? `H${nextBlock.level}` : 'H1'}`;
      case 'options':
        return `选项：${
          currentBlock && 'options' in currentBlock ? formatOptions(currentBlock.options) : '无'
        } → ${nextBlock && 'options' in nextBlock ? formatOptions(nextBlock.options) : '无'}`;
      default:
        return `${field}：已更新`;
    }
  });
}

function getOperationPresentation({
  operation,
  currentDocument,
  nextDocument
}: {
  operation: ChangeOperation;
  currentDocument: SurveyDocument;
  nextDocument: SurveyDocument;
}) {
  const currentBlock = 'blockId' in operation
    ? currentDocument.blocks.find((block) => block.id === operation.blockId)
    : undefined;
  const nextBlock = 'blockId' in operation
    ? nextDocument.blocks.find((block) => block.id === operation.blockId)
    : 'block' in operation
      ? nextDocument.blocks.find((block) => block.id === operation.block.id) ?? operation.block
      : undefined;

  switch (operation.type) {
    case 'addBlock':
      return {
        badge: '新增',
        title: `${blockTypeLabel(operation.block.type)} · ${blockDisplayText(operation.block)}`,
        details: [
          'placeholder' in operation.block && operation.block.placeholder
            ? `占位提示：${operation.block.placeholder}`
            : null,
          operation.block.type === 'rating' ? `最高星级：${formatMaxRating(operation.block)}` : null,
          'options' in operation.block ? `选项：${formatOptions(operation.block.options)}` : null
        ].filter(Boolean) as string[]
      };
    case 'removeBlock':
      return {
        badge: '删除',
        title: currentBlock ? `${blockTypeLabel(currentBlock.type)} · ${blockDisplayText(currentBlock)}` : `删除题目 · ${operation.blockId}`,
        details: ['该题目将从问卷中移除']
      };
    case 'moveBlock':
      return {
        badge: '排序',
        title: currentBlock ? `${blockTypeLabel(currentBlock.type)} · ${blockDisplayText(currentBlock)}` : `重排题目 · ${operation.blockId}`,
        details: [
          nextBlock
            ? `移动到第 ${nextDocument.blocks.findIndex((block) => block.id === nextBlock.id) + 1} 位`
            : '题目顺序已调整'
        ]
      };
    case 'updateSurvey':
      return {
        badge: '修改',
        title: '问卷设置',
        details: [
          operation.changes.title !== undefined
            ? `问卷标题：${currentDocument.title} → ${operation.changes.title}`
            : null,
          operation.changes.description !== undefined
            ? `问卷说明：${currentDocument.description ?? '无'} → ${operation.changes.description ?? '无'}`
            : null,
          operation.changes.submitLabel !== undefined
            ? `提交按钮：${currentDocument.settings.submitLabel} → ${operation.changes.submitLabel}`
            : null
        ].filter(Boolean) as string[]
      };
    case 'updateBlock':
      return {
        badge: '修改',
        title: currentBlock ? `${blockTypeLabel(currentBlock.type)} · ${blockDisplayText(currentBlock)}` : `更新题目 · ${operation.blockId}`,
        details: buildUpdateDetails({ operation, currentBlock, nextBlock })
      };
    default:
      return operation satisfies never;
  }
}

type Props = {
  changeSet: AiDraftChangeSet;
  currentDocument: SurveyDocument;
  onApply: (selectedIndexes: number[]) => void;
  onDiscard: () => void;
};

// One-line description of an operation, used while a suggestion is still streaming in.
export function describeOperationBriefly(operation: ChangeOperation, blockLabels: Map<string, string>) {
  switch (operation.type) {
    case 'addBlock':
      return `新增${blockTypeLabel(operation.block.type)} · ${blockDisplayText(operation.block)}`;
    case 'removeBlock':
      return `删除 · ${blockLabels.get(operation.blockId) ?? '题目'}`;
    case 'moveBlock':
      return `调整顺序 · ${blockLabels.get(operation.blockId) ?? '题目'}`;
    case 'updateBlock':
      return `修改 · ${blockLabels.get(operation.blockId) ?? '题目'}`;
    case 'updateSurvey':
      return '修改问卷设置';
    default:
      return operation satisfies never;
  }
}

type ChangeHighlight = {
  badge: string;
  tone: ChangeTone;
};

function buildChangeHighlights(operations: ChangeOperation[]) {
  const highlights = new Map<string, ChangeHighlight>();

  operations.forEach((operation) => {
    if (operation.type === 'removeBlock' || operation.type === 'updateSurvey') {
      return;
    }

    const blockId = operation.type === 'addBlock' ? operation.block.id : operation.blockId;
    const tone = getOperationTone(operation);
    const badge = operation.type === 'addBlock'
      ? '新增'
      : operation.type === 'updateBlock'
        ? '修改'
        : '排序';

    highlights.set(blockId, { badge, tone });
  });

  return highlights;
}

function SuggestedCanvasPreview({
  document,
  highlights
}: {
  document: SurveyDocument;
  highlights: Map<string, ChangeHighlight>;
}) {
  if (!document.blocks.length) {
    return (
      <div className="ai-change-preview__empty">
        AI 建议后的问卷暂时为空
      </div>
    );
  }

  return (
    <div className="editor-canvas-list ai-change-preview__canvas-list">
      {document.blocks.map((block) => {
        const Renderer = blockRegistry[block.type];
        const highlight = highlights.get(block.id);

        return (
          <article
            className={[
              'editor-canvas-card ai-change-preview__canvas-card',
              highlight ? 'ai-change-preview__canvas-card--changed' : ''
            ].join(' ')}
            data-block-id={block.id}
            data-change-tone={highlight?.tone}
            data-testid="ai-preview-block-card"
            key={block.id}
          >
            {highlight ? (
              <span className="ai-change-preview__block-badge">
                {highlight.badge}
              </span>
            ) : null}
            <Renderer block={block} mode="editor-preview" />
          </article>
        );
      })}
    </div>
  );
}

export function AiChangePreview({ changeSet, currentDocument, onApply, onDiscard }: Props) {
  const [deselected, setDeselected] = useState<ReadonlySet<number>>(new Set());
  const selection = useMemo(
    () => applySelectedOperations(currentDocument, changeSet.operations, (index) => !deselected.has(index)),
    [changeSet.operations, currentDocument, deselected]
  );
  const appliedIndexes = selection.statuses.flatMap((status, index) => (status === 'applied' ? [index] : []));
  const isPartial = appliedIndexes.length !== changeSet.operations.length;
  // Reviewing a subset previews exactly that subset; the full set keeps the server's document.
  const previewDocument = isPartial ? selection.document : changeSet.nextDocument;
  const changeHighlights = buildChangeHighlights(appliedIndexes.map((index) => changeSet.operations[index]));

  function toggleOperation(index: number) {
    setDeselected((current) => {
      const next = new Set(current);
      if (!next.delete(index)) {
        next.add(index);
      }
      return next;
    });
  }

  return (
    <section className="ai-change-preview">
      <div className="ai-change-preview__header">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="m-0 text-[18px] font-bold text-[#0f172a]" id="ai-change-preview-title">AI 修改预览</h2>
          {changeSet.source === 'builtin' ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#fed7aa] bg-[#fff7ed] px-2.5 py-0.5 text-[12px] font-medium text-[#9a3412]">
              内置生成器降级
            </span>
          ) : null}
        </div>
        {changeSet.notice ? (
          <div
            className={
              changeSet.source === 'builtin'
                ? 'flex items-start gap-2 rounded-xl border border-[#fed7aa] bg-[#fff7ed] px-3.5 py-2.5 text-[13px] leading-5 text-[#9a3412]'
                : 'flex items-start gap-2 rounded-xl border border-[#c7d2fe] bg-[#eef2ff]/70 px-3.5 py-2.5 text-[13px] leading-5 text-[#3730a3]'
            }
            data-testid="ai-preview-notice"
            role="status"
          >
            <svg
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" x2="12" y1="8" y2="12" />
              <line x1="12" x2="12.01" y1="16" y2="16" />
            </svg>
            <span>{changeSet.notice}</span>
          </div>
        ) : null}
        <strong className="text-[14px] text-[#334155]">{changeSet.summary}</strong>
        <div className="text-[13px] text-[#64748b]">用户意图：{changeSet.userIntent}</div>
        <div className="text-[13px] text-[#64748b]">建议操作数：{changeSet.operations.length}</div>
        <div className="text-[13px] text-[#64748b]">取消勾选不想要的修改，右侧预览会同步更新。</div>
      </div>

      <div className="ai-change-preview__body" data-testid="ai-change-preview-body">
        <div className="ai-change-preview__details" data-testid="ai-change-preview-details">
          <strong className="text-[14px] text-[#0f172a]">变更明细</strong>
          <div className="ai-change-preview__operation-list" data-testid="ai-change-operation-list">
            {changeSet.operations.map((operation, index) => {
              const presentation = getOperationPresentation({
                operation,
                currentDocument,
                nextDocument: changeSet.nextDocument
              });

              return (
                <article
                  key={`${operation.type}-${index}`}
                  className={[
                    'ai-change-preview__operation ui-panel p-3 flex flex-col gap-2',
                    selection.statuses[index] === 'applied' ? '' : 'opacity-60'
                  ].join(' ')}
                  data-change-status={selection.statuses[index]}
                  data-change-tone={getOperationTone(operation)}
                  data-testid="ai-change-operation"
                >
                  <label className="flex cursor-pointer items-center gap-2 flex-wrap">
                    <input
                      aria-label={`应用这条修改：${presentation.badge} ${presentation.title}`}
                      checked={!deselected.has(index)}
                      onChange={() => toggleOperation(index)}
                      type="checkbox"
                    />
                    <span className="ui-chip">{presentation.badge}</span>
                    <strong className="text-[13px] text-[#1e293b]">{presentation.title}</strong>
                  </label>
                  {selection.statuses[index] === 'blocked' ? (
                    <p className="m-0 text-[12px] text-[#b54708]">这条修改依赖一条已取消的修改，不会被应用。</p>
                  ) : null}
                  {presentation.details.length ? (
                    <ul className="m-0 pl-5 text-[13px] text-[#475569]">
                      {presentation.details.map((detail) => (
                        <li key={detail}>{detail}</li>
                      ))}
                    </ul>
                  ) : null}
                </article>
              );
            })}
          </div>
        </div>

        <div className="ai-change-preview__suggested">
          <strong className="text-[14px] text-[#0f172a]">建议后的问卷</strong>
          <div
            className="editor-preview-frame ai-change-preview__frame ai-change-preview__frame--full-width"
            data-preview-mode="desktop"
            data-testid="ai-preview-frame"
          >
            <SuggestedCanvasPreview document={previewDocument} highlights={changeHighlights} />
          </div>
        </div>
      </div>
      <div className="ai-change-preview__actions" data-testid="ai-change-preview-actions">
        <button className="ui-btn ui-btn-secondary" onClick={onDiscard} type="button">
          放弃修改
        </button>
        <button
          className="ui-btn ui-btn-primary"
          disabled={appliedIndexes.length === 0}
          onClick={() => onApply(appliedIndexes)}
          type="button"
        >
          {isPartial ? `应用所选修改（${appliedIndexes.length}）` : '应用修改'}
        </button>
      </div>
    </section>
  );
}
