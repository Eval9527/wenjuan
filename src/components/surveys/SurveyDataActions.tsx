'use client';

import { useMemo, useState } from 'react';
import { ShareQrModal } from '@/components/surveys/ShareQrModal';
import { getBlockDisplayText, isQuestionBlock } from '@/features/block-library/definitions';
import type { SurveyResponseRecord } from '@/features/persistence/contracts';
import { buildResponsesCsv } from '@/features/responses/export-csv';
import type { SurveyDocument } from '@/features/survey-schema/schema';

function formatSubmittedAt(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

function toSafeCsvFilename(title: string) {
  const cleaned = title.trim().replace(/[\\/:*?"<>|]+/g, '-');
  return cleaned ? `${cleaned}-答卷数据.csv` : 'wenjuan-responses.csv';
}

export function SurveyDataToolbar({
  surveyId,
  document,
  responses,
  hideTextAnswers
}: {
  surveyId: string;
  document: SurveyDocument;
  responses: SurveyResponseRecord[];
  hideTextAnswers: boolean;
}) {
  const [qrOpen, setQrOpen] = useState(false);

  const shareUrl = useMemo(() => {
    const fillPath = `/f/${surveyId}`;
    if (typeof window === 'undefined') {
      return fillPath;
    }
    return new URL(fillPath, window.location.origin).toString();
  }, [surveyId]);

  function handleExportCsv() {
    const csv = buildResponsesCsv(document, responses, { hideTextAnswers });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = objectUrl;
    link.download = toSafeCsvFilename(document.title);
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
    URL.revokeObjectURL(objectUrl);
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className="ui-btn ui-btn-secondary"
          onClick={() => setQrOpen(true)}
          type="button"
        >
          分享二维码
        </button>
        <button
          className="ui-btn ui-btn-primary"
          disabled={responses.length === 0}
          onClick={handleExportCsv}
          type="button"
        >
          导出 CSV
        </button>
      </div>
      <ShareQrModal
        onClose={() => setQrOpen(false)}
        open={qrOpen}
        title={document.title}
        url={shareUrl}
      />
    </>
  );
}

export function SurveyRecentResponsesTable({
  document,
  responses,
  isPublicSample
}: {
  document: SurveyDocument;
  responses: SurveyResponseRecord[];
  isPublicSample: boolean;
}) {
  const [selectedResponse, setSelectedResponse] = useState<SurveyResponseRecord | null>(null);
  const questions = useMemo(() => document.blocks.filter(isQuestionBlock), [document.blocks]);

  if (!responses.length) {
    return (
      <p className="m-0 rounded-xl bg-[#faf9f6] px-4 py-6 text-center text-sm text-[#6e6d68]">
        还没有收到答卷。分享填写页后，数据会自动汇总到这里。
      </p>
    );
  }

  return (
    <>
      <div className="overflow-x-auto rounded-xl border border-black/[0.08]">
        <table className="w-full border-collapse bg-white text-left text-sm">
          <thead className="bg-[#faf9f6] text-[#6e6d68]">
            <tr>
              <th className="border-b border-black/[0.07] px-4 py-3 font-[600] whitespace-nowrap">提交时间</th>
              <th className="border-b border-black/[0.07] px-4 py-3 font-[600]">答卷内容</th>
              <th className="border-b border-black/[0.07] px-4 py-3 text-right font-[600] whitespace-nowrap">操作</th>
            </tr>
          </thead>
          <tbody>
            {responses.map((response) => (
              <tr className="transition-colors hover:bg-[#faf9f6]" key={response.id}>
                <td className="border-b border-black/[0.05] px-4 py-3 tabular-nums text-[#6e6d68] whitespace-nowrap">
                  {formatSubmittedAt(response.submittedAt)}
                </td>
                <td className="border-b border-black/[0.05] px-4 py-3 text-[#161615]">
                  {Object.values(response.answers)
                    .map((value) => (Array.isArray(value) ? value.join('、') : value))
                    .filter(Boolean)
                    .join('；') || (isPublicSample ? '仅文本答复（不公开）' : '未填写')}
                </td>
                <td className="border-b border-black/[0.05] px-4 py-3 text-right whitespace-nowrap">
                  <button
                    className="ui-btn ui-btn-ghost !min-h-[30px] !px-2.5 text-xs font-medium text-[#4338ca]"
                    onClick={() => setSelectedResponse(response)}
                    type="button"
                  >
                    查看详情
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedResponse ? (
        <div
          aria-labelledby="response-detail-title"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#161615]/45 p-4 backdrop-blur-[3px]"
          onClick={() => setSelectedResponse(null)}
          role="dialog"
        >
          <div
            className="flex max-h-[82vh] w-full max-w-lg flex-col rounded-2xl border border-black/[0.09] bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-black/[0.07] px-6 py-4">
              <div>
                <h3 className="m-0 text-base font-semibold text-[#161615]" id="response-detail-title">
                  单份答卷详情
                </h3>
                <p className="mt-1 mb-0 text-xs text-[#6e6d68]">
                  提交于 {formatSubmittedAt(selectedResponse.submittedAt)} · 版本 v{selectedResponse.version}
                </p>
              </div>
              <button
                aria-label="关闭详情"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#6e6d68] hover:bg-[#f5f4f0] hover:text-[#161615]"
                onClick={() => setSelectedResponse(null)}
                type="button"
              >
                ×
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto px-6 py-4">
              {questions.map((question, index) => {
                const rawValue = selectedResponse.answers[question.id];
                const formatted = Array.isArray(rawValue)
                  ? rawValue.join('、')
                  : rawValue || (isPublicSample && (question.type === 'input' || question.type === 'textarea')
                    ? '（示例问卷不公开文本答复）'
                    : '未填写');

                return (
                  <div className="rounded-xl border border-black/[0.07] bg-[#faf9f6] p-3.5" key={question.id}>
                    <div className="text-xs font-medium text-[#6e6d68]">
                      {index + 1}. {getBlockDisplayText(question)}
                    </div>
                    <div className="mt-1.5 whitespace-pre-wrap text-sm text-[#161615]">{formatted}</div>
                  </div>
                );
              })}
            </div>
            <div className="flex justify-end border-t border-black/[0.07] px-6 py-3">
              <button className="ui-btn ui-btn-secondary" onClick={() => setSelectedResponse(null)} type="button">
                关闭
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
