import type { SurveyListItem } from '@/features/persistence/repository';

// responseLimit is the demo site's per-survey cap; null when the deployment has none.
export function SurveyStatusChips({
  survey,
  responseLimit
}: {
  survey: SurveyListItem;
  responseLimit: number | null;
}) {
  const isPublished = Boolean(survey.publishedVersion);
  const isClosed = isPublished && Boolean(survey.closedAt);
  const isFull = isPublished && responseLimit !== null && survey.responseCount >= responseLimit;
  const isLocked = isPublished && survey.responseCount > 0;

  return (
    <>
      {survey.isSample ? <span className="ui-chip">示例</span> : null}
      {!isPublished ? (
        <span className="ui-chip">{survey.isSample ? '未发布' : '草稿'}</span>
      ) : isClosed ? (
        <span className="ui-chip ui-chip-warning">已停止收集</span>
      ) : isFull ? (
        <span className="ui-chip ui-chip-warning">已收满 · {survey.responseCount} 份</span>
      ) : survey.isSample ? (
        <span className="ui-chip ui-chip-success">收集中</span>
      ) : (
        <span className={`ui-chip ${isLocked ? 'ui-chip-warning' : 'ui-chip-success'}`}>
          {isLocked ? `已锁定 · v${survey.publishedVersion}` : `已发布 v${survey.publishedVersion}`}
        </span>
      )}
    </>
  );
}
