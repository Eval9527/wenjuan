import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorShell } from '@/components/editor/EditorShell';
import { PublishedSurveyPage } from '@/components/published/PublishedSurveyPage';
import type { SurveyDocument } from '@/features/survey-schema/schema';

function createBranchingSurvey(): SurveyDocument {
  return {
    id: 'branch-demo',
    title: '产品体验调研',
    blocks: [
      { id: 't1', type: 'title', label: '产品体验调研', level: 1, align: 'center' },
      {
        id: 'q-choice',
        type: 'singleChoice',
        label: '是否已使用付费版',
        required: true,
        options: [
          { id: 'o-yes', text: '是' },
          { id: 'o-no', text: '否' }
        ]
      },
      {
        id: 'q-followup',
        type: 'textarea',
        label: '付费版最满意的功能',
        required: true,
        visibleWhen: { blockId: 'q-choice', operator: 'equals', value: '是' }
      },
      {
        id: 'q-nps',
        type: 'nps',
        label: '推荐意愿',
        minLabel: '不愿意',
        maxLabel: '非常愿意'
      }
    ],
    settings: { submitLabel: '提交问卷' },
    meta: {
      version: 1,
      createdAt: '2026-12-23T00:00:00.000Z',
      updatedAt: '2026-12-23T00:00:00.000Z'
    }
  };
}

describe('Wenjuan 3.0 pro UX: @mention tags, branching logic UI & NPS/Date/Number blocks', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lets users pick referenced blocks via #/mention picker and sends referencedBlocks without raw UUIDs in prompt', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'change-1',
          basedOnVersion: 1,
          userIntent: '修改',
          summary: '已更新推荐意愿',
          operations: [{ type: 'updateBlock', blockId: 'q-nps', changes: { required: true } }],
          nextDocument: {
            ...createBranchingSurvey(),
            meta: { version: 2, createdAt: '2026-12-23T00:00:00.000Z', updatedAt: '2026-12-23T00:01:00.000Z' }
          }
        }),
        { status: 200 }
      )
    );

    render(<EditorShell initialSurvey={createBranchingSurvey()} surveyId="branch-demo" />);

    // Open mention picker via button
    fireEvent.click(screen.getByRole('button', { name: '引用题目' }));
    expect(screen.getByTestId('ai-mention-picker')).toBeInTheDocument();

    // Select NPS block
    fireEvent.mouseDown(screen.getByRole('option', { name: /推荐意愿/ }));

    expect(screen.getByTestId('ai-referenced-tags')).toHaveTextContent('#04 推荐意愿');
    const promptInput = screen.getByLabelText('AI prompt') as HTMLTextAreaElement;
    expect(promptInput.value).toContain('#推荐意愿');
    expect(promptInput.value).not.toContain('q-nps');

    fireEvent.change(promptInput, { target: { value: '把 #推荐意愿 设为必填' } });
    fireEvent.click(screen.getByRole('button', { name: '生成修改建议' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find((c) => c[0] === '/api/ai/changes');
      expect(call).toBeDefined();
      const body = JSON.parse(String(call?.[1]?.body));
      expect(body.referencedBlocks).toEqual([{ id: 'q-nps', label: '推荐意愿' }]);
      expect(body.focusBlockId).toBe('q-nps');
    });
  });

  it('configures conditional branching logic in InspectorPanel and shows logic badge on canvas', () => {
    render(<EditorShell initialSurvey={createBranchingSurvey()} surveyId="branch-demo" />);

    expect(screen.getByTestId('canvas-logic-badge')).toHaveTextContent('分叉显示 · 当「是否已使用付费版」= 是');

    // Select NPS block and attach a condition
    fireEvent.click(screen.getByRole('group', { name: '推荐意愿' }));
    expect(screen.getByTestId('inspector-logic-section')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('前置触发题目'), { target: { value: 'q-choice' } });
    expect(screen.getAllByTestId('canvas-logic-badge')).toHaveLength(2);
  });

  it('dynamically shows and hides conditional questions on the published fill page', () => {
    render(<PublishedSurveyPage document={createBranchingSurvey()} surveyId="branch-demo" />);

    // Initially followup question is hidden because q-choice is not answered as "是"
    expect(screen.queryByLabelText('付费版最满意的功能')).not.toBeInTheDocument();

    // Pick "是" -> followup question appears
    fireEvent.click(screen.getByLabelText('是'));
    expect(screen.getByLabelText('付费版最满意的功能')).toBeInTheDocument();

    // Switch to "否" -> followup question disappears again
    fireEvent.click(screen.getByLabelText('否'));
    expect(screen.queryByLabelText('付费版最满意的功能')).not.toBeInTheDocument();
  });
});
