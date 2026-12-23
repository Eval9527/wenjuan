'use client';

import { useState } from 'react';

export function HomeSurveyActions({
  surveyId,
  published,
  responseCount,
  isSample = false,
  closed = false
}: {
  surveyId: string;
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
  const fillPath = `/f/${surveyId}`;
  const dataPath = `/surveys/${surveyId}/data`;
  const hasResponses = responseCount > 0;
  const actionCount = published && hasResponses ? 2 : 1;
  const isBusy = isDuplicating || isTogglingClosed || isDeleting;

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
    <div
      className={[
        'survey-card-actions',
        actionCount === 2 ? 'survey-card-actions--double' : 'survey-card-actions--single'
      ].join(' ')}
      data-testid="survey-card-actions"
    >
      {actionMessage ? <span className="survey-card-actions__message">{actionMessage}</span> : null}

      {published && hasResponses ? (
        <a className="ui-btn ui-btn-secondary" href={fillPath}>
          填写页
        </a>
      ) : null}

      <a className="ui-btn ui-btn-primary" href={published ? (hasResponses ? dataPath : fillPath) : `/editor/${surveyId}`}>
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
          className="survey-card-more__trigger"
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
  );
}
