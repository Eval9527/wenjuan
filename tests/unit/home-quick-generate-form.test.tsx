import { act, fireEvent, render, screen } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeQuickGenerateForm } from '@/components/home/HomeQuickGenerateForm';
import { HomeTemplateLinks } from '@/components/home/HomeTemplateLinks';

function renderWithRouter(children: ReactNode) {
  const router = {
    back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn()
  };
  render(<AppRouterContext.Provider value={router}>{children}</AppRouterContext.Provider>);
  return router;
}

describe('HomeQuickGenerateForm', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    ['  需要 a&b  ', {}, `/editor/wj-12345678?aiPrompt=${encodeURIComponent('需要 a&b')}`],
    ['  ', { template: 'worker-sleep' }, '/editor/wj-12345678']
  ] as const)('creates a survey directly from the form with prompt "%s"', async (prompt, body, href) => {
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ surveyId: 'wj-12345678' }));
    const router = renderWithRouter(<HomeQuickGenerateForm />);
    fireEvent.change(screen.getByLabelText('问卷生成需求'), { target: { value: prompt } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '生成问卷' }));
    });

    expect(request).toHaveBeenCalledExactlyOnceWith('/api/surveys', expect.objectContaining({
      method: 'POST', body: JSON.stringify(body)
    }));
    expect(router.push).toHaveBeenCalledExactlyOnceWith(href);
  });

  it('opens the created template directly and ignores repeat clicks', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ surveyId: 'wj-12345678' }));
    const router = renderWithRouter(<HomeTemplateLinks templates={[{ key: 'event-signup', title: '活动' }]} />);
    const link = screen.getByRole('link', { name: '活动' });
    fireEvent.click(link);
    await act(async () => {
      fireEvent.click(link);
    });
    expect(request).toHaveBeenCalledExactlyOnceWith('/api/surveys', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ template: 'event-signup' })
    }));
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/editor/wj-12345678');
  });

  it('preserves the prompt and template when creation falls back to /new', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 429 }));
    const router = renderWithRouter(<HomeQuickGenerateForm />);
    fireEvent.change(screen.getByLabelText('问卷生成需求'), { target: { value: '  a & b  ' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '生成问卷' }));
    });
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/new?prompt=a+%26+b&template=worker-sleep');
  });

  it('falls back to the original template link on network failure', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const router = renderWithRouter(<HomeTemplateLinks templates={[{ key: 'event-signup', title: '活动' }]} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: '活动' }));
    });
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/new?template=event-signup');
  });

  it('cycles placeholders and keeps the empty-submit template id in sync', async () => {
    render(<HomeQuickGenerateForm />);

    const promptInput = screen.getByPlaceholderText('例如：打工人睡眠质量的问卷调查...');
    expect(promptInput).toHaveAttribute('name', 'prompt');
    expect(screen.getByDisplayValue('worker-sleep')).toHaveAttribute('name', 'template');

    act(() => {
      vi.advanceTimersByTime(3200);
    });

    expect(screen.getByPlaceholderText('例如：线下沙龙活动报名表...')).toBeInTheDocument();
    expect(screen.getByDisplayValue('event-signup')).toHaveAttribute('name', 'template');

    act(() => {
      vi.advanceTimersByTime(3200);
    });

    expect(screen.getByPlaceholderText('例如：课程体验满意度回访问卷...')).toBeInTheDocument();
    expect(screen.getByDisplayValue('satisfaction')).toHaveAttribute('name', 'template');

    act(() => {
      vi.advanceTimersByTime(3200);
    });

    expect(screen.getByPlaceholderText('例如：企业服务线索收集表...')).toBeInTheDocument();
    expect(screen.getByDisplayValue('lead-collection')).toHaveAttribute('name', 'template');
  });

  it('submits a typed prompt instead of relying on the rotating template', () => {
    render(<HomeQuickGenerateForm />);

    fireEvent.change(screen.getByLabelText('问卷生成需求'), {
      target: { value: '生成一份员工体验问卷' }
    });

    expect(screen.getByLabelText('问卷生成需求')).toHaveValue('生成一份员工体验问卷');
    expect(screen.getByDisplayValue('worker-sleep')).toHaveAttribute('name', 'template');
  });


  it('shows loading feedback after submitting a prompt', () => {
    render(<HomeQuickGenerateForm />);

    const input = screen.getByLabelText('问卷生成需求');
    fireEvent.change(input, { target: { value: '生成一份员工体验问卷' } });
    fireEvent.submit(screen.getByRole('button', { name: '生成问卷' }).closest('form') as HTMLFormElement);

    expect(screen.getByRole('button', { name: '正在创建...' })).toBeDisabled();
    expect(input).toBeDisabled();
  });

  it('shows loading feedback on template links after click', () => {
    render(<HomeTemplateLinks templates={[{ key: 'worker-sleep', title: '睡眠质量模板' }]} />);

    fireEvent.click(screen.getByRole('link', { name: '睡眠质量模板' }));

    expect(screen.getByRole('link', { name: '正在创建...' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('link', { name: '正在创建...' })).toHaveAttribute('href', '/new?template=worker-sleep');
  });

  it('fills the textarea when clicking quick prompt suggestions and submits on Cmd+Enter', () => {
    render(<HomeQuickGenerateForm />);

    const textarea = screen.getByLabelText('问卷生成需求');
    fireEvent.click(screen.getByRole('button', { name: '员工满意度调研' }));

    expect(textarea).toHaveValue('员工满意度调研');
    expect(textarea).toHaveFocus();

    const form = textarea.closest('form') as HTMLFormElement;
    const submitSpy = vi.fn((event: Event) => event.preventDefault());
    form.addEventListener('submit', submitSpy);

    fireEvent.keyDown(textarea, { key: 'Enter', metaKey: true });

    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '正在创建...' })).toBeDisabled();
  });
});
