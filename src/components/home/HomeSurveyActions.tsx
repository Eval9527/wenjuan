'use client';

import Link from 'next/link';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { startTransition, useContext, useEffect, useRef, useState } from 'react';
import { ShareQrModal } from '@/components/surveys/ShareQrModal';

export function HomeSurveyActions({
  surveyId,
  title = '问卷',
  published,
  responseCount,
  isSample = false,
  closed = false,
  full = false,
  onOptimisticToggleClosed,
  onOptimisticDelete,
  onMutationRevert
}: {
  surveyId: string;
  title?: string;
  published: boolean;
  responseCount: number;
  isSample?: boolean;
  closed?: boolean;
  full?: boolean;
  onOptimisticToggleClosed?: (nextClosed: boolean) => void;
  onOptimisticDelete?: () => void;
  onMutationRevert?: () => void;
}) {
  const [actionMessage, setActionMessage] = useState('');
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [isTogglingClosed, setIsTogglingClosed] = useState(false);
  const [pendingToggleLabel, setPendingToggleLabel] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const router = useContext(AppRouterContext);

  const fillPath = `/f/${surveyId}`;
  const dataPath = `/surveys/${surveyId}/data`;
  const hasResponses = responseCount > 0;
  const canCollect = published && !closed && !full;
  const isBusy = isDuplicating || isTogglingClosed || isDeleting;
  const actionCount = canCollect && hasResponses ? 2 : 1;
  const pendingStatusText = isDeleting
    ? '删除中...'
    : isTogglingClosed
      ? pendingToggleLabel || '处理中...'
      : isDuplicating
        ? '复制中...'
        : '';

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      if (menuContainerRef.current && !menuContainerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  function handleOpenShare() {
    const resolvedUrl = typeof window !== 'undefined' ? `${window.location.origin}${fillPath}` : fillPath;
    setShareUrl(resolvedUrl);
    setShareOpen(true);
  }

  async function handleDuplicateSurvey() {
    setIsDuplicating(true);
    setActionMessage('');

    try {
      const response = await fetch(`/api/surveys/${surveyId}/copy`, {
        method: 'POST'
      });

      if (!response.ok) {
        throw new Error('Survey duplicate failed');
      }

      const payload = await response.json();
      const targetPath = `/editor/${payload.surveyId}`;
      if (router) {
        router.push(targetPath);
      } else {
        window.location.href = targetPath;
      }
    } catch {
      setActionMessage('复制问卷失败');
      setTimeout(() => setActionMessage(''), 2000);
      setIsDuplicating(false);
    }
  }

  async function handleToggleClosed() {
    const nextClosed = !closed;
    setIsTogglingClosed(true);
    setPendingToggleLabel(nextClosed ? '停止收集中...' : '恢复收集中...');
    setActionMessage('');
    onOptimisticToggleClosed?.(nextClosed);

    try {
      const response = await fetch(`/api/surveys/${surveyId}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json'
        },
        body: JSON.stringify({ closed: nextClosed })
      });

      if (!response.ok) {
        throw new Error('Survey status update failed');
      }

      if (router) {
        startTransition(() => {
          router.refresh();
        });
      } else {
        window.location.reload();
      }
    } catch {
      onMutationRevert?.();
      setActionMessage(nextClosed ? '停止收集失败' : '恢复收集失败');
      setTimeout(() => setActionMessage(''), 2000);
    } finally {
      setIsTogglingClosed(false);
      setPendingToggleLabel('');
    }
  }

  async function handleDeleteSurvey() {
    if (!window.confirm('确定要永久删除这份问卷及所有答卷吗？此操作不可撤销。')) {
      return;
    }

    setIsDeleting(true);
    setActionMessage('');

    try {
      const response = await fetch(`/api/surveys/${surveyId}`, {
        method: 'DELETE'
      });

      if (!response.ok) {
        throw new Error('Survey delete failed');
      }

      onOptimisticDelete?.();

      if (router) {
        startTransition(() => {
          router.refresh();
        });
      } else {
        window.location.reload();
      }
    } catch {
      onMutationRevert?.();
      setActionMessage('删除问卷失败');
      setTimeout(() => setActionMessage(''), 2000);
    } finally {
      setIsDeleting(false);
    }
  }

  const primaryHref = published
    ? hasResponses
      ? dataPath
      : canCollect
        ? fillPath
        : `/editor/${surveyId}`
    : `/editor/${surveyId}`;

  const primaryLabel = published
    ? hasResponses
      ? '查看问卷数据'
      : canCollect
        ? '查看填写页'
        : '查看问卷'
    : isSample
      ? '查看问卷'
      : '继续编辑';

  return (
    <>
      <div
        className={[
          'survey-card-actions',
          actionCount === 2 ? 'survey-card-actions--double' : 'survey-card-actions--single'
        ].join(' ')}
        data-testid="survey-card-actions"
      >
        {pendingStatusText ? (
          <span
            aria-live="polite"
            className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] font-medium text-[#57534e]"
            role="status"
          >
            <span aria-hidden="true" className="home-loading-dot" />
            <span>{pendingStatusText}</span>
          </span>
        ) : actionMessage ? (
          <span className="survey-card-actions__message" role="alert">
            {actionMessage}
          </span>
        ) : null}

        {canCollect ? (
          <button
            aria-label="分享问卷"
            className="inline-flex h-[34px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-black/[0.1] bg-white px-3 text-[13px] font-medium whitespace-nowrap text-[#3f3f3a] transition-colors hover:border-black/20 hover:bg-[#f6f5f1] hover:text-[#141413]"
            onClick={handleOpenShare}
            type="button"
          >
            <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
              <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
            </svg>
            <span>分享</span>
          </button>
        ) : null}

        {canCollect && hasResponses ? (
          <Link
            className="inline-flex h-[34px] shrink-0 items-center justify-center rounded-lg border border-black/[0.1] bg-white px-3.5 text-[13px] font-medium whitespace-nowrap text-[#3f3f3a] transition-colors hover:border-black/20 hover:bg-[#f6f5f1] hover:text-[#141413]"
            href={fillPath}
          >
            填写页
          </Link>
        ) : null}

        <Link
          className="inline-flex h-[34px] shrink-0 items-center justify-center rounded-lg bg-[#141413] px-4 text-[13px] font-medium whitespace-nowrap text-white transition-colors hover:bg-[#2a2a28]"
          href={primaryHref}
        >
          {primaryLabel}
        </Link>

        <div className="survey-card-more" ref={menuContainerRef}>
          <button
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label="更多操作"
            className="survey-card-more__trigger"
            disabled={isBusy}
            onClick={() => setMenuOpen((open) => !open)}
            type="button"
          >
            <span aria-hidden="true">•••</span>
          </button>
          {menuOpen ? (
            <div className="survey-card-more__menu" role="menu">
              <button
                className="survey-card-more__item"
                disabled={isBusy}
                onClick={() => {
                  setMenuOpen(false);
                  void handleDuplicateSurvey();
                }}
                role="menuitem"
                type="button"
              >
                {isDuplicating ? '复制中...' : isSample ? '复制为我的问卷' : '复制问卷'}
              </button>
              {!isSample && published ? (
                <button
                  className="survey-card-more__item"
                  disabled={isBusy}
                  onClick={() => {
                    setMenuOpen(false);
                    void handleToggleClosed();
                  }}
                  role="menuitem"
                  type="button"
                >
                  {isTogglingClosed ? '处理中...' : closed ? '恢复收集' : '停止收集'}
                </button>
              ) : null}
              {!isSample ? (
                <button
                  className="survey-card-more__item"
                  disabled={isBusy}
                  onClick={() => {
                    setMenuOpen(false);
                    void handleDeleteSurvey();
                  }}
                  role="menuitem"
                  style={isDeleting ? undefined : { color: '#dc2626' }}
                  type="button"
                >
                  {isDeleting ? '删除中...' : '删除问卷'}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <ShareQrModal
        onClose={() => setShareOpen(false)}
        open={shareOpen}
        title={title}
        url={shareUrl}
      />
    </>
  );
}
