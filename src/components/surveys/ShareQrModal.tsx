'use client';

import { useEffect, useMemo, useState } from 'react';
import { generateQrMatrix, qrMatrixToPath, renderQrSvg } from '@/lib/qrcode';

const QR_MARGIN = 4;

function toSafeFilename(title: string): string {
  const cleaned = title.trim().replace(/[\\/:*?"<>|]+/g, '-');
  return cleaned ? `${cleaned}-qrcode.svg` : 'survey-qrcode.svg';
}

export function ShareQrModal({
  open,
  title,
  url,
  onClose
}: {
  open: boolean;
  title: string;
  url: string;
  onClose: () => void;
}) {
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    if (!open) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setStatusMessage('');
    }
  }, [open]);

  const qrData = useMemo(() => {
    if (!open || !url) {
      return null;
    }

    try {
      const matrix = generateQrMatrix(url);
      return {
        viewBoxSize: matrix.length + QR_MARGIN * 2,
        pathData: qrMatrixToPath(matrix, QR_MARGIN),
        error: null
      };
    } catch (error) {
      return {
        viewBoxSize: 0,
        pathData: '',
        error: error instanceof Error ? error.message : '二维码生成失败'
      };
    }
  }, [open, url]);

  if (!open) {
    return null;
  }

  async function handleCopyLink() {
    if (!url || !navigator.clipboard?.writeText) {
      setStatusMessage('环境不支持自动复制');
      return;
    }

    try {
      await navigator.clipboard.writeText(url);
      setStatusMessage('分享链接已复制');
    } catch {
      setStatusMessage('复制失败');
    }
  }

  function handleDownloadSvg() {
    if (!url) {
      return;
    }

    try {
      const svg = renderQrSvg(url, { size: 512, margin: QR_MARGIN });
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = toSafeFilename(title);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(objectUrl);
      setStatusMessage('二维码已下载');
    } catch {
      setStatusMessage('下载失败');
    }
  }

  return (
    <div
      aria-labelledby="share-qr-modal-title"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/50 p-4 backdrop-blur-[2px]"
      data-testid="share-qr-modal-backdrop"
      onClick={onClose}
      role="dialog"
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-black/[0.09] bg-white p-6 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="m-0 text-lg font-semibold text-[#161615]" id="share-qr-modal-title">
              分享二维码
            </h2>
            <p className="mt-1 mb-0 truncate text-sm text-[#6e6d68]">{title || '未命名问卷'}</p>
          </div>
          <button
            aria-label="关闭"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#6e6d68] hover:bg-[#f5f4f0] hover:text-[#161615]"
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>

        <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-black/[0.07] bg-[#faf9f6] p-4">
          {qrData && !qrData.error ? (
            <svg
              aria-label="问卷分享二维码"
              className="h-52 w-52 rounded-lg bg-white p-1"
              role="img"
              shapeRendering="crispEdges"
              viewBox={`0 0 ${qrData.viewBoxSize} ${qrData.viewBoxSize}`}
              xmlns="http://www.w3.org/2000/svg"
            >
              <rect fill="#ffffff" height={qrData.viewBoxSize} width={qrData.viewBoxSize} />
              <path d={qrData.pathData} fill="#161615" />
            </svg>
          ) : (
            <p className="m-0 py-10 text-center text-sm text-[#dc2626]">
              {qrData?.error ?? '暂无可用的分享链接'}
            </p>
          )}
        </div>

        <div className="mt-4 rounded-lg border border-black/[0.07] bg-[#faf9f6] px-3 py-2 text-xs leading-5 text-[#5c5a54] break-all select-all">
          {url}
        </div>

        {statusMessage ? (
          <p className="mt-2 mb-0 text-center text-xs font-medium text-[#4338ca]" role="status">
            {statusMessage}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button className="ui-btn ui-btn-secondary" onClick={handleCopyLink} type="button">
            复制链接
          </button>
          <button
            className="ui-btn ui-btn-primary"
            disabled={!qrData || Boolean(qrData.error)}
            onClick={handleDownloadSvg}
            type="button"
          >
            下载二维码（SVG）
          </button>
          <button className="ui-btn ui-btn-ghost" onClick={onClose} type="button">
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
