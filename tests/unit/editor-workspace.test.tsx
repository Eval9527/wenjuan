import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import EditorPage, { generateMetadata } from '@/app/editor/[surveyId]/page';
import { EditorWorkspace } from '@/components/editor/EditorWorkspace';
import * as access from '@/features/demo-mode/access';
import { publishSurveyDraft, saveSurveyDraft } from '@/features/persistence/repository';
import { setSqlPoolForTests } from '@/features/persistence/sql-client';
import { createEmptySurvey } from '@/features/survey-schema/factories';
import { useSqlTestDatabase } from '../helpers/sql-test-db';

describe('server-rendered editor page', () => {
  useSqlTestDatabase();
  const params = Promise.resolve({ surveyId: 'demo' });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the published version in the first HTML and keeps a newer draft locked', async () => {
    const document = {
      ...createEmptySurvey({ id: 'demo' }),
      title: '公开版本',
      blocks: [{ id: 'title', type: 'title' as const, label: '公开版本', level: 1 as const }]
    };
    await saveSurveyDraft({ surveyId: 'demo', version: 1, document });
    await publishSurveyDraft('demo');
    await saveSurveyDraft({
      surveyId: 'demo',
      version: 2,
      document: { ...document, title: '新版草稿', blocks: [], meta: { ...document.meta, version: 2 } }
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
    const page = await EditorPage({ params });
    const markup = renderToString(page);
    expect(markup).toContain('公开版本');
    expect(markup).not.toContain('新版草稿');
    expect(markup).not.toContain('正在载入问卷编辑器');
    expect(fetchMock).not.toHaveBeenCalled();
    render(page);
    expect(screen.getByRole('heading', { name: '公开版本' })).toBeInTheDocument();
    expect(screen.getByLabelText('问卷标题')).toBeDisabled();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/surveys/demo')).toBe(false);
  });

  it('keeps private titles out of metadata and the page for other visitors', async () => {
    vi.spyOn(access, 'getPageSurveyScope').mockResolvedValue({ isolated: true, visitorId: 'bob' });
    await saveSurveyDraft({
      surveyId: 'demo', version: 1, ownerVisitorId: 'alice',
      document: { ...createEmptySurvey({ id: 'demo' }), title: '私人标题' }
    });
    expect((await generateMetadata({ params })).title).toBe('编辑问卷');
    const page = await EditorPage({ params });
    expect(page.props.initialData).toEqual({ status: 'forbidden' });
    render(page);
    expect(screen.getByText('无法编辑这份问卷')).toBeInTheDocument();
  });

  it('allows first save on missing ids and keeps query parameters for the editor', async () => {
    const page = await EditorPage({ params, searchParams: Promise.resolve({ aiPrompt: ' 生成活动问卷 ', template: ' demo ' }) });
    expect(page.props).toMatchObject({
      initialData: { status: 'missing', document: { id: 'demo', blocks: [] } },
      initialAiPrompt: '生成活动问卷',
      initialTemplateKey: 'demo'
    });
  });

  it('hydrates built-in templates lazily in memory for missing ids without writing to DB', async () => {
    const page = await EditorPage({
      params: Promise.resolve({ surveyId: 'wj-lazy01' }),
      searchParams: Promise.resolve({ template: 'event-signup' })
    });

    expect(page.props.initialData).toMatchObject({
      status: 'missing',
      document: {
        id: 'wj-lazy01',
        title: '活动报名表'
      }
    });
    expect(page.props.initialData.document.blocks).toHaveLength(3);
  });

  it('shows a retry notice when the database is unavailable', async () => {
    setSqlPoolForTests({ query: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')) });
    render(await EditorPage({ params }));
    expect(screen.getByRole('heading', { name: '演示数据库暂时不可用' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '刷新重试' })).toHaveAttribute('href', '/editor/demo');
  });
});

describe('EditorWorkspace', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function mockNavigation(referrer: string) {
    const replace = vi.fn();
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer);
    vi.stubGlobal('location', { origin: window.location.origin, replace });
    return replace;
  }

  it.each([
    [new URL('/surveys?page=2', window.location.origin).href, '/surveys'],
    ['https://other.example/surveys', '/'],
    [new URL('/editor/other', window.location.origin).href, '/'],
    ['', '/']
  ])('returns once from %s without pushing history entries', (referrer, target) => {
    const replace = mockNavigation(referrer);
    const push = vi.spyOn(window.history, 'pushState');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
    render(<EditorWorkspace surveyId="demo" initialData={{ status: 'missing' }} />);

    const back = screen.getByRole('button', { name: '返回上一页' });
    fireEvent.click(back);
    fireEvent.click(back);

    expect(confirm).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledExactlyOnceWith(target);
  });

  it('keeps the unload warning after cancel and skips a second prompt after confirmed back', () => {
    const replace = mockNavigation('');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
    render(<EditorWorkspace surveyId="demo" initialData={{ status: 'missing' }} />);
    const unload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(unload()).toBe(true);
    fireEvent.change(screen.getByLabelText('问卷标题'), { target: { value: '尚未保存' } });
    const back = screen.getByRole('button', { name: '返回上一页' });
    fireEvent.click(back);
    expect(replace).not.toHaveBeenCalled();
    expect(unload()).toBe(false);

    fireEvent.click(back);
    fireEvent.click(back);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(replace).toHaveBeenCalledExactlyOnceWith('/');
    expect(unload()).toBe(true);
  });

  it('opens initial data synchronously and saves the supplied draft without a detail GET', async () => {
    const document = { ...createEmptySurvey({ id: 'demo' }), title: '服务端草稿' };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) =>
      init?.method === 'PUT' ? Response.json({ version: 1 }) : new Response(null, { status: 404 })
    );
    render(
      <EditorWorkspace
        surveyId="demo"
        initialData={{ status: 'ready', document, version: 1, published: null, responseCount: 0, readOnly: false }}
      />
    );
    expect(screen.getByLabelText('问卷标题')).toHaveValue('服务端草稿');
    expect(screen.queryByRole('status', { name: '正在载入问卷编辑器' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '保存问卷' }));
    await screen.findByText('草稿已保存 v1');
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/surveys/demo')).toEqual([
      ['/api/surveys/demo', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ document }) })]
    ]);
  });

  it('opens a server-provided sample in read-only mode without a detail GET', () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
    render(
      <EditorWorkspace
        surveyId="demo"
        initialData={{
          status: 'ready', version: 1, document: createEmptySurvey({ id: 'demo' }),
          responseCount: 0, published: null, readOnly: true
        }}
      />
    );
    expect(screen.getByRole('button', { name: '复制为我的问卷' })).toBeEnabled();
    expect(screen.getByLabelText('问卷标题')).toBeDisabled();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/surveys/demo')).toBe(false);
  });

  it('loads the persisted survey before rendering the editor shell', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url === '/api/surveys/demo' && !init) {
        return new Response(
          JSON.stringify({
            surveyId: 'demo',
            version: 2,
            responseCount: 2,
            savedAt: '2026-04-13T00:00:00.000Z',
            document: {
              id: 'demo',
              title: '已保存问卷',
              blocks: [
                {
                  id: 'title-1',
                  type: 'title',
                  label: '已保存标题',
                  level: 1
                }
              ],
              settings: { submitLabel: '提交' },
              meta: {
                version: 2,
                createdAt: '2026-04-13T00:00:00.000Z',
                updatedAt: '2026-04-13T00:00:00.000Z'
              }
            }
          }),
          { status: 200 }
        );
      }

      return new Response('Not Found', { status: 404 });
    });

    render(<EditorWorkspace surveyId="demo" />);

    expect(screen.getByRole('status', { name: '正在载入问卷编辑器' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('正在加载问卷...')).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: '已保存标题' })).toBeInTheDocument();
    expect(screen.getByText(/草稿已加载/)).toBeInTheDocument();
    expect(screen.queryByText('已收集 2 份答卷')).not.toBeInTheDocument();
  });

  it('autosaves document changes after local edits', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url === '/api/surveys/demo' && !init) {
        return new Response(
          JSON.stringify({
            surveyId: 'demo',
            version: 1,
            savedAt: '2026-04-13T00:00:00.000Z',
            document: {
              id: 'demo',
              title: '未命名问卷',
              blocks: [],
              settings: { submitLabel: '提交' },
              meta: {
                version: 1,
                createdAt: '2026-04-13T00:00:00.000Z',
                updatedAt: '2026-04-13T00:00:00.000Z'
              }
            }
          }),
          { status: 200 }
        );
      }

      if (url === '/api/surveys/demo' && init?.method === 'PUT') {
        return new Response(
          JSON.stringify({
            surveyId: 'demo',
            version: 2,
            savedAt: '2026-04-13T00:05:00.000Z'
          }),
          { status: 200 }
        );
      }

      return new Response('Not Found', { status: 404 });
    });

    render(<EditorWorkspace surveyId="demo" />);

    await screen.findByText('添加题目');

    fireEvent.click(screen.getByRole('button', { name: '标题' }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2600));
    });

    await waitFor(
      () => {
        expect(
          fetchMock.mock.calls.some(
            ([input, init]) =>
              input === '/api/surveys/demo' &&
              init &&
              typeof init === 'object' &&
              'method' in init &&
              init.method === 'PUT'
          )
        ).toBe(true);
      },
      { timeout: 4000 }
    );

    expect(screen.getByText(/已保存 v2/)).toBeInTheDocument();
  });

  it('saves immediately when the manual save button is clicked', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url === '/api/surveys/demo' && !init) {
        return new Response(
          JSON.stringify({
            surveyId: 'demo',
            version: 1,
            savedAt: '2026-04-13T00:00:00.000Z',
            document: {
              id: 'demo',
              title: '未命名问卷',
              blocks: [],
              settings: { submitLabel: '提交' },
              meta: {
                version: 1,
                createdAt: '2026-04-13T00:00:00.000Z',
                updatedAt: '2026-04-13T00:00:00.000Z'
              }
            }
          }),
          { status: 200 }
        );
      }

      if (url === '/api/surveys/demo' && init?.method === 'PUT') {
        return new Response(
          JSON.stringify({
            surveyId: 'demo',
            version: 2,
            savedAt: '2026-04-13T00:05:00.000Z'
          }),
          { status: 200 }
        );
      }

      return new Response('Not Found', { status: 404 });
    });

    render(<EditorWorkspace surveyId="demo" />);

    await screen.findByText('添加题目');
    fireEvent.click(screen.getByRole('button', { name: '标题' }));
    fireEvent.click(screen.getByRole('button', { name: '保存问卷' }));

    await waitFor(
      () => {
        expect(
          fetchMock.mock.calls.some(
            ([input, init]) =>
              input === '/api/surveys/demo' &&
              init &&
              typeof init === 'object' &&
              'method' in init &&
              init.method === 'PUT'
          )
        ).toBe(true);
      },
      { timeout: 4000 }
    );

    expect(screen.getByText('草稿已保存 v2')).toHaveClass('editor-toast');
  });

  it('waits for a shared in-flight save before publishing, flushing any newer edits', async () => {
    let finishSave!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { finishSave = resolve; });
    const request = vi.spyOn(globalThis, 'fetch')
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce(Response.json({ version: 3 }))
      .mockResolvedValueOnce(Response.json({ version: 3 }));
    render(<EditorWorkspace surveyId="demo" initialData={{ status: 'missing' }} />);
    const title = screen.getByLabelText('问卷标题');
    fireEvent.change(title, { target: { value: '初稿' } });
    fireEvent.click(screen.getByRole('button', { name: '保存问卷' }));
    fireEvent.change(title, { target: { value: '定稿' } });
    fireEvent.click(screen.getByRole('button', { name: '发布问卷' }));
    expect(request).toHaveBeenCalledTimes(1);

    await act(async () => finishSave(Response.json({ version: 2 })));
    expect(request.mock.calls.map(([, init]) => init?.method)).toEqual(['PUT', 'PUT', 'POST']);
    expect(JSON.parse(String(request.mock.calls[1][1]?.body)).document.title).toBe('定稿');
    expect(screen.getByText('发布成功')).toBeInTheDocument();
  });

  it('shares a first save with publish and allows a retry after a failed save', async () => {
    let finishSave!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { finishSave = resolve; });
    const request = vi.spyOn(globalThis, 'fetch')
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce(Response.json({ version: 1 }))
      .mockResolvedValueOnce(Response.json({ version: 1 }));
    render(<EditorWorkspace surveyId="demo" initialData={{ status: 'missing' }} />);
    fireEvent.click(screen.getByRole('button', { name: '保存问卷' }));
    const publish = screen.getByRole('button', { name: '发布问卷' });
    fireEvent.click(publish);
    await act(async () => finishSave(new Response(null, { status: 503 })));
    expect(request).toHaveBeenCalledTimes(1);
    expect(publish).toBeEnabled();

    await act(async () => { fireEvent.click(publish); });
    expect(request.mock.calls.map(([, init]) => init?.method)).toEqual(['PUT', 'PUT', 'POST']);
    expect(screen.getByText('发布成功')).toBeInTheDocument();
  });

  it('publishes an already saved draft without a redundant PUT', async () => {
    const replace = mockNavigation(new URL('/surveys', window.location.origin).href);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url === '/api/surveys/demo' && !init) {
        return new Response(
          JSON.stringify({
            surveyId: 'demo',
            version: 2,
            savedAt: '2026-04-13T00:00:00.000Z',
            document: {
              id: 'demo',
              title: '活动报名表',
              blocks: [
                {
                  id: 'title-1',
                  type: 'title',
                  label: '活动报名表',
                  level: 1
                }
              ],
              settings: { submitLabel: '提交' },
              meta: {
                version: 2,
                createdAt: '2026-04-13T00:00:00.000Z',
                updatedAt: '2026-04-13T00:00:00.000Z'
              }
            },
            published: null
          }),
          { status: 200 }
        );
      }

      if (url === '/api/surveys/demo/publish' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            surveyId: 'demo',
            version: 2,
            publishedAt: '2026-04-13T00:10:00.000Z',
            document: {
              id: 'demo',
              title: '活动报名表',
              blocks: [
                {
                  id: 'title-1',
                  type: 'title',
                  label: '活动报名表',
                  level: 1
                }
              ],
              settings: { submitLabel: '提交' },
              meta: {
                version: 2,
                createdAt: '2026-04-13T00:00:00.000Z',
                updatedAt: '2026-04-13T00:00:00.000Z'
              }
            }
          }),
          { status: 200 }
        );
      }

      if (url === '/api/surveys/demo/responses' && !init) {
        return new Response(
          JSON.stringify({
            responseCount: 0,
            responses: []
          }),
          { status: 200 }
        );
      }

      return new Response('Not Found', { status: 404 });
    });

    render(<EditorWorkspace surveyId="demo" />);

    await screen.findByRole('heading', { name: '活动报名表' });

    fireEvent.click(screen.getByRole('button', { name: '发布问卷' }));

    expect(await screen.findByText('发布成功')).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['GET', 'POST']);
    expect(fetchMock).toHaveBeenCalledWith('/api/surveys/demo/publish', { method: 'POST' });

    await waitFor(
      () => {
        expect(replace).toHaveBeenCalledExactlyOnceWith('/surveys');
      },
      { timeout: 1200 }
    );
  });

  it('loads the published snapshot as readonly without showing response inbox data', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url === '/api/surveys/demo' && !init) {
        return new Response(
          JSON.stringify({
            surveyId: 'demo',
            version: 2,
            responseCount: 1,
            savedAt: '2026-04-13T00:00:00.000Z',
            document: {
              id: 'demo',
              title: '活动报名表草稿',
              blocks: [
                {
                  id: 'title-1',
                  type: 'title',
                  label: '活动报名表草稿',
                  level: 1
                }
              ],
              settings: { submitLabel: '提交' },
              meta: {
                version: 2,
                createdAt: '2026-04-13T00:00:00.000Z',
                updatedAt: '2026-04-13T00:00:00.000Z'
              }
            },
            published: {
              version: 2,
              publishedAt: '2026-04-13T00:10:00.000Z',
              document: {
                id: 'demo',
                title: '活动报名表已发布',
                blocks: [
                  {
                    id: 'title-pub',
                    type: 'title',
                    label: '活动报名表已发布',
                    level: 1
                  }
                ],
                settings: { submitLabel: '提交' },
                meta: {
                  version: 2,
                  createdAt: '2026-04-13T00:00:00.000Z',
                  updatedAt: '2026-04-13T00:00:00.000Z'
                }
              }
            }
          }),
          { status: 200 }
        );
      }

      return new Response('Not Found', { status: 404 });
    });

    render(<EditorWorkspace surveyId="demo" />);

    expect(await screen.findByRole('heading', { name: '活动报名表已发布' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '活动报名表草稿' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('问卷标题')).toBeDisabled();
    expect(screen.queryByText('发布与答卷')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '刷新答卷' })).not.toBeInTheDocument();
  });

  it('surfaces demo quota error messages on lazy first save', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: '演示站创建问卷数量已达上限，可以复制项目到本地继续使用。',
          code: 'SURVEY_CREATE_LIMIT'
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      )
    );

    render(<EditorWorkspace surveyId="wj-quota1" initialData={{ status: 'missing' }} />);
    fireEvent.click(screen.getByRole('button', { name: '保存问卷' }));

    expect(
      (await screen.findAllByText('演示站创建问卷数量已达上限，可以复制项目到本地继续使用。')).length
    ).toBeGreaterThan(0);
  });
});
