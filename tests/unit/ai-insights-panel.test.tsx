import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorShell } from '@/components/editor/EditorShell';
import { SurveyAiInsightsPanel } from '@/components/surveys/SurveyAiInsightsPanel';
import type { SurveyDocument } from '@/features/survey-schema/schema';

afterEach(() => {
  vi.restoreAllMocks();
});

function createSurveyWithChoiceBlock(): SurveyDocument {
  return {
    id: 'demo',
    title: '活动报名问卷',
    blocks: [
      {
        id: 'single-1',
        type: 'singleChoice',
        label: '你更期待哪个环节？',
        options: [
          { id: 'opt-1', text: '主题分享' },
          { id: 'opt-2', text: '圆桌交流' }
        ]
      }
    ],
    settings: { submitLabel: '提交' },
    meta: {
      version: 1,
      createdAt: '2026-04-13T00:00:00.000Z',
      updatedAt: '2026-04-13T00:00:00.000Z'
    }
  };
}

function createChangeSetPayload(summary: string, survey = createSurveyWithChoiceBlock()) {
  return {
    id: `change-${summary}`,
    basedOnVersion: survey.meta.version,
    userIntent: summary,
    summary,
    operations: [
      {
        type: 'updateBlock' as const,
        blockId: 'single-1',
        changes: {
          label: '你最期待哪个活动环节？'
        }
      }
    ],
    nextDocument: {
      ...survey,
      blocks: [
        {
          id: 'single-1',
          type: 'singleChoice' as const,
          label: '你最期待哪个活动环节？',
          options: [
            { id: 'opt-1', text: '主题分享' },
            { id: 'opt-2', text: '圆桌交流' }
          ]
        }
      ],
      meta: {
        ...survey.meta,
        version: survey.meta.version + 1
      }
    }
  };
}

describe('SurveyAiInsightsPanel', () => {
  it('disables generation when there are no responses', () => {
    render(<SurveyAiInsightsPanel responseCount={0} surveyId="demo" />);

    expect(screen.getByRole('button', { name: '生成 AI 洞察' })).toBeDisabled();
    expect(screen.getByText('暂时还没有收到答卷，收集答卷后即可生成 AI 洞察。')).toBeInTheDocument();
  });

  it('requests /api/ai/analyze and renders structured insights', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        headline: '整体满意度高达 4.6 分',
        summary: '本次共回收 12 份答卷，AI 建卷功能获得最高关注。',
        keyFindings: ['75% 受访者最常使用 AI 建卷', '评分均值 4.6 / 5'],
        openTextThemes: [
          { theme: '模板丰富度', summary: '希望增加行业专属模板', count: 4 }
        ],
        recommendations: ['优先补充常用行业问卷模板'],
        source: 'ai',
        modelAlias: 'Mimo 主模型',
        notice: '以下为示例说明',
        analyzedResponseCount: 12
      })
    } as Response);

    render(<SurveyAiInsightsPanel responseCount={12} surveyId="survey-123" />);

    fireEvent.click(screen.getByRole('button', { name: '生成 AI 洞察' }));

    expect(await screen.findByText('整体满意度高达 4.6 分')).toBeInTheDocument();
    expect(screen.getByText('AI 深度分析')).toBeInTheDocument();
    expect(screen.queryByText(/Mimo 主模型/)).not.toBeInTheDocument();
    expect(screen.getByText('以下为示例说明')).toBeInTheDocument();
    expect(screen.getByText('75% 受访者最常使用 AI 建卷')).toBeInTheDocument();
    expect(screen.getByText('模板丰富度')).toBeInTheDocument();
    expect(screen.getByText('4 条')).toBeInTheDocument();
    expect(screen.getByText('优先补充常用行业问卷模板')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新生成' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/ai/analyze',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ surveyId: 'survey-123' })
      })
    );
  });

  it('shows multi-stage progress while generating and hides modelAlias for builtin summaries', async () => {
    let resolveFetch!: (value: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    render(<SurveyAiInsightsPanel responseCount={6} surveyId="survey-builtin" />);

    fireEvent.click(screen.getByRole('button', { name: '生成 AI 洞察' }));

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText('汇总题项分布与评分均值')).toBeInTheDocument();
    expect(screen.getByText('聚类开放文本与高频观点')).toBeInTheDocument();
    expect(screen.getByText('提炼核心结论与行动建议')).toBeInTheDocument();

    resolveFetch({
      ok: true,
      json: async () => ({
        headline: '已生成基础统计摘要',
        summary: '当前使用内置规则整理关键指标。',
        keyFindings: ['共收到 6 份答卷'],
        openTextThemes: [],
        recommendations: [],
        source: 'builtin',
        modelAlias: 'GLM-4-Flash-250414',
        analyzedResponseCount: 6
      })
    } as Response);

    expect(await screen.findByText('已生成基础统计摘要')).toBeInTheDocument();
    expect(screen.getByText('统计摘要')).toBeInTheDocument();
    expect(screen.queryByText(/GLM-4-Flash-250414/)).not.toBeInTheDocument();
  });
});

describe('Editor single-question quick AI actions and multi-turn history', () => {
  it('triggers AI polish and option completion from InspectorPanel and switches to AI tab', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      if (input === '/api/ai/models') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            mode: 'configured',
            defaultSelection: 'auto',
            showSelector: false,
            models: []
          })
        } as Response);
      }

      return Promise.resolve({
        ok: true,
        json: async () => createChangeSetPayload('润色单选题目文案')
      } as Response);
    });

    render(<EditorShell initialSurvey={createSurveyWithChoiceBlock()} surveyId="demo" />);

    fireEvent.click(screen.getByRole('group', { name: '你更期待哪个环节？' }));

    expect(screen.getByTestId('inspector-quick-ai')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'AI 润色文案' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'AI 补全选项' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'AI 润色文案' }));

    await waitFor(() => {
      const postCalls = fetchMock.mock.calls.filter((call) => call[0] === '/api/ai/changes');
      expect(postCalls).toHaveLength(1);
      const body = JSON.parse(String(postCalls[0]?.[1]?.body));
      expect(body.prompt).toContain('你更期待哪个环节？');
      expect(body.prompt).not.toContain('single-1');
      expect(body.focusBlockId).toBe('single-1');
    });

    expect(screen.getByRole('tab', { name: 'AI 助手' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('本轮对话上下文（1 轮）')).toBeInTheDocument();
  });

  it('sends accumulated conversation history on subsequent turns and clears it on reset', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      if (input === '/api/ai/models') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            mode: 'configured',
            defaultSelection: 'auto',
            showSelector: false,
            models: []
          })
        } as Response);
      }

      const calls = fetchMock.mock.calls.filter((call) => call[0] === '/api/ai/changes').length;
      return Promise.resolve({
        ok: true,
        json: async () => createChangeSetPayload(calls === 1 ? '已润色题干' : '已补全选项')
      } as Response);
    });

    render(<EditorShell initialSurvey={createSurveyWithChoiceBlock()} surveyId="demo" />);

    fireEvent.change(screen.getByLabelText('AI prompt'), {
      target: { value: '把第一题改得更友好' }
    });
    fireEvent.click(screen.getByRole('button', { name: '生成修改建议' }));

    expect(await screen.findByText('本轮对话上下文（1 轮）')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '放弃修改' }));

    fireEvent.change(screen.getByLabelText('AI prompt'), {
      target: { value: '再给它补两个选项' }
    });
    fireEvent.click(screen.getByRole('button', { name: '生成修改建议' }));

    await waitFor(() => {
      const postCalls = fetchMock.mock.calls.filter((call) => call[0] === '/api/ai/changes');
      expect(postCalls).toHaveLength(2);
      const secondBody = JSON.parse(String(postCalls[1]?.[1]?.body));
      expect(secondBody.history).toEqual([
        { role: 'user', content: '把第一题改得更友好' },
        { role: 'assistant', content: '已润色题干' }
      ]);
    });

    expect(await screen.findByText('本轮对话上下文（2 轮）')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '放弃修改' }));
    fireEvent.click(screen.getByRole('button', { name: '清空上下文' }));
    expect(screen.queryByTestId('ai-conversation-context')).not.toBeInTheDocument();
  });
});
