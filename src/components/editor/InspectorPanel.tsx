'use client';

import { arrayMove } from '@dnd-kit/sortable';
import {
  blockDefinitions,
  DEFAULT_MAX_RATING,
  getBlockDisplayText,
  isQuestionBlock,
  MAX_RATING_STARS,
  MIN_RATING_STARS
} from '@/features/block-library/definitions';
import { getEligibleConditionSources } from '@/features/survey-schema/logic';
import type { ChoiceOption, SurveyBlock, TitleBlock, VisibilityCondition } from '@/features/survey-schema/schema';
import { useEditorStore } from './editor-store-context';

function Field({
  children,
  label
}: {
  children: React.ReactNode;
  label: string;
}) {
  return (
    <label className="ui-field">
      <span className="ui-field-label">{label}</span>
      {children}
    </label>
  );
}

const ratingLimits = Array.from(
  { length: MAX_RATING_STARS - MIN_RATING_STARS + 1 },
  (_, index) => MIN_RATING_STARS + index
);

export function InspectorPanel({
  readOnly = false,
  onQuickAiPrompt
}: {
  readOnly?: boolean;
  onQuickAiPrompt?: (prompt: string, focusBlockId?: string) => void;
}) {
  const survey = useEditorStore((state) => state.survey);
  const selectedBlock = useEditorStore((state) =>
    state.survey.blocks.find((block) => block.id === state.selectedBlockId) ?? null
  );
  const updateBlock = useEditorStore((state) => state.updateBlock);
  const dispatch = useEditorStore((state) => state.dispatch);
  const options = selectedBlock && 'options' in selectedBlock ? selectedBlock.options : null;

  function patchSelectedBlock(patch: Partial<SurveyBlock>) {
    if (!selectedBlock || readOnly) {
      return;
    }

    updateBlock(selectedBlock.id, patch);
  }

  function updateChoiceOption(optionIndex: number, text: string) {
    if (!options) return;

    patchSelectedBlock({
      options: options.map((option, currentIndex) =>
        currentIndex === optionIndex ? { ...option, text } : option
      )
    });
  }

  // Each list operation gets its own undo step, even immediately after a text edit.
  function replaceOptions(nextOptions: ChoiceOption[]) {
    if (!selectedBlock || readOnly || !nextOptions.length) return;
    dispatch([{ type: 'updateBlock', blockId: selectedBlock.id, changes: { options: nextOptions } }]);
  }

  function addChoiceOption() {
    if (!options) return;

    let number = options.length + 1;
    while (options.some((option) => option.text === `选项 ${number}`)) number += 1;
    const nextOption: ChoiceOption = {
      id: `option-${crypto.randomUUID()}`,
      text: `选项 ${number}`
    };

    replaceOptions([...options, nextOption]);
  }

  if (!selectedBlock) {
    return (
      <section
        className="flex min-h-[220px] flex-col items-center justify-center text-center text-[#8c8b85] text-sm"
        data-testid="inspector-empty-state"
      >
        <div>请先在左侧或中间画布选中一个组件</div>
      </section>
    );
  }

  const isQuestion = isQuestionBlock(selectedBlock);
  const canAlign = selectedBlock.type === 'title' || selectedBlock.type === 'paragraph';
  const displayText = getBlockDisplayText(selectedBlock);
  const eligibleSources = isQuestion ? getEligibleConditionSources(survey, selectedBlock.id) : [];
  const currentCondition = 'visibleWhen' in selectedBlock ? selectedBlock.visibleWhen : undefined;
  const activeConditionSource = currentCondition
    ? eligibleSources.find((item) => item.block.id === currentCondition.blockId) ?? null
    : null;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-black/[0.08]">
        <h3 className="text-[16px] font-bold text-[#161615] m-0">组件属性</h3>
        <span className="ui-chip">{blockDefinitions[selectedBlock.type].questionName}</span>
        {readOnly ? <span className="ui-chip ui-chip-warning">只读</span> : null}
      </div>

      {!readOnly && onQuickAiPrompt ? (
        <div className="ui-panel-soft p-3.5" data-testid="inspector-quick-ai">
          <div className="flex items-center justify-between gap-2">
            <strong className="text-[13px] font-[600] text-[#101828]">单题 AI 快捷优化</strong>
            <span className="text-[11px] text-[#667085]">先预览再应用</span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              className="ui-btn ui-btn-secondary !min-h-[32px] !px-3 text-xs"
              onClick={() =>
                onQuickAiPrompt(
                  `润色「${displayText}」的文案，让表达更清晰自然，保持题型和其余题目不变`,
                  selectedBlock.id
                )
              }
              type="button"
            >
              AI 润色文案
            </button>
            {options && 'label' in selectedBlock ? (
              <button
                className="ui-btn ui-btn-secondary !min-h-[32px] !px-3 text-xs"
                onClick={() =>
                  onQuickAiPrompt(
                    `为「${selectedBlock.label}」补充 2-3 个常见且互斥的合理选项，保留已有选项，不要改动其他题目`,
                    selectedBlock.id
                  )
                }
                type="button"
              >
                AI 补全选项
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-4">
        {selectedBlock.type === 'title' ? (
          <Field label="标题文案">
            <input
              aria-label="标题文案"
              className="ui-input"
              disabled={readOnly}
              onChange={(event) => patchSelectedBlock({ label: event.target.value })}
              type="text"
              value={selectedBlock.label}
            />
          </Field>
        ) : null}

        {selectedBlock.type === 'paragraph' ? (
          <Field label="段落内容">
            <textarea
              aria-label="段落内容"
              className="ui-textarea"
              disabled={readOnly}
              onChange={(event) =>
                patchSelectedBlock({
                  content: event.target.value || ' '
                } as Partial<SurveyBlock>)
              }
              rows={6}
              value={selectedBlock.content}
            />
          </Field>
        ) : null}

        {isQuestion ? (
          <>
            <Field label="题目标题">
              <input
                aria-label="题目标题"
                className="ui-input"
                disabled={readOnly}
                onChange={(event) => patchSelectedBlock({ label: event.target.value })}
                type="text"
                value={selectedBlock.label}
              />
            </Field>

            <Field label="题目描述">
              <textarea
                aria-label="题目描述"
                className="ui-textarea"
                disabled={readOnly}
                onChange={(event) => patchSelectedBlock({ description: event.target.value || undefined })}
                rows={3}
                value={selectedBlock.description ?? ''}
              />
            </Field>

            <label className="flex items-center gap-3 rounded-2xl border border-[#d7dee8] bg-[#f8fafc] px-4 py-3 text-sm font-medium text-[#101828]">
              <input
                aria-label="必填"
                checked={selectedBlock.required ?? false}
                disabled={readOnly}
                onChange={(event) => patchSelectedBlock({ required: event.target.checked || undefined })}
                type="checkbox"
              />
              <span>设为必填</span>
            </label>
          </>
        ) : null}

        {selectedBlock.type === 'title' ? (
          <>
            <Field label="标题层级">
              <select
                aria-label="标题层级"
                className="ui-select"
                disabled={readOnly}
                onChange={(event) => {
                  patchSelectedBlock({
                    level: Number(event.target.value) as TitleBlock['level']
                  } as Partial<SurveyBlock>);
                }}
                value={String(selectedBlock.level)}
              >
                <option value={1}>主标题 (H1)</option>
                <option value={2}>大标题 (H2)</option>
                <option value={3}>小标题 (H3)</option>
              </select>
            </Field>
          </>
        ) : null}

        {canAlign ? (
          <>
            <Field label="对齐方式">
              <select
                aria-label="对齐方式"
                className="ui-select"
                disabled={readOnly}
                onChange={(event) =>
                  patchSelectedBlock({
                    align: event.target.value as TitleBlock['align']
                  } as Partial<SurveyBlock>)
                }
                value={selectedBlock.align || 'left'}
              >
                <option value="left">居左</option>
                <option value="center">居中</option>
                <option value="right">居右</option>
              </select>
            </Field>
          </>
        ) : null}

        {blockDefinitions[selectedBlock.type].ai.fields.includes('placeholder') ? (
          <Field label="占位提示">
            <input
              aria-label="占位提示"
              className="ui-input"
              disabled={readOnly}
              onChange={(event) => patchSelectedBlock({ placeholder: event.target.value || undefined })}
              type="text"
              value={'placeholder' in selectedBlock ? selectedBlock.placeholder ?? '' : ''}
            />
          </Field>
        ) : null}

        {selectedBlock.type === 'rating' ? (
          <Field label="最高星级">
            <select
              aria-label="最高星级"
              className="ui-select"
              disabled={readOnly}
              onChange={(event) => patchSelectedBlock({ maxRating: Number(event.target.value) })}
              value={selectedBlock.maxRating ?? DEFAULT_MAX_RATING}
            >
              {ratingLimits.map((limit) => <option key={limit} value={limit}>{limit} 星</option>)}
            </select>
          </Field>
        ) : null}

        {selectedBlock.type === 'number' ? (
          <div className="ui-panel-soft flex flex-col gap-3 p-3.5">
            <strong className="text-[13px] font-semibold text-[#161615]">数值约束</strong>
            <div className="grid grid-cols-2 gap-2.5">
              <Field label="最小值">
                <input
                  aria-label="最小值"
                  className="ui-input"
                  disabled={readOnly}
                  onChange={(event) => {
                    const value = event.target.value.trim();
                    patchSelectedBlock({ min: value === '' ? undefined : Number(value) } as Partial<SurveyBlock>);
                  }}
                  placeholder="不限"
                  type="number"
                  value={selectedBlock.min ?? ''}
                />
              </Field>
              <Field label="最大值">
                <input
                  aria-label="最大值"
                  className="ui-input"
                  disabled={readOnly}
                  onChange={(event) => {
                    const value = event.target.value.trim();
                    patchSelectedBlock({ max: value === '' ? undefined : Number(value) } as Partial<SurveyBlock>);
                  }}
                  placeholder="不限"
                  type="number"
                  value={selectedBlock.max ?? ''}
                />
              </Field>
            </div>
            <Field label="数值单位">
              <input
                aria-label="数值单位"
                className="ui-input"
                disabled={readOnly}
                onChange={(event) => patchSelectedBlock({ unit: event.target.value || undefined } as Partial<SurveyBlock>)}
                placeholder="例如：岁、元、人"
                type="text"
                value={selectedBlock.unit ?? ''}
              />
            </Field>
          </div>
        ) : null}

        {selectedBlock.type === 'nps' ? (
          <div className="ui-panel-soft flex flex-col gap-3 p-3.5">
            <strong className="text-[13px] font-semibold text-[#161615]">量表两端文案</strong>
            <Field label="0 分说明">
              <input
                aria-label="0 分说明"
                className="ui-input"
                disabled={readOnly}
                onChange={(event) => patchSelectedBlock({ minLabel: event.target.value || undefined } as Partial<SurveyBlock>)}
                placeholder="完全不愿意"
                type="text"
                value={selectedBlock.minLabel ?? ''}
              />
            </Field>
            <Field label="10 分说明">
              <input
                aria-label="10 分说明"
                className="ui-input"
                disabled={readOnly}
                onChange={(event) => patchSelectedBlock({ maxLabel: event.target.value || undefined } as Partial<SurveyBlock>)}
                placeholder="非常愿意"
                type="text"
                value={selectedBlock.maxLabel ?? ''}
              />
            </Field>
          </div>
        ) : null}

        {options ? (
          <section className="ui-panel-soft p-4">
            <div className="flex items-center justify-between gap-3">
              <strong className="text-[14px] leading-6 text-[#161615]">选项</strong>
              <button className="ui-btn ui-btn-secondary !min-h-[30px] !px-3 text-xs" disabled={readOnly} onClick={addChoiceOption} type="button">
                添加选项
              </button>
            </div>
            <div className="mt-3 flex flex-col gap-3">
              {options.map((option, index) => (
                <div className="inspector-option" key={option.id}>
                  <Field label={`选项文案 ${index + 1}`}>
                    <input
                      aria-label={`选项文案 ${index + 1}`}
                      className="ui-input"
                      disabled={readOnly}
                      onChange={(event) => updateChoiceOption(index, event.target.value)}
                      type="text"
                      value={option.text}
                    />
                  </Field>
                  <div className="inspector-option-actions">
                    <button
                      aria-label={`上移选项 ${index + 1}`}
                      className="ui-btn ui-btn-secondary"
                      disabled={readOnly || index === 0}
                      onClick={() => replaceOptions(arrayMove(options, index, index - 1))}
                      type="button"
                    >
                      上移
                    </button>
                    <button
                      aria-label={`下移选项 ${index + 1}`}
                      className="ui-btn ui-btn-secondary"
                      disabled={readOnly || index === options.length - 1}
                      onClick={() => replaceOptions(arrayMove(options, index, index + 1))}
                      type="button"
                    >
                      下移
                    </button>
                    <button
                      aria-label={`删除选项 ${index + 1}`}
                      className="ui-btn ui-btn-danger"
                      disabled={readOnly || options.length <= 1}
                      onClick={() => replaceOptions(options.filter((_, current) => current !== index))}
                      type="button"
                    >
                      删除
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {isQuestion ? (
          <section className="ui-panel-soft flex flex-col gap-3 p-3.5" data-testid="inspector-logic-section">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-[13px] font-semibold text-[#161615]">显示逻辑（答题分叉）</strong>
              {currentCondition ? (
                <button
                  className="text-xs font-medium text-[#dc2626] hover:underline disabled:opacity-50"
                  disabled={readOnly}
                  onClick={() => patchSelectedBlock({ visibleWhen: undefined } as Partial<SurveyBlock>)}
                  type="button"
                >
                  清除条件
                </button>
              ) : null}
            </div>
            {eligibleSources.length === 0 ? (
              <p className="m-0 text-xs leading-5 text-[#8c8b85]">
                在当前题之前添加单选、多选、下拉或评分题后，可设置按答案分叉显示本题。
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                <Field label="当以下前置题满足条件时显示本题">
                  <select
                    aria-label="前置触发题目"
                    className="ui-select"
                    disabled={readOnly}
                    onChange={(event) => {
                      const sourceId = event.target.value;
                      if (!sourceId) {
                        patchSelectedBlock({ visibleWhen: undefined } as Partial<SurveyBlock>);
                        return;
                      }
                      const chosen = eligibleSources.find((item) => item.block.id === sourceId);
                      const firstValue = chosen?.values[0] ?? '';
                      if (!firstValue) return;
                      patchSelectedBlock({
                        visibleWhen: {
                          blockId: sourceId,
                          operator: chosen?.block.type === 'multiChoice' ? 'includes' : 'equals',
                          value: firstValue
                        }
                      } as Partial<SurveyBlock>);
                    }}
                    value={currentCondition?.blockId ?? ''}
                  >
                    <option value="">始终显示（无条件）</option>
                    {eligibleSources.map(({ block }) => (
                      <option key={block.id} value={block.id}>
                        {getBlockDisplayText(block)}
                      </option>
                    ))}
                  </select>
                </Field>

                {currentCondition && activeConditionSource ? (
                  <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-2">
                    <Field label="条件">
                      <select
                        aria-label="分叉条件关系"
                        className="ui-select"
                        disabled={readOnly}
                        onChange={(event) =>
                          patchSelectedBlock({
                            visibleWhen: {
                              ...currentCondition,
                              operator: event.target.value as VisibilityCondition['operator']
                            }
                          } as Partial<SurveyBlock>)
                        }
                        value={currentCondition.operator}
                      >
                        <option value="equals">等于</option>
                        <option value="notEquals">不等于</option>
                        <option value="includes">包含</option>
                      </select>
                    </Field>
                    <Field label="目标选项 / 分值">
                      <select
                        aria-label="分叉目标值"
                        className="ui-select"
                        disabled={readOnly}
                        onChange={(event) =>
                          patchSelectedBlock({
                            visibleWhen: {
                              ...currentCondition,
                              value: event.target.value
                            }
                          } as Partial<SurveyBlock>)
                        }
                        value={currentCondition.value}
                      >
                        {activeConditionSource.values.map((val) => (
                          <option key={val} value={val}>
                            {val}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                ) : null}
              </div>
            )}
          </section>
        ) : null}
      </div>
    </section>
  );
}
