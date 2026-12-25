import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PublishedSurveyPage } from '@/components/published/PublishedSurveyPage';

describe('PublishedSurveyPage', () => {
  afterEach(() => {
    document.cookie = 'wenjuan_submitted_demo=; Max-Age=0; Path=/f/demo';
    window.history.pushState({}, '', '/');
    vi.restoreAllMocks();
  });

  it('renders survey content and submits with Chinese actions', async () => {
    window.history.pushState({}, '', '/f/demo');

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          responseId: 'resp-1',
          responseCount: 1,
          submittedAt: '2026-04-13T00:00:00.000Z'
        }),
        { status: 200 }
      )
    );

    render(
      <PublishedSurveyPage
        document={{
          id: 'demo',
          title: '活动报名表',
          blocks: [
            {
              id: 'title-1',
              type: 'title',
              label: '活动报名表',
              level: 1
            },
            {
              id: 'input-1',
              type: 'input',
              label: '手机号',
              placeholder: '请输入手机号'
            }
          ],
          settings: { submitLabel: '提交问卷' },
          meta: {
            version: 2,
            createdAt: '2026-04-13T00:00:00.000Z',
            updatedAt: '2026-04-13T00:00:00.000Z'
          }
        }}
        surveyId="demo"
      />
    );

    expect(screen.queryByText(/问卷 ID/)).not.toBeInTheDocument();
    expect(screen.queryByText(/当前版本/)).not.toBeInTheDocument();
    expect(screen.queryByText(/支持 PC 与移动端访问/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '返回工作台' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '返回编辑器' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '提交问卷' })).toHaveClass('ui-btn', 'ui-btn-primary');
    expect(screen.getByTestId('published-survey-form')).toHaveClass('published-survey-form');
    expect(screen.getByTestId('published-survey-form')).toHaveStyle({ gap: '16px' });

    fireEvent.change(screen.getByLabelText('手机号'), {
      target: { value: '13800138000' }
    });
    fireEvent.click(screen.getByRole('button', { name: '提交问卷' }));

    const successSection = (await screen.findByText('提交成功，感谢填写')).closest('section');

    expect(successSection).not.toBeNull();
    expect(screen.getByText('您的答卷已成功记录。')).toBeInTheDocument();
    expect(within(successSection as HTMLElement).queryByRole('link', { name: '返回工作台' })).not.toBeInTheDocument();
    expect(within(successSection as HTMLElement).queryByRole('link', { name: '返回编辑器' })).not.toBeInTheDocument();
    expect(within(successSection as HTMLElement).queryByRole('button', { name: '再填写一份' })).not.toBeInTheDocument();
    expect(document.cookie).toContain('wenjuan_submitted_demo=1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/surveys/demo/responses',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          answers: {
            'input-1': '13800138000'
          }
        })
      })
    );
  });

  it('debounces plain text inputs while updating discrete condition sources immediately and preserving latest value on submit', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(JSON.stringify({ responseId: 'resp-2', responseCount: 1, submittedAt: '2026-04-13T00:00:00.000Z' }), {
          status: 200
        })
      );

      render(
        <PublishedSurveyPage
          document={{
            id: 'demo-debounce',
            title: '反馈表',
            blocks: [
              {
                id: 'source-1',
                type: 'singleChoice',
                label: '是否愿意补充',
                options: [
                  { id: 'yes', text: '是' },
                  { id: 'no', text: '否' }
                ]
              },
              {
                id: 'follow-1',
                type: 'input',
                label: '补充说明',
                placeholder: '请输入说明',
                visibleWhen: {
                  blockId: 'source-1',
                  operator: 'equals',
                  value: '是'
                }
              },
              {
                id: 'text-1',
                type: 'textarea',
                label: '总体评价',
                placeholder: '请输入评价'
              }
            ],
            settings: { submitLabel: '提交问卷' },
            meta: {
              version: 1,
              createdAt: '2026-04-13T00:00:00.000Z',
              updatedAt: '2026-04-13T00:00:00.000Z'
            }
          }}
          surveyId="demo-debounce"
        />
      );

      // Initially 2 visible questions (source-1, text-1)
      expect(screen.getByLabelText('作答进度')).toHaveTextContent('已完成 0 / 2 题');

      // Typing in plain textarea is debounced by 120ms
      fireEvent.change(screen.getByLabelText('总体评价'), { target: { value: '很' } });
      expect(screen.getByLabelText('作答进度')).toHaveTextContent('已完成 0 / 2 题');

      act(() => {
        vi.advanceTimersByTime(119);
      });
      expect(screen.getByLabelText('作答进度')).toHaveTextContent('已完成 0 / 2 题');

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(screen.getByLabelText('作答进度')).toHaveTextContent('已完成 1 / 2 题');

      // Discrete radio condition source updates branching and progress immediately
      fireEvent.click(screen.getByLabelText('是'));
      expect(screen.getByLabelText('补充说明')).toBeInTheDocument();
      expect(screen.getByLabelText('作答进度')).toHaveTextContent('已完成 2 / 3 题');

      // Submit immediately after typing without waiting for debounce timer
      fireEvent.change(screen.getByLabelText('总体评价'), { target: { value: '非常满意' } });
      await act(async () => {
        fireEvent.submit(screen.getByTestId('published-survey-form'));
      });

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/surveys/demo-debounce/responses',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            answers: {
              'source-1': '是',
              'follow-1': '',
              'text-1': '非常满意'
            }
          })
        })
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
