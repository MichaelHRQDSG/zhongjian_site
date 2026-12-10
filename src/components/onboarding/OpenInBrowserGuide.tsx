'use client';

import { useEffect } from 'react';

/** 受限内置浏览器下载引导：半透明遮罩 + 右上虚线箭头，点遮罩关闭 */
export function OpenInBrowserGuide({
  open,
  lines,
  onClose,
}: {
  open: boolean;
  lines: string[];
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="请在系统浏览器中打开后下载"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        background: 'rgba(0, 0, 0, 0.72)',
        cursor: 'pointer',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      {/* 相对视口右上定位，适配全面屏 / 不同机型；箭头指向微信等原生 ··· 一带 */}
      <svg
        aria-hidden="true"
        viewBox="0 0 160 140"
        preserveAspectRatio="xMaxYMin meet"
        style={{
          position: 'absolute',
          top: 'max(4px, env(safe-area-inset-top, 0px))',
          right: 'max(6px, env(safe-area-inset-right, 0px))',
          width: 'min(42vw, 168px)',
          height: 'min(26vh, 148px)',
          pointerEvents: 'none',
          overflow: 'visible',
        }}
      >
        <path
          d="M 28 128 C 52 78, 108 48, 142 18"
          fill="none"
          stroke="#fff"
          strokeWidth="2.2"
          strokeDasharray="5 5"
          strokeLinecap="round"
        />
        <path d="M 142 18 L 128 16 L 136 30 Z" fill="#fff" />
      </svg>

      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: '40%',
          transform: 'translate(-50%, -50%)',
          width: 'min(88vw, 360px)',
          textAlign: 'center',
          color: '#fff',
          fontSize: 18,
          lineHeight: 1.85,
          fontWeight: 500,
          letterSpacing: '0.02em',
          pointerEvents: 'none',
          textShadow: '0 1px 2px rgba(0,0,0,0.35)',
          padding: '0 16px',
        }}
      >
        {(Array.isArray(lines) ? lines : []).map((line) => (
          <div key={line}>{line}</div>
        ))}
        <div style={{ marginTop: 18, fontSize: 13, fontWeight: 400, opacity: 0.75 }}>轻触屏幕关闭</div>
      </div>
    </div>
  );
}
