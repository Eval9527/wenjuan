import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AiChangePreview } from '@/components/editor/AiChangePreview';
import { EditorStoreContext } from '@/components/editor/editor-store-context';
import { InspectorPanel } from '@/components/editor/InspectorPanel';
import { createToolCallInterpreter } from '@/features/ai-assistant/tools';
import { blockDefinitions } from '@/features/block-library/definitions';
import { createEditorStore } from '@/features/editor-core/store';
import type { SurveyResponseRecord } from '@/features/persistence/contracts';
import { SurveyRenderer } from '@/features/renderer/SurveyRenderer';
import { buildSurveyResponseAnalytics } from '@/features/responses/analytics';
import { redactTextAnswers } from '@/features/responses/redaction';
import { MAX_INPUT_ANSWER_LENGTH, validateSurveyAnswers } from '@/features/responses/validation';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import {
  surveyBlockSchema,
  surveyDocumentSchema,
  type RatingBlock,
  type SelectBlock,
  type SurveyBlock,
  type TextareaBlock
} from '@/features/survey-schema/schema';

const comment: TextareaBlock = { id: 'comment', type: 'textarea', label: '建议', placeholder: '详细说明' };
const rating: RatingBlock = { id: 'rating', type: 'rating', label: '满意度' };
const options = [{ id: 'a', text: '上午' }, { id: 'b', text: '下午' }];
const session: SelectBlock = { id: 'session', type: 'select', label: '场次', options };

function survey(...blocks: SurveyBlock[]) {
  return { ...createEmptySurvey({ id: 'demo' }), blocks };
}

function response(answers: SurveyResponseRecord['answers']): SurveyResponseRecord {
  return { id: crypto.randomUUID(), surveyId: 'demo', version: 1, submittedAt: '2026-01-01', answers };
}

describe('question schemas and AI operations', () => {
  it('parses all three types, defaults to five stars and enforces their fields', () => {
    expect(surveyDocumentSchema.parse(survey(comment, session, rating)).blocks).toEqual([
      comment, session, { ...rating, maxRating: 5 }
    ]);
    expect(blockDefinitions.rating.create('rating').maxRating).toBe(5);
    expect(surveyBlockSchema.safeParse({ ...session, options: [] }).success).toBe(false);
    expect(surveyBlockSchema.safeParse({ ...comment, placeholder: 7 }).success).toBe(false);
    for (const maxRating of [3, 10]) {
      expect(surveyBlockSchema.safeParse({ ...rating, maxRating }).success).toBe(true);
    }
    for (const maxRating of [2, 11, 3.5, '5']) {
      expect(surveyBlockSchema.safeParse({ ...rating, maxRating }).success).toBe(false);
    }
  });

  it('builds new questions through tools and previews their fields without mutating the draft', () => {
    const currentDocument = survey({ ...rating, maxRating: 3 });
    const tool = createToolCallInterpreter(currentDocument);
    for (const args of [
      comment,
      { ...session, options: ['上午', '下午'], placeholder: '选择场次' },
      { type: 'rating', label: '推荐度' },
      { type: 'rating', label: '体验', maxRating: 10 }
    ]) {
      expect(tool.interpret({ name: 'add_block', args }).ok).toBe(true);
    }
    expect(tool.interpret({ name: 'update_block', args: { blockId: 'rating', maxRating: 7 } }).ok).toBe(true);
    expect(tool.document.blocks).toMatchObject([
      { type: 'rating', maxRating: 7 },
      { type: 'textarea', placeholder: '详细说明' },
      { type: 'select', options: [{ text: '上午' }, { text: '下午' }] },
      { type: 'rating', maxRating: 5 },
      { type: 'rating', maxRating: 10 }
    ]);
    expect(currentDocument.blocks).toEqual([{ ...rating, maxRating: 3 }]);
    render(
      <AiChangePreview
        currentDocument={currentDocument}
        changeSet={{
          id: 'changes',
          userIntent: '完善反馈问卷',
          summary: '新增问题并调整评分上限',
          basedOnVersion: 1,
          operations: tool.operations,
          nextDocument: tool.document
        }}
        onApply={vi.fn()}
        onDiscard={vi.fn()}
      />
    );
    for (const detail of ['最高星级：3 星 → 7 星', '最高星级：10 星', '占位提示：详细说明', '占位提示：选择场次']) {
      expect(screen.getByText(detail)).toBeInTheDocument();
    }
  });

  it('updates placeholders and options, retaining option ids and rejecting malformed changes', () => {
    const tool = createToolCallInterpreter(survey(comment, session, rating));
    tool.interpret({ name: 'update_block', args: { blockId: 'comment', placeholder: '欢迎留言' } });
    tool.interpret({
      name: 'update_block',
      args: { blockId: 'session', placeholder: '时间', options: ['下午'], required: true }
    });
    expect(tool.document.blocks).toEqual([
      { ...comment, placeholder: '欢迎留言' },
      { ...session, placeholder: '时间', options: [options[1]], required: true },
      rating
    ]);
    for (const args of [{ ...rating, maxRating: 11 }, { ...session, options: [] }]) {
      expect(tool.interpret({ name: 'add_block', args }).ok).toBe(false);
    }
    for (const maxRating of [2, 3.5, '7']) {
      expect(tool.interpret({ name: 'update_block', args: { blockId: 'rating', maxRating } }).ok).toBe(false);
    }
    expect(tool.operations).toHaveLength(2);
  });
});

describe('published and editor rendering', () => {
  it.each(['published-desktop', 'published-mobile'] as const)('submits native FormData in %s mode', (mode) => {
    const document = survey(
      { ...comment, required: true },
      { ...session, required: true, placeholder: '选择场次' },
      { ...rating, required: true, maxRating: 10 }
    );
    render(<form aria-label="答卷"><SurveyRenderer document={document} mode={mode} /></form>);
    const form = screen.getByRole<HTMLFormElement>('form');
    const text = screen.getByRole('textbox', { name: '建议' });
    const select = screen.getByRole('combobox', { name: '场次' });
    expect(text).toHaveAttribute('rows', '4');
    expect(text).toBeRequired();
    expect(select).toHaveDisplayValue('选择场次');
    expect(select).toBeRequired();
    fireEvent.change(text, { target: { value: '第一行\n第二行' } });
    fireEvent.change(select, { target: { value: '下午' } });
    expect(form.checkValidity()).toBe(false);
    expect(screen.getAllByRole('radio')).toHaveLength(10);
    fireEvent.click(screen.getByRole('radio', { name: '1 星' }));
    fireEvent.click(screen.getByRole('radio', { name: '10 星' }));
    expect(form.checkValidity()).toBe(true);
    const data = new FormData(form);
    expect(data.getAll('rating')).toEqual(['10']);
    const answers = { comment: '第一行\n第二行', session: '下午', rating: '10' };
    expect(Object.fromEntries(data)).toEqual(answers);
    expect(validateSurveyAnswers(document, Object.fromEntries(data))).toEqual({ ok: true, answers });
  });

  it('keeps controls out of focus and prevents star selection on the canvas', () => {
    render(<SurveyRenderer document={survey(comment, session, rating)} mode="editor-preview" />);
    const text = screen.getByRole('textbox');
    const select = screen.getByRole('combobox');
    const stars = screen.getAllByRole('radio');
    expect(text).toHaveAttribute('readonly');
    expect(select).toHaveDisplayValue('请选择');
    expect(stars).toHaveLength(5);
    for (const control of [text, select, ...stars]) {
      expect(control).toHaveAttribute('tabindex', '-1');
      expect(control).toBeDisabled();
      control.click();
      expect(control).not.toHaveFocus();
    }
    for (const star of stars) expect(star).not.toBeChecked();
  });
});

describe('answers and statistics', () => {
  it('treats untouched controls as blank and enforces required fields and published options', () => {
    const document = survey(comment, session, rating);
    expect(validateSurveyAnswers(document, { session: '', comment: '  ' })).toEqual({ ok: true, answers: {} });
    for (const block of [comment, session, rating]) {
      const required = survey({ ...block, required: true });
      expect(validateSurveyAnswers(required, {}).ok).toBe(false);
      expect(validateSurveyAnswers(required, { [block.id]: '' }).ok).toBe(false);
    }
    for (const answers of [
      { comment: '字'.repeat(MAX_INPUT_ANSWER_LENGTH + 1) },
      { session: '晚场' },
      { session: ['上午', '下午'] }
    ]) {
      expect(validateSurveyAnswers(document, answers).ok).toBe(false);
    }
  });

  it('only accepts canonical integer strings within the published star range', () => {
    for (const value of ['0', '6', '2.5', '03', '3.0', '2e0', ' 3', 3, ['3'], ['2', '3']]) {
      expect(validateSurveyAnswers(survey(rating), { rating: value }).ok).toBe(false);
    }
    expect(validateSurveyAnswers(survey({ ...rating, maxRating: 3 }), { rating: '4' }).ok).toBe(false);
    expect(validateSurveyAnswers(survey(rating), { rating: '5' })).toEqual({ ok: true, answers: { rating: '5' } });
  });

  it('redacts free text, summarizes choices and distributes valid ratings across every star level', () => {
    const document = survey(comment, session, { ...rating, maxRating: 3 });
    const responses = [
      response({ comment: '请联系我', session: '下午', rating: '2' }),
      response({ rating: '3' }),
      response({ rating: '9' }),
      response({})
    ];
    expect(redactTextAnswers(document, responses)[0].answers).toEqual({ session: '下午', rating: '2' });
    expect(buildSurveyResponseAnalytics(document, responses).questions).toMatchObject([
      { type: 'textarea', answers: ['请联系我'], answerCount: 1, emptyCount: 3 },
      { type: 'select', options: [{ count: 0 }, { label: '下午', count: 1, percentage: 25 }] },
      {
        type: 'rating', maxRating: 3, answeredCount: 2, emptyCount: 2, average: 2.5,
        distribution: [
          { score: 1, count: 0, percentage: 0 },
          { score: 2, count: 1, percentage: 50 },
          { score: 3, count: 1, percentage: 50 }
        ]
      }
    ]);
    expect(buildSurveyResponseAnalytics(survey(rating), []).questions[0]).toMatchObject({
      average: null, answeredCount: 0, maxRating: 5
    });
  });
});

function renderInspector(block: SurveyBlock, readOnly = false) {
  const store = createEditorStore({ surveyId: 'demo', initialSurvey: survey(block) });
  store.getState().selectBlock(block.id);
  render(
    <EditorStoreContext.Provider value={store}>
      <InspectorPanel readOnly={readOnly} />
    </EditorStoreContext.Provider>
  );
  expect(screen.getByText(blockDefinitions[block.type].questionName)).toBeInTheDocument();
  return store;
}

describe('inspector', () => {
  it.each(['singleChoice', 'multiChoice', 'select'] as const)('moves and removes %s options with undo', (type) => {
    const store = renderInspector({ ...session, type });
    const button = (name: string) => screen.getByRole('button', { name });
    const block = () => store.getState().survey.blocks[0];
    expect(button('上移选项 1')).toBeDisabled();
    expect(button('下移选项 2')).toBeDisabled();
    fireEvent.click(button('下移选项 1'));
    expect(block()).toMatchObject({ options: [options[1], options[0]] });
    fireEvent.click(button('上移选项 2'));
    expect(block()).toMatchObject({ options });
    fireEvent.click(button('删除选项 1'));
    expect(block()).toMatchObject({ options: [options[1]] });
    expect(button('删除选项 1')).toBeDisabled();
    expect(button('下移选项 1')).toBeDisabled();
    act(() => store.getState().undo());
    expect(block()).toMatchObject({ options });
  });

  it('avoids duplicate default labels after deleting and adding options', () => {
    renderInspector(blockDefinitions.select.create('test'));
    fireEvent.click(screen.getByRole('button', { name: '删除选项 1' }));
    fireEvent.click(screen.getByRole('button', { name: '添加选项' }));
    expect(screen.getByLabelText('选项文案 1')).toHaveValue('选项 2');
    expect(screen.getByLabelText('选项文案 2')).toHaveValue('选项 3');
  });

  it.each([comment, session])('edits the $type placeholder and required flag', (block) => {
    const store = renderInspector(block);
    fireEvent.change(screen.getByLabelText('占位提示'), { target: { value: '提示' } });
    fireEvent.click(screen.getByLabelText('必填'));
    expect(store.getState().survey.blocks[0]).toMatchObject({ placeholder: '提示', required: true });
  });

  it('offers three to ten stars and stores a numeric maximum', () => {
    const store = renderInspector(rating);
    const limit = screen.getByLabelText('最高星级');
    expect(limit).toHaveValue('5');
    expect(screen.getAllByRole('option').map((item) => item.textContent)).toEqual([
      '3 星', '4 星', '5 星', '6 星', '7 星', '8 星', '9 星', '10 星'
    ]);
    fireEvent.change(limit, { target: { value: '10' } });
    expect(store.getState().survey.blocks[0]).toMatchObject({ maxRating: 10 });
  });

  it('disables all option actions in read-only mode', () => {
    renderInspector(session, true);
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
  });
});
