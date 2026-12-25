import { createElement } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveServerComponent } from '../helpers/render-rsc';
import { useSqlTestDatabase } from '../helpers/sql-test-db';

const submittedCookieValues = vi.hoisted(() => new Map<string, string>());

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value = submittedCookieValues.get(name);
      return value === undefined ? undefined : { name, value };
    }
  }))
}));

import { POST as createSurvey } from '@/app/api/surveys/route';
import {
  DELETE as deleteSurveyRoute,
  PATCH as patchSurveyRoute
} from '@/app/api/surveys/[surveyId]/route';
import { POST as postResponse } from '@/app/api/surveys/[surveyId]/responses/route';
import FillSurveyPage from '@/app/f/[surveyId]/page';
import { HomeSurveyActions } from '@/components/home/HomeSurveyActions';
import { SurveyStatusChips } from '@/components/surveys/SurveyStatusChips';
import { SAMPLE_READ_ONLY_CODE, SURVEY_FORBIDDEN_CODE } from '@/features/demo-mode/access';
import { demoSampleCatalog } from '@/features/demo-mode/samples';
import { buildSignedVisitorCookieValue, DEMO_VISITOR_COOKIE_NAME } from '@/features/demo-mode/visitor';
import {
  deleteSurvey,
  getLatestSurveyDraft,
  getPublishedSurvey,
  listSurveyDrafts,
  listSurveyResponses,
  publishSurveyDraft,
  saveSurveyDraft,
  setSurveyCollectionClosed,
  submitSurveyResponse,
  SURVEY_CLOSED_CODE,
  SurveyCollectionClosedError
} from '@/features/persistence/repository';
import { createEmptySurvey } from '@/features/survey-schema/factories';

const DEMO_ENV_KEYS = [
  'WENJUAN_DEMO_MODE',
  'WENJUAN_DEMO_VISITOR_SECRET',
  'WENJUAN_DEMO_IP_HASH_SECRET'
] as const;

const ALICE = 'vis_alice';
const BOB = 'vis_bob';

function requestAs(visitorId: string | null, path: string, init: { method?: string; body?: unknown } = {}) {
  return new Request(`http://localhost${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      'cf-connecting-ip': '203.0.113.10',
      ...(visitorId ? { cookie: `${DEMO_VISITOR_COOKIE_NAME}=${buildSignedVisitorCookieValue(visitorId)}` } : {})
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body)
  });
}

function paramsFor(surveyId: string) {
  return { params: Promise.resolve({ surveyId }) };
}

async function createPublishedSurvey(surveyId = 'life-1', title = '生命周期测试问卷') {
  const document = {
    ...createEmptySurvey({ id: surveyId }),
    title,
    blocks: [{ id: 'title-1', type: 'title' as const, label: title, level: 1 as const }]
  };

  await saveSurveyDraft({ surveyId, version: 1, document });
  await publishSurveyDraft(surveyId);
  return document;
}

describe('survey lifecycle repository', () => {
  useSqlTestDatabase();

  it('deletes a survey and cascades its responses', async () => {
    await createPublishedSurvey('del-1');
    await submitSurveyResponse('del-1', { q1: 'a' });

    expect(await listSurveyResponses('del-1')).toHaveLength(1);
    expect(await deleteSurvey('missing-id')).toBe(false);
    expect(await deleteSurvey('del-1')).toBe(true);
    expect(await getLatestSurveyDraft('del-1')).toBeNull();
    expect(await getPublishedSurvey('del-1')).toBeNull();
    expect(await listSurveyResponses('del-1')).toHaveLength(0);
    expect(await listSurveyDrafts()).toHaveLength(0);
  });

  it('closes and reopens collection only for published surveys', async () => {
    await saveSurveyDraft({
      surveyId: 'draft-1',
      version: 1,
      document: createEmptySurvey({ id: 'draft-1' })
    });

    expect(await setSurveyCollectionClosed('missing-id', true)).toBeNull();
    expect(await setSurveyCollectionClosed('draft-1', true)).toBeNull();

    await createPublishedSurvey('pub-1');

    const closed = await setSurveyCollectionClosed('pub-1', true);
    expect(closed?.surveyId).toBe('pub-1');
    expect(typeof closed?.closedAt).toBe('string');
    expect((await getPublishedSurvey('pub-1'))?.closedAt).toBe(closed?.closedAt);
    expect((await listSurveyDrafts())[0]?.closedAt).toBe(closed?.closedAt);

    await expect(submitSurveyResponse('pub-1', {})).rejects.toBeInstanceOf(SurveyCollectionClosedError);
    await expect(submitSurveyResponse('pub-1', {})).rejects.toMatchObject({ code: SURVEY_CLOSED_CODE });

    const reopened = await setSurveyCollectionClosed('pub-1', false);
    expect(reopened).toEqual({ surveyId: 'pub-1', closedAt: null });
    expect((await getPublishedSurvey('pub-1'))?.closedAt).toBeNull();
    expect((await listSurveyDrafts())[0]?.closedAt).toBeNull();

    const response = await submitSurveyResponse('pub-1', {});
    expect(response.surveyId).toBe('pub-1');
  });
});

describe('survey lifecycle APIs', () => {
  useSqlTestDatabase();

  beforeEach(() => {
    process.env.WENJUAN_DEMO_MODE = 'true';
    process.env.WENJUAN_DEMO_VISITOR_SECRET = 'visitor-secret-for-lifecycle-tests';
    process.env.WENJUAN_DEMO_IP_HASH_SECRET = 'ip-secret-for-lifecycle-tests';
  });

  afterEach(() => {
    for (const key of DEMO_ENV_KEYS) {
      delete process.env[key];
    }
  });

  async function createSurveyAs(visitorId: string) {
    const response = await createSurvey(requestAs(visitorId, '/api/surveys', { method: 'POST', body: {} }));
    const payload = await response.json();
    return payload.surveyId as string;
  }

  it('enforces ownership, sample read-only protection, and 404 on PATCH and DELETE', async () => {
    const surveyId = await createSurveyAs(ALICE);
    await publishSurveyDraft(surveyId);
    const sampleId = demoSampleCatalog[0].surveyId;

    const bobPatch = await patchSurveyRoute(
      requestAs(BOB, `/api/surveys/${surveyId}`, { method: 'PATCH', body: { closed: true } }),
      paramsFor(surveyId)
    );
    expect(bobPatch.status).toBe(403);
    expect((await bobPatch.json()).code).toBe(SURVEY_FORBIDDEN_CODE);

    const bobDelete = await deleteSurveyRoute(
      requestAs(BOB, `/api/surveys/${surveyId}`, { method: 'DELETE' }),
      paramsFor(surveyId)
    );
    expect(bobDelete.status).toBe(403);
    expect((await bobDelete.json()).code).toBe(SURVEY_FORBIDDEN_CODE);

    const samplePatch = await patchSurveyRoute(
      requestAs(ALICE, `/api/surveys/${sampleId}`, { method: 'PATCH', body: { closed: true } }),
      paramsFor(sampleId)
    );
    expect(samplePatch.status).toBe(403);
    expect((await samplePatch.json()).code).toBe(SAMPLE_READ_ONLY_CODE);

    const sampleDelete = await deleteSurveyRoute(
      requestAs(ALICE, `/api/surveys/${sampleId}`, { method: 'DELETE' }),
      paramsFor(sampleId)
    );
    expect(sampleDelete.status).toBe(403);
    expect((await sampleDelete.json()).code).toBe(SAMPLE_READ_ONLY_CODE);

    const missingPatch = await patchSurveyRoute(
      requestAs(ALICE, '/api/surveys/does-not-exist', { method: 'PATCH', body: { closed: true } }),
      paramsFor('does-not-exist')
    );
    expect(missingPatch.status).toBe(404);

    const missingDelete = await deleteSurveyRoute(
      requestAs(ALICE, '/api/surveys/does-not-exist', { method: 'DELETE' }),
      paramsFor('does-not-exist')
    );
    expect(missingDelete.status).toBe(404);
  });

  it('validates PATCH payload and published state, blocks closed submissions, and deletes survey', async () => {
    const draftId = await createSurveyAs(ALICE);

    const badBody = await patchSurveyRoute(
      requestAs(ALICE, `/api/surveys/${draftId}`, { method: 'PATCH', body: { closed: 'yes' } }),
      paramsFor(draftId)
    );
    expect(badBody.status).toBe(400);

    const unpublished = await patchSurveyRoute(
      requestAs(ALICE, `/api/surveys/${draftId}`, { method: 'PATCH', body: { closed: true } }),
      paramsFor(draftId)
    );
    expect(unpublished.status).toBe(400);

    await publishSurveyDraft(draftId);

    const closeRes = await patchSurveyRoute(
      requestAs(ALICE, `/api/surveys/${draftId}`, { method: 'PATCH', body: { closed: true } }),
      paramsFor(draftId)
    );
    expect(closeRes.status).toBe(200);
    const closePayload = await closeRes.json();
    expect(closePayload.surveyId).toBe(draftId);
    expect(typeof closePayload.closedAt).toBe('string');

    const blockedSubmit = await postResponse(
      requestAs(BOB, `/api/surveys/${draftId}/responses`, { method: 'POST', body: { answers: {} } }),
      paramsFor(draftId)
    );
    expect(blockedSubmit.status).toBe(403);
    expect(await blockedSubmit.json()).toEqual({
      error: '这份问卷已停止收集，暂不再接收新答卷。',
      code: 'SURVEY_CLOSED'
    });

    const reopenRes = await patchSurveyRoute(
      requestAs(ALICE, `/api/surveys/${draftId}`, { method: 'PATCH', body: { closed: false } }),
      paramsFor(draftId)
    );
    expect(reopenRes.status).toBe(200);
    expect(await reopenRes.json()).toEqual({ surveyId: draftId, closedAt: null });

    const allowedSubmit = await postResponse(
      requestAs(BOB, `/api/surveys/${draftId}/responses`, { method: 'POST', body: { answers: {} } }),
      paramsFor(draftId)
    );
    expect(allowedSubmit.status).toBe(200);

    const deleteRes = await deleteSurveyRoute(
      requestAs(ALICE, `/api/surveys/${draftId}`, { method: 'DELETE' }),
      paramsFor(draftId)
    );
    expect(deleteRes.status).toBe(200);
    expect(await deleteRes.json()).toEqual({ deleted: true, surveyId: draftId });
    expect(await getLatestSurveyDraft(draftId)).toBeNull();
  });
});

describe('survey lifecycle UI', () => {
  useSqlTestDatabase();

  const originalFetch = global.fetch;
  const originalConfirm = window.confirm;
  const originalLocation = window.location;

  beforeEach(() => {
    submittedCookieValues.clear();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    window.confirm = originalConfirm;
    Object.defineProperty(window, 'location', { value: originalLocation, configurable: true });
    vi.restoreAllMocks();
  });

  it('shows a friendly closed notice on the fill page when collection is stopped', async () => {
    await createPublishedSurvey('closed-page', '已关闭的活动报名');
    await setSurveyCollectionClosed('closed-page', true);

    render(await resolveServerComponent(FillSurveyPage({ params: Promise.resolve({ surveyId: 'closed-page' }) })));

    expect(screen.getByText('已关闭的活动报名')).toBeInTheDocument();
    expect(screen.getByText('这份问卷已停止收集，暂不再接收新答卷。')).toBeInTheDocument();
    expect(screen.queryByTestId('published-survey-form')).not.toBeInTheDocument();
  });

  it('shows a warning status chip for closed published surveys', () => {
    render(
      createElement(SurveyStatusChips, {
        responseLimit: null,
        survey: {
          surveyId: 'closed-1',
          title: '测试问卷',
          currentVersion: 1,
          updatedAt: new Date().toISOString(),
          publishedVersion: 1,
          publishedAt: new Date().toISOString(),
          closedAt: new Date().toISOString(),
          responseCount: 3
        }
      })
    );

    const chip = screen.getByText('已停止收集');
    expect(chip).toHaveClass('ui-chip-warning');
  });

  it('supports stopping, reopening, and deleting surveys from HomeSurveyActions while protecting samples', async () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { ...originalLocation, reload },
      configurable: true
    });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    global.fetch = fetchMock as typeof fetch;

    const first = render(
      createElement(HomeSurveyActions, { closed: false, published: true, responseCount: 1, surveyId: 's-1' })
    );

    fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '停止收集' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/surveys/s-1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ closed: true })
      });
      expect(reload).toHaveBeenCalledTimes(1);
    });
    first.unmount();

    fetchMock.mockClear();
    reload.mockClear();
    const second = render(
      createElement(HomeSurveyActions, { closed: true, published: true, responseCount: 1, surveyId: 's-1' })
    );

    fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '恢复收集' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/surveys/s-1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ closed: false })
      });
      expect(reload).toHaveBeenCalledTimes(1);
    });
    second.unmount();

    fetchMock.mockClear();
    reload.mockClear();
    const confirmMock = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    window.confirm = confirmMock;

    const third = render(
      createElement(HomeSurveyActions, { closed: true, published: true, responseCount: 1, surveyId: 's-1' })
    );
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '删除问卷' }));
    expect(confirmMock).toHaveBeenCalledWith('确定要永久删除这份问卷及所有答卷吗？此操作不可撤销。');
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '删除问卷' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/surveys/s-1', { method: 'DELETE' });
      expect(reload).toHaveBeenCalledTimes(1);
    });
    third.unmount();

    // Full survey hides share and fill page actions
    const full = render(
      createElement(HomeSurveyActions, { closed: false, full: true, published: true, responseCount: 50, surveyId: 's-full' })
    );
    expect(screen.queryByRole('button', { name: '分享问卷' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '填写页' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看问卷数据' })).toBeInTheDocument();
    full.unmount();

    // Draft non-sample: shows delete, hides stop/reopen
    const draft = render(
      createElement(HomeSurveyActions, { closed: false, published: false, responseCount: 0, surveyId: 's-draft' })
    );
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
    expect(screen.queryByRole('menuitem', { name: '停止收集' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: '恢复收集' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: '删除问卷' })).toBeInTheDocument();
    draft.unmount();

    // Sample survey: only duplicate
    const sample = render(
      createElement(HomeSurveyActions, { closed: false, isSample: true, published: true, responseCount: 5, surveyId: 'sample-1' })
    );
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
    expect(screen.getByRole('menuitem', { name: '复制为我的问卷' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: '停止收集' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: '恢复收集' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: '删除问卷' })).not.toBeInTheDocument();
    sample.unmount();
  });
});
