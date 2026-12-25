import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveServerComponent } from '../helpers/render-rsc';
import { useSqlTestDatabase } from '../helpers/sql-test-db';
import SurveyDataPage from '@/app/surveys/[surveyId]/data/page';
import { SurveyDataToolbar } from '@/components/surveys/SurveyDataActions';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import { publishSurveyDraft, saveSurveyDraft, submitSurveyResponse } from '@/features/persistence/repository';

describe('SurveyDataToolbar', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('exports on demand, shows a retryable failure and downloads the returned blob', async () => {
    const fetchCsv = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response('提交时间,姓名', { headers: { 'Content-Type': 'text/csv' } }));
    const createObjectURL = vi.fn().mockReturnValue('blob:responses');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { rerender } = render(<SurveyDataToolbar surveyId="demo" documentTitle="活动" responseCount={0} />);
    const button = screen.getByRole('button', { name: '导出 CSV' });
    expect(button).toBeDisabled();
    rerender(<SurveyDataToolbar surveyId="demo" documentTitle="活动" responseCount={2} />);
    expect(fetchCsv).not.toHaveBeenCalled();

    fireEvent.click(button);
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(await screen.findByRole('alert')).toHaveTextContent('导出失败');
    expect(button).toBeEnabled();
    expect(click).not.toHaveBeenCalled();

    fireEvent.click(button);
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(fetchCsv).toHaveBeenCalledWith('/api/surveys/demo/responses/export');
    expect(createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ type: 'text/csv' }));
    expect(click.mock.contexts[0]).toMatchObject({ download: '活动-答卷数据.csv' });
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:responses');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(button).toBeEnabled();
  });
});

describe('SurveyDataPage', () => {
  useSqlTestDatabase();

  it('renders visualized response data for every answerable question', async () => {
    const survey = {
      ...createEmptySurvey({ id: 'demo' }),
      title: '睡眠质量调查',
      blocks: [
        { id: 'title-1', type: 'title' as const, label: '睡眠质量调查', level: 1 as const },
        { id: 'input-1', type: 'input' as const, label: '每天睡多久', placeholder: '例如 7 小时' },
        {
          id: 'single-1',
          type: 'singleChoice' as const,
          label: '整体睡眠质量',
          options: [
            { id: 'good', text: '很好' },
            { id: 'normal', text: '一般' }
          ]
        },
        {
          id: 'multi-1',
          type: 'multiChoice' as const,
          label: '影响睡眠的因素',
          options: [
            { id: 'work', text: '工作压力' },
            { id: 'phone', text: '睡前刷手机' }
          ]
        }
      ]
    };

    await saveSurveyDraft({
      surveyId: 'demo',
      version: 1,
      document: survey
    });
    await publishSurveyDraft('demo');
    await submitSurveyResponse('demo', {
      'input-1': '7 小时',
      'single-1': '一般',
      'multi-1': ['工作压力', '睡前刷手机']
    });
    await submitSurveyResponse('demo', {
      'input-1': '6 小时',
      'single-1': '很好',
      'multi-1': ['工作压力']
    });

    render(
      await resolveServerComponent(
        SurveyDataPage({
          params: Promise.resolve({ surveyId: 'demo' })
        })
      )
    );

    expect(screen.getByRole('heading', { name: '睡眠质量调查' })).toBeInTheDocument();
    expect(screen.getByText('共 2 份答卷')).toBeInTheDocument();
    expect(screen.getByText('每天睡多久')).toBeInTheDocument();
    expect(screen.getByText('7 小时')).toBeInTheDocument();
    expect(screen.getByText('6 小时')).toBeInTheDocument();

    const qualityCard = screen.getByText('整体睡眠质量').closest('section');
    expect(qualityCard).not.toBeNull();
    expect(within(qualityCard as HTMLElement).getByText('很好')).toBeInTheDocument();
    expect(within(qualityCard as HTMLElement).getByText('一般')).toBeInTheDocument();
    expect(within(qualityCard as HTMLElement).getAllByText('50%')).toHaveLength(2);

    const factorsCard = screen.getByText('影响睡眠的因素').closest('section');
    expect(factorsCard).not.toBeNull();
    expect(within(factorsCard as HTMLElement).getByText('工作压力')).toBeInTheDocument();
    expect(within(factorsCard as HTMLElement).getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('最近提交数据')).toBeInTheDocument();
  });
});
