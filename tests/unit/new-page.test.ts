import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSqlTestDatabase } from '../helpers/sql-test-db';
import { POST } from '@/app/api/surveys/route';
import * as access from '@/features/demo-mode/access';
import { setSqlPoolForTests } from '@/features/persistence/sql-client';
import { getLatestSurveyDraft } from '@/features/persistence/repository';
import { createSurveyFromTemplate, surveyTemplateCatalog } from '@/features/survey-schema/templates';

const redirectMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  redirect: redirectMock
}));

describe('NewSurveyPage', () => {
  useSqlTestDatabase();

  beforeEach(() => {
    redirectMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates a template through the API and rejects attempts to overwrite it', async () => {
    const create = (body: object) => POST(new Request('http://localhost/api/surveys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }));
    const result = await create({ template: 'event-signup' });
    expect(result.status).toBe(201);
    const { surveyId, document } = await result.json();
    expect(surveyId).toMatch(/^wj-[a-f0-9]{8}$/);
    expect(document).toMatchObject({ id: surveyId, title: '活动报名表' });
    expect(document.blocks).toHaveLength(3);
    expect((await create({ surveyId, template: 'satisfaction' })).status).toBe(409);
    expect((await getLatestSurveyDraft(surveyId))?.document).toEqual(document);
    expect((await (await create({})).json()).document.blocks).toEqual([]);
  });

  it('redirects to editor with template param without writing an empty draft eagerly', async () => {
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('fixed-id');
    const { default: NewSurveyPage } = await import('@/app/new/page');

    await NewSurveyPage({
      searchParams: Promise.resolve({
        template: 'event-signup'
      })
    });

    expect(redirectMock).toHaveBeenCalledWith('/editor/wj-fixedid?template=event-signup');
    expect(await getLatestSurveyDraft('wj-fixedid')).toBeNull();
  });

  it('centers title blocks for all built-in templates', () => {
    for (const template of surveyTemplateCatalog) {
      const survey = createSurveyFromTemplate({
        id: `demo-${template.key}`,
        template: template.key
      });
      const titleBlock = survey.blocks.find((block) => block.type === 'title');

      expect(titleBlock, template.key).toMatchObject({
        type: 'title',
        align: 'center'
      });
    }
  });

  it('passes a homepage prompt into the editor ai assistant without eager DB writes', async () => {
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('prompt-id');
    const { default: NewSurveyPage } = await import('@/app/new/page');

    await NewSurveyPage({
      searchParams: Promise.resolve({
        prompt: '  生成一份员工体验问卷  '
      })
    });

    expect(redirectMock).toHaveBeenCalledWith('/editor/wj-promptid?aiPrompt=%E7%94%9F%E6%88%90%E4%B8%80%E4%BB%BD%E5%91%98%E5%B7%A5%E4%BD%93%E9%AA%8C%E9%97%AE%E5%8D%B7');
    expect(await getLatestSurveyDraft('wj-promptid')).toBeNull();
  });

  it('keeps template query when homepage generation is submitted empty without eager DB writes', async () => {
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('blank-id');
    const { default: NewSurveyPage } = await import('@/app/new/page');

    await NewSurveyPage({
      searchParams: Promise.resolve({
        prompt: '',
        template: 'worker-sleep'
      })
    });

    const redirectedTo = redirectMock.mock.calls.at(-1)?.[0] as string;
    expect(redirectedTo).toBe('/editor/wj-blankid?template=worker-sleep');
    expect(await getLatestSurveyDraft('wj-blankid')).toBeNull();
  });

  it('shows a friendly notice when demo quota preflight cannot reach the database', async () => {
    process.env.WENJUAN_DEMO_MODE = 'true';
    vi.spyOn(access, 'getPageSurveyScope').mockResolvedValue({ isolated: true, visitorId: 'vis_demo_1' });
    setSqlPoolForTests({
      query: vi.fn().mockRejectedValue(new Error('database "postgres" does not exist')),
      end: vi.fn().mockResolvedValue(undefined)
    });

    const { default: NewSurveyPage } = await import('@/app/new/page');

    try {
      render(
        await NewSurveyPage({
          searchParams: Promise.resolve({
            template: 'event-signup'
          })
        })
      );

      expect(redirectMock).not.toHaveBeenCalled();
      expect(screen.getByRole('heading', { name: '演示数据库暂时不可用' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: '刷新重试' })).toHaveAttribute('href', '/new?template=event-signup');
    } finally {
      delete process.env.WENJUAN_DEMO_MODE;
    }
  });
});
