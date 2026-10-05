import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorWorkspace } from '@/components/editor/EditorWorkspace';
import { HomeSurveyActions } from '@/components/home/HomeSurveyActions';
import { SurveyStatusChips } from '@/components/surveys/SurveyStatusChips';
import type { SurveyListItem } from '@/features/persistence/repository';

function listItem(overrides: Partial<SurveyListItem>): SurveyListItem {
  return {
    surveyId: 'wj-sample01',
    title: '活动报名表',
    currentVersion: 1,
    updatedAt: '2026-10-06T00:00:00.000Z',
    publishedVersion: 1,
    publishedAt: '2026-10-06T00:00:00.000Z',
    responseCount: 0,
    ...overrides
  };
}

describe('sample survey UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['未发布', listItem({ isSample: true, publishedVersion: null, publishedAt: null })],
    ['收集中', listItem({ isSample: true, responseCount: 18 })],
    ['已收满 · 50 份', listItem({ isSample: true, responseCount: 50 })]
  ])('labels a sample as %s', (label, survey) => {
    render(<SurveyStatusChips responseLimit={50} survey={survey} />);

    expect(screen.getByText('示例')).toBeInTheDocument();
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('keeps the existing labels for a visitor’s own surveys', () => {
    render(<SurveyStatusChips responseLimit={null} survey={listItem({ responseCount: 50 })} />);

    expect(screen.queryByText('示例')).not.toBeInTheDocument();
    expect(screen.getByText('已锁定 · v1')).toBeInTheDocument();
  });

  it('offers to view an unpublished sample instead of editing it', () => {
    render(<HomeSurveyActions isSample published={false} responseCount={0} surveyId="wj-sample04" />);

    expect(screen.getByRole('link', { name: '查看问卷' })).toHaveAttribute('href', '/editor/wj-sample04');
    expect(screen.queryByText('继续编辑')).not.toBeInTheDocument();
  });

  it('opens a sample read-only in the editor with a copy action instead of save and publish', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          surveyId: 'wj-sample04',
          version: 1,
          readOnly: true,
          responseCount: 0,
          published: null,
          document: {
            id: 'wj-sample04',
            title: '线索收集表',
            blocks: [{ id: 'title-1', type: 'title', label: '线索收集表', level: 1 }],
            settings: { submitLabel: '提交' },
            meta: { version: 1, createdAt: '2026-10-06T00:00:00.000Z', updatedAt: '2026-10-06T00:00:00.000Z' }
          }
        }),
        { status: 200 }
      )
    );

    render(<EditorWorkspace surveyId="wj-sample04" />);

    expect(await screen.findByRole('button', { name: '复制为我的问卷' })).toBeEnabled();
    expect(screen.getByText('示例 · 只读')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '发布问卷' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '保存问卷' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '问卷标题' })).toBeDisabled();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method && init.method !== 'GET')).toEqual([]);
  });

  it('explains when a survey belongs to another visitor', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 403 }));

    render(<EditorWorkspace surveyId="wj-other" />);

    expect(await screen.findByText('无法编辑这份问卷')).toBeInTheDocument();
  });
});
