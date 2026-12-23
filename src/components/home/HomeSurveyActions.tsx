'use client';

import { useState } from 'react';
import { ShareQrModal } from '@/components/surveys/ShareQrModal';

export function HomeSurveyActions({
  surveyId,
  title = '问卷',
  published,
  responseCount,
  isSample = false,
  closed = false
}: {
  surveyId: string;
  title?: string;
  published: boolean;
  responseCount: number;
  isSample?: boolean;
  closed?: boolean;
}) {
  const [actionMessage, setActionMessage] = useState('');
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [isTogglingClosed, setIsTogglingClosed] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const fillPath = `/f/${surveyId}`;
  const dataPath = `/surveys/${surveyId}/data`;
  const hasResponses = responseCount > 0;
  const actionCount = published && hasResponses ? 2 : 1;
  const isCollecting = published && !closed;
  const isBusy = isDuplicating || isTogglingClosed || isDeleting;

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
      window.location.href = `/editor/${payload.surveyId}`;
    } catch {
      setActionMessage('复制问卷失败');
      setTimeout(() => setActionMessage(''), 2000);
      setIsDuplicating(false);
    }
  }

  async function handleToggleClosed() {
    setIsTogglingClosed(true);
    setActionMessage('');

    try {
      const response = await fetch(`/api/surveys/${surveyId}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json'
        },
        body: JSON.stringify({ closed: !closed })
      });

      if (!response.ok) {
        throw new Error('Survey status update failed');
      }

      window.location.reload();
    } catch {
      setActionMessage(closed ? '恢复收集失败' : '停止收集失败');
      setTimeout(() => setActionMessage(''), 2000);
      setIsTogglingClosed(false);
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

      window.location.reload();
    } catch {
      setActionMessage('删除问卷失败');
      setTimeout(() => setActionMessage(''), 2000);
      setIsDeleting(false);
    }
  }

  return (
    <>
      <div
        className={[
          'survey-card-actions',
          actionCount === 2 ? 'survey-card-actions--double' : 'survey-card-actions--single'
        ].join(' ')}
        data-testid="survey-card-actions"
      >
        {actionMessage ? <span className="survey-card-actions__message">{actionMessage}</span> : null}

        {isCollecting ? (
          <button
            aria-label="分享问卷"
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-black/10 bg-white px-3 text-sm font-medium whitespace-nowrap text-[#141413] transition-colors hover:border-black/20 hover:bg-[#f7f6f3] max-sm:col-start-1 max-sm:h-10 max-sm:w-full"
            onClick={handleOpenShare}
            type="button"
          >
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
              <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
            </svg>
            <span>分享</span>
          </button>
        ) : null}

        {published && hasResponses ? (
          <a
            className="ui-btn ui-btn-secondary rounded-lg! border-black/10! bg-white! text-[#141413]! shadow-none! hover:border-black/20! hover:bg-[#f7f6f3]!"
            href={fillPath}
          >
            填写页
          </a>
        ) : null}

        <a
          className="ui-btn ui-btn-primary rounded-lg! border-[#141413]! bg-[#141413]! text-white! shadow-none! hover:bg-[#292927]!"
          href={published ? (hasResponses ? dataPath : fillPath) : `/editor/${surveyId}`}
        >
          {published ? (hasResponses ? '查看问卷数据' : '查看填写页') : isSample ? '查看问卷' : '继续编辑'}
        </a>

        <div
          className="survey-card-more"
          onFocus={() => setMenuOpen(true)}
          onMouseEnter={() => setMenuOpen(true)}
          onMouseLeave={() => setMenuOpen(false)}
        >
          <button
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label="更多操作"
            className="survey-card-more__trigger border-black/10! bg-white! text-[#57534e]! hover:border-black/20! hover:bg-[#f7f6f3]! hover:text-[#141413]! hover:shadow-none!"
            onClick={() => setMenuOpen((open) => !open)}
            type="button"
          >
            <span aria-hidden="true">•••</span>
          </button>
          {menuOpen ? (
            <div className="survey-card-more__menu border-black/10! shadow-[0_14px_32px_rgba(20,20,19,0.12)]!" role="menu">
              <button
                className="survey-card-more__item"
                disabled={isBusy}
                onClick={handleDuplicateSurvey}
                role="menuitem"
                type="button"
              >
                {isDuplicating ? '复制中...' : isSample ? '复制为我的问卷' : '复制问卷'}
              </button>
              {!isSample && published ? (
                <button
                  className="survey-card-more__item"
                  disabled={isBusy}
                  onClick={handleToggleClosed}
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
                  onClick={handleDeleteSurvey}
                  role="menuitem"
                  style={isDeleting ? undefined : { color: '#b42318' }}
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
