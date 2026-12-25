import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveServerComponent } from '../helpers/render-rsc';
import { useSqlTestDatabase } from '../helpers/sql-test-db';
import SurveysPage from '@/app/surveys/page';
import { SurveysCenterClient } from '@/components/surveys/SurveysCenterClient';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import { publishSurveyDraft, saveSurveyDraft, submitSurveyResponse } from '@/features/persistence/repository';

describe('SurveysPage', () => {
  useSqlTestDatabase();

  const originalFetch = global.fetch;
  const originalConfirm = window.confirm;

  afterEach(() => {
    global.fetch = originalFetch;
    window.confirm = originalConfirm;
    window.history.pushState({}, '', '/');
    vi.restoreAllMocks();
  });


  it('renders one clickable stats area as filters and paginates survey cards', async () => {
    for (let index = 1; index <= 12; index += 1) {
      await saveSurveyDraft({
        surveyId: `survey-${index}`,
        version: 1,
        document: {
          ...createEmptySurvey({ id: `survey-${index}` }),
          title: `问卷 ${index}`
        }
      });
      await new Promise((resolve) => setTimeout(resolve, 2));
    }

    render(await resolveServerComponent(SurveysPage({} as never)));

    expect(screen.getByRole('heading', { name: '问卷中心' })).toBeInTheDocument();
    expect(screen.getByText('集中管理草稿、已发布问卷和答卷数据。')).toBeInTheDocument();
    expect(screen.queryByText(/首页继续保留 AI-first 生成入口/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '首页' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: '返回首页' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: '新建问卷' })).toHaveAttribute('href', '/new');

    const stats = screen.getByLabelText('问卷筛选与统计');
    expect(within(stats).getByRole('link', { name: /全部问卷 12/ })).toHaveAttribute('href', '/surveys');
    expect(within(stats).getByRole('link', { name: /已发布 0/ })).toHaveAttribute('href', '/surveys?status=published');
    expect(within(stats).getByRole('link', { name: /草稿 12/ })).toHaveAttribute('href', '/surveys?status=draft');
    expect(within(stats).getByRole('link', { name: /有答卷 0/ })).toHaveAttribute('href', '/surveys?status=responded');
    expect(screen.queryByLabelText('问卷筛选')).not.toBeInTheDocument();

    expect(screen.queryByText('问卷 1')).not.toBeInTheDocument();
    expect(screen.queryByText('问卷 2')).not.toBeInTheDocument();
    expect(screen.getByText('问卷 3')).toBeInTheDocument();
    expect(screen.getByText('问卷 12')).toBeInTheDocument();
    expect(screen.getByText('第 1 / 2 页')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '下一页' })).toHaveAttribute('href', '/surveys?page=2');
    expect(screen.queryByText(/Survey ID/i)).not.toBeInTheDocument();
  });

  it('renders the second page while preserving pagination state', async () => {
    for (let index = 1; index <= 12; index += 1) {
      await saveSurveyDraft({
        surveyId: `survey-${index}`,
        version: 1,
        document: {
          ...createEmptySurvey({ id: `survey-${index}` }),
          title: `问卷 ${index}`
        }
      });
      await new Promise((resolve) => setTimeout(resolve, 2));
    }

    render(
      await resolveServerComponent(
        SurveysPage({
          searchParams: Promise.resolve({ page: '2' })
        } as never)
      )
    );

    expect(screen.getByText('问卷 1')).toBeInTheDocument();
    expect(screen.getByText('问卷 2')).toBeInTheDocument();
    expect(screen.queryByText('问卷 3')).not.toBeInTheDocument();
    expect(screen.getByText('第 2 / 2 页')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '上一页' })).toHaveAttribute('href', '/surveys');
  });

  it('filters to responded surveys and exposes the data page action', async () => {
    const draft = {
      ...createEmptySurvey({ id: 'draft-only' }),
      title: '草稿问卷'
    };
    const responded = {
      ...createEmptySurvey({ id: 'responded' }),
      title: '客户满意度回访'
    };

    await saveSurveyDraft({
      surveyId: 'draft-only',
      version: draft.meta.version,
      document: draft
    });
    await saveSurveyDraft({
      surveyId: 'responded',
      version: responded.meta.version,
      document: responded
    });
    await publishSurveyDraft('responded');
    await submitSurveyResponse('responded', {
      score: '满意'
    });

    render(
      await resolveServerComponent(
        SurveysPage({
          searchParams: Promise.resolve({ status: 'responded' })
        } as never)
      )
    );

    expect(screen.getByText('客户满意度回访')).toBeInTheDocument();
    expect(screen.queryByText('草稿问卷')).not.toBeInTheDocument();

    const card = screen.getByText('客户满意度回访').closest('article');
    expect(card).not.toBeNull();
    expect(within(card as HTMLElement).getByTestId('survey-card-actions')).toHaveClass('survey-card-actions--double');
    expect(within(card as HTMLElement).queryByRole('button', { name: '复制填写链接' })).not.toBeInTheDocument();
    expect(within(card as HTMLElement).getByRole('link', { name: '查看问卷数据' })).toHaveAttribute(
      'href',
      '/surveys/responded/data'
    );
  });

  it('switches filters and pagination locally with history sync and popstate support', async () => {
    window.history.pushState({}, '', '/surveys');
    const items = Array.from({ length: 12 }, (_, idx) => {
      const index = idx + 1;
      const isPublished = index <= 2;
      return {
        surveyId: `local-${index}`,
        title: `本地问卷 ${index}`,
        currentVersion: 1,
        updatedAt: '2026-04-13T10:00:00.000Z',
        publishedVersion: isPublished ? 1 : null,
        publishedAt: isPublished ? '2026-04-13T10:00:00.000Z' : null,
        closedAt: null,
        responseCount: index === 1 ? 3 : 0
      };
    });

    render(
      <SurveysCenterClient
        initialPage={1}
        initialStatus="all"
        initialSurveys={items}
        responseLimit={null}
      />
    );

    const stats = screen.getByLabelText('问卷筛选与统计');
    // Plain left click switches locally without reload and updates URL
    fireEvent.click(within(stats).getByRole('link', { name: /已发布 2/ }));
    expect(window.location.pathname + window.location.search).toBe('/surveys?status=published');
    expect(screen.getByText('本地问卷 1')).toBeInTheDocument();
    expect(screen.getByText('本地问卷 2')).toBeInTheDocument();
    expect(screen.queryByText('本地问卷 3')).not.toBeInTheDocument();

    // Switch back to all and paginate to page 2
    fireEvent.click(within(stats).getByRole('link', { name: /全部问卷 12/ }));
    expect(window.location.pathname + window.location.search).toBe('/surveys');
    fireEvent.click(screen.getByRole('link', { name: '下一页' }));
    expect(window.location.pathname + window.location.search).toBe('/surveys?page=2');
    expect(screen.getByText('本地问卷 11')).toBeInTheDocument();
    expect(screen.getByText('本地问卷 12')).toBeInTheDocument();
    expect(screen.queryByText('本地问卷 1')).not.toBeInTheDocument();

    // Browser popstate syncs state back
    act(() => {
      window.history.pushState({}, '', '/surveys?status=responded');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.getByText('本地问卷 1')).toBeInTheDocument();
    expect(screen.queryByText('本地问卷 2')).not.toBeInTheDocument();
  });

  it('shows inline pending status, optimistically toggles closed with rollback on error, and clamps page after delete', async () => {
    window.history.pushState({}, '', '/surveys?page=2');
    const refresh = vi.fn();
    const router = {
      back: vi.fn(),
      forward: vi.fn(),
      refresh,
      push: vi.fn(),
      replace: vi.fn(),
      prefetch: vi.fn()
    };

    const items = Array.from({ length: 11 }, (_, idx) => {
      const index = idx + 1;
      return {
        surveyId: `opt-${index}`,
        title: `操作问卷 ${index}`,
        currentVersion: 1,
        updatedAt: '2026-04-13T10:00:00.000Z',
        publishedVersion: 1,
        publishedAt: '2026-04-13T10:00:00.000Z',
        closedAt: null,
        responseCount: 0
      };
    });

    let resolvePatch!: (value: Response) => void;
    const patchPromise = new Promise<Response>((resolve) => {
      resolvePatch = resolve;
    });
    let resolveDelete!: (value: Response) => void;
    const deletePromise = new Promise<Response>((resolve) => {
      resolveDelete = resolve;
    });

    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        return patchPromise;
      }
      if (init?.method === 'DELETE') {
        return deletePromise;
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    global.fetch = fetchMock as typeof fetch;
    window.confirm = vi.fn().mockReturnValue(true);

    render(
      <AppRouterContext.Provider value={router}>
        <SurveysCenterClient
          initialPage={2}
          initialStatus="all"
          initialSurveys={items}
          responseLimit={null}
        />
      </AppRouterContext.Provider>
    );

    // Page 2 has only opt-11
    expect(screen.getByText('操作问卷 11')).toBeInTheDocument();
    expect(screen.getByText('第 2 / 2 页')).toBeInTheDocument();

    // Stop collecting: optimistically flips chip and shows inline pending text after menu closes
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '停止收集' }));

    expect(screen.getByText('已停止收集')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('停止收集中...');

    // Fail PATCH -> rolls back chip and shows inline error message
    await act(async () => {
      resolvePatch(new Response('error', { status: 500 }));
    });
    await waitFor(() => {
      expect(screen.queryByText('已停止收集')).not.toBeInTheDocument();
      expect(screen.getByText('已发布 v1')).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('停止收集失败');
    });

    // Delete last item on page 2: shows inline 删除中..., removes item on 200, and clamps back to page 1
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '删除问卷' }));
    expect(screen.getByRole('status')).toHaveTextContent('删除中...');

    await act(async () => {
      resolveDelete(new Response(JSON.stringify({ deleted: true }), { status: 200 }));
    });

    await waitFor(() => {
      expect(screen.queryByText('操作问卷 11')).not.toBeInTheDocument();
      expect(screen.getByText('操作问卷 1')).toBeInTheDocument();
      expect(screen.getByText('第 1 / 1 页')).toBeInTheDocument();
      expect(window.location.pathname + window.location.search).toBe('/surveys');
      expect(refresh).toHaveBeenCalledTimes(1);
    });
  });
});
