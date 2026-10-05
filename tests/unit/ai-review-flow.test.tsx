import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiChangePreview } from '@/components/editor/AiChangePreview';
import { EditorShell } from '@/components/editor/EditorShell';
import type { AiDraftChangeSet } from '@/features/ai-assistant/types';
import type { SurveyDocument } from '@/features/survey-schema/schema';

const currentDocument: SurveyDocument = {
  id: 'demo',
  title: '活动报名表',
  blocks: [
    { id: 'title-1', type: 'title', label: '活动报名表', level: 1 },
    { id: 'name', type: 'input', label: '姓名' }
  ],
  settings: { submitLabel: '提交' },
  meta: { version: 2, createdAt: '2026-04-13T00:00:00.000Z', updatedAt: '2026-04-13T00:00:00.000Z' }
};

const changeSet: AiDraftChangeSet = {
  id: 'change-1',
  basedOnVersion: 2,
  userIntent: '补充联系方式并删除姓名',
  summary: '新增 2 个题目，删除 1 个题目',
  operations: [
    { type: 'addBlock', block: { id: 'phone', type: 'input', label: '手机号' }, afterBlockId: 'name' },
    { type: 'addBlock', block: { id: 'email', type: 'input', label: '邮箱' }, afterBlockId: 'phone' },
    { type: 'removeBlock', blockId: 'name' }
  ],
  nextDocument: {
    ...currentDocument,
    blocks: [
      currentDocument.blocks[0],
      { id: 'phone', type: 'input', label: '手机号' },
      { id: 'email', type: 'input', label: '邮箱' }
    ],
    meta: { ...currentDocument.meta, version: 3 }
  }
};

function previewLabels() {
  return screen.getAllByTestId('ai-preview-block-card').map((card) => card.getAttribute('data-block-id'));
}

describe('reviewing an AI change set', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('applies every operation by default', () => {
    const onApply = vi.fn();
    render(<AiChangePreview changeSet={changeSet} currentDocument={currentDocument} onApply={onApply} onDiscard={() => undefined} />);

    expect(previewLabels()).toEqual(['title-1', 'phone', 'email']);
    fireEvent.click(screen.getByRole('button', { name: '应用修改' }));

    expect(onApply).toHaveBeenCalledWith([0, 1, 2]);
  });

  it('lets the reviewer drop one operation and previews exactly what remains', () => {
    const onApply = vi.fn();
    render(<AiChangePreview changeSet={changeSet} currentDocument={currentDocument} onApply={onApply} onDiscard={() => undefined} />);

    fireEvent.click(screen.getByRole('checkbox', { name: /删除 填写框 · 姓名/ }));

    expect(previewLabels()).toEqual(['title-1', 'name', 'phone', 'email']);
    fireEvent.click(screen.getByRole('button', { name: '应用所选修改（2）' }));
    expect(onApply).toHaveBeenCalledWith([0, 1]);
  });

  it('marks operations that depended on a dropped one and does not apply them', () => {
    const onApply = vi.fn();
    render(<AiChangePreview changeSet={changeSet} currentDocument={currentDocument} onApply={onApply} onDiscard={() => undefined} />);

    fireEvent.click(screen.getByRole('checkbox', { name: /新增 填写框 · 手机号/ }));

    const cards = screen.getAllByTestId('ai-change-operation');
    expect(cards.map((card) => card.getAttribute('data-change-status'))).toEqual(['skipped', 'blocked', 'applied']);
    expect(within(cards[1]).getByText(/依赖一条已取消的修改/)).toBeInTheDocument();
    expect(previewLabels()).toEqual(['title-1']);

    fireEvent.click(screen.getByRole('button', { name: '应用所选修改（1）' }));
    expect(onApply).toHaveBeenCalledWith([2]);
  });

  it('disables apply when nothing is selected', () => {
    render(<AiChangePreview changeSet={changeSet} currentDocument={currentDocument} onApply={() => undefined} onDiscard={() => undefined} />);

    for (const checkbox of screen.getAllByRole('checkbox')) {
      fireEvent.click(checkbox);
    }

    expect(screen.getByRole('button', { name: '应用所选修改（0）' })).toBeDisabled();
  });
});

describe('streamed AI suggestions in the editor', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows operations as they arrive, then applies only the ones the reviewer keeps', async () => {
    const encoder = new TextEncoder();
    let pushEvent: (event: object) => void = () => undefined;
    let finish: () => void = () => undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        pushEvent = (event) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        finish = () => controller.close();
      }
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/ai/changes') {
        return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } });
      }

      return new Response('{}', { status: 404 });
    });

    render(<EditorShell initialSurvey={{ ...currentDocument, meta: { ...currentDocument.meta, version: 2 } }} surveyId="demo" />);

    fireEvent.change(screen.getByLabelText('AI prompt'), { target: { value: '补充联系方式并删除姓名' } });
    fireEvent.click(screen.getByRole('button', { name: '生成修改建议' }));

    pushEvent({ type: 'operation', operation: changeSet.operations[0] });
    const liveList = await screen.findByRole('list', { name: 'AI 正在生成的修改' });
    expect(within(liveList).getByText('新增填写框 · 手机号')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    pushEvent({ type: 'operation', operation: changeSet.operations[1] });
    pushEvent({ type: 'operation', operation: changeSet.operations[2] });
    await waitFor(() => expect(within(liveList).getByText('删除 · 姓名')).toBeInTheDocument());

    pushEvent({ type: 'done', changeSet });
    finish();

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /删除 填写框 · 姓名/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: '应用所选修改（2）' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('姓名')).toBeInTheDocument();
    expect(screen.getByLabelText('手机号')).toBeInTheDocument();
    expect(screen.getByLabelText('邮箱')).toBeInTheDocument();
  });
});
