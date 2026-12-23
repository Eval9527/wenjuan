import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EditorShell } from '@/components/editor/EditorShell';
import type { SurveyDocument } from '@/features/survey-schema/schema';

function createSurvey(): SurveyDocument {
  return {
    id: 'demo-shortcuts',
    title: '体验测试问卷',
    description: '初始说明',
    blocks: [
      { id: 'input-1', type: 'input', label: '姓名', placeholder: '请输入姓名' },
      {
        id: 'single-1',
        type: 'singleChoice',
        label: '满意度',
        options: [
          { id: 'o1', text: '满意' },
          { id: 'o2', text: '一般' }
        ]
      }
    ],
    settings: { submitLabel: '提交问卷' },
    meta: {
      version: 1,
      createdAt: '2026-04-13T00:00:00.000Z',
      updatedAt: '2026-04-13T00:00:00.000Z'
    }
  };
}

describe('Editor shortcuts, toolbar, QR modal, and survey settings', () => {
  it('triggers onSave on Cmd+S and Ctrl+S even when focused inside an input', () => {
    const onSave = vi.fn();
    render(<EditorShell initialSurvey={createSurvey()} onSave={onSave} surveyId="demo-shortcuts" />);

    const titleInput = screen.getByLabelText('问卷标题');
    titleInput.focus();

    fireEvent.keyDown(titleInput, { key: 's', metaKey: true });
    expect(onSave).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(titleInput, { key: 'S', ctrlKey: true });
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it('supports undo, redo, and Delete/Backspace removal outside input elements', () => {
    render(<EditorShell initialSurvey={createSurvey()} surveyId="demo-shortcuts" />);

    fireEvent.click(screen.getByLabelText('姓名'));
    expect(screen.getAllByTestId('canvas-block-card')).toHaveLength(2);

    // Move focus to a non-input element (canvas container / body)
    (document.activeElement as HTMLElement | null)?.blur?.();

    fireEvent.keyDown(window, { key: 'Delete' });
    expect(screen.getAllByTestId('canvas-block-card')).toHaveLength(1);

    fireEvent.keyDown(window, { key: 'z', metaKey: true });
    expect(screen.getAllByTestId('canvas-block-card')).toHaveLength(2);

    fireEvent.keyDown(window, { key: 'z', metaKey: true, shiftKey: true });
    expect(screen.getAllByTestId('canvas-block-card')).toHaveLength(1);

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(screen.getAllByTestId('canvas-block-card')).toHaveLength(2);

    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    expect(screen.getAllByTestId('canvas-block-card')).toHaveLength(1);
  });

  it('does not delete selected block or intercept undo/redo when an input or contentEditable is focused', () => {
    render(<EditorShell initialSurvey={createSurvey()} surveyId="demo-shortcuts" />);

    fireEvent.click(screen.getByLabelText('姓名'));
    expect(screen.getAllByTestId('canvas-block-card')).toHaveLength(2);

    const labelInput = screen.getByLabelText('题目标题');
    labelInput.focus();
    fireEvent.keyDown(labelInput, { key: 'Backspace' });
    fireEvent.keyDown(labelInput, { key: 'Delete' });
    fireEvent.keyDown(labelInput, { key: 'z', metaKey: true });
    expect(screen.getAllByTestId('canvas-block-card')).toHaveLength(2);

    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    document.body.appendChild(editable);
    editable.focus();
    fireEvent.keyDown(editable, { key: 'Backspace' });
    expect(screen.getAllByTestId('canvas-block-card')).toHaveLength(2);
    editable.remove();
  });

  it('keeps the editor toolbar cluster visible without hidden lg:flex', () => {
    render(<EditorShell initialSurvey={createSurvey()} surveyId="demo-shortcuts" />);

    const undoButton = screen.getByRole('button', { name: '撤销' });
    const cluster = undoButton.closest('.editor-toolbar-cluster');
    expect(cluster).toBeTruthy();
    expect(cluster).not.toHaveClass('hidden');
  });

  it('opens and closes the ShareQrModal from the published editor top bar', () => {
    render(
      <EditorShell
        initialSurvey={createSurvey()}
        publishState={{ status: 'published', message: '已发布 v1', publishedVersion: 1 }}
        surveyId="demo-shortcuts"
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '二维码' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText('体验测试问卷')).toBeInTheDocument();
    expect(within(dialog).getByRole('img', { name: '问卷分享二维码' })).toBeInTheDocument();
    expect(within(dialog).getByText(/\/f\/demo-shortcuts$/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '复制链接' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '下载二维码（SVG）' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Re-open and close via backdrop click
    fireEvent.click(screen.getByRole('button', { name: '二维码' }));
    fireEvent.click(screen.getByTestId('share-qr-modal-backdrop'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('updates survey description and submitLabel from GlobalSurveySettings', () => {
    const onSurveyChange = vi.fn();
    render(<EditorShell initialSurvey={createSurvey()} onSurveyChange={onSurveyChange} surveyId="demo-shortcuts" />);

    const descriptionField = screen.getByLabelText('问卷说明');
    const submitLabelField = screen.getByLabelText('提交按钮文案');

    expect(descriptionField).toHaveValue('初始说明');
    expect(submitLabelField).toHaveValue('提交问卷');

    fireEvent.change(descriptionField, { target: { value: '预计用时 2 分钟' } });
    expect(onSurveyChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ description: '预计用时 2 分钟' })
    );

    fireEvent.change(submitLabelField, { target: { value: '立即提交' } });
    expect(onSurveyChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({ submitLabel: '立即提交' })
      })
    );

    // Clearing submitLabel restores previous non-empty value on blur
    fireEvent.change(submitLabelField, { target: { value: '   ' } });
    fireEvent.blur(submitLabelField);
    expect(submitLabelField).toHaveValue('立即提交');

    // Clearing description removes it from document
    fireEvent.change(descriptionField, { target: { value: '' } });
    const latestDoc = onSurveyChange.mock.calls.at(-1)?.[0] as SurveyDocument;
    expect(latestDoc.description).toBeUndefined();
  });

  it('does not trigger shortcuts when editor is locked', () => {
    const onSave = vi.fn();
    render(
      <EditorShell
        initialSurvey={createSurvey()}
        onSave={onSave}
        publishState={{ status: 'published', message: '已发布 v1', publishedVersion: 1 }}
        surveyId="demo-shortcuts"
      />
    );

    fireEvent.keyDown(window, { key: 's', metaKey: true });
    expect(onSave).not.toHaveBeenCalled();
  });
});
