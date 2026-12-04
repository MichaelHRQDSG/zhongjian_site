'use client';

import type { CSSProperties, ReactNode } from 'react';

export const admCard: CSSProperties = {
  background: '#fff',
  borderRadius: 8,
  border: '1px solid #E6EAF0',
  padding: 24,
};
export const admLinkBtn: CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#1E4C9A',
  fontSize: 13,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 2,
  padding: 0,
  fontFamily: 'inherit',
};
export const admTh: CSSProperties = {
  fontSize: 12,
  fontWeight: 500,
  color: '#8B96A8',
  textAlign: 'left',
  padding: '4px 4px 8px',
};
export const admBtn: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  padding: '8px 14px',
  borderRadius: 4,
  fontSize: 13,
  fontWeight: 500,
  cursor: 'pointer',
  background: '#fff',
  color: '#0F2E5F',
  border: '1px solid #D0D6E0',
  fontFamily: 'inherit',
};
export const admTd: CSSProperties = {
  padding: '14px 16px',
  borderBottom: '1px solid #EEF1F5',
  color: '#1A2846',
  verticalAlign: 'middle',
  whiteSpace: 'nowrap',
};

export function AdmIcon({
  name,
  size = 18,
  color = 'currentColor',
  stroke = 1.7,
}: {
  name: string;
  size?: number;
  color?: string;
  stroke?: number;
}) {
  const p = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: color,
    strokeWidth: stroke,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  const m: Record<string, ReactNode> = {
    grid: <svg {...p}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>,
    report: <svg {...p}><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></svg>,
    alert: <svg {...p}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" /></svg>,
    bell: <svg {...p}><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0" /></svg>,
    download: <svg {...p}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /></svg>,
    lock: <svg {...p}><rect x="3" y="11" width="18" height="10" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>,
    shield: <svg {...p}><path d="M12 2 4 5v7c0 5 3.5 9.7 8 10 4.5-.3 8-5 8-10V5l-8-3z" /></svg>,
    search: <svg {...p}><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>,
    chevron: <svg {...p}><path d="m9 18 6-6-6-6" /></svg>,
    calendar: <svg {...p}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>,
    eye: <svg {...p}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z" /><circle cx="12" cy="12" r="3" /></svg>,
    tag: <svg {...p}><path d="M20.6 13.4 12 22l-9-9V4h9l8.6 8.6a1 1 0 0 1 0 1.4z" /><circle cx="7.5" cy="7.5" r="1.2" /></svg>,
    book: <svg {...p}><path d="M4 5v14a1 1 0 0 0 1 1h6V4H5a1 1 0 0 0-1 1zM20 5v14a1 1 0 0 1-1 1h-6V4h6a1 1 0 0 1 1 1z" /></svg>,
    folder: <svg {...p}><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" /></svg>,
    x: <svg {...p}><path d="M18 6 6 18M6 6l12 12" /></svg>,
    menu: <svg {...p}><path d="M4 6h16M4 12h16M4 18h16" /></svg>,
    refresh: <svg {...p}><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" /><path d="M21 3v5h-5" /></svg>,
    home: <svg {...p}><path d="m3 10.5 9-7.5 9 7.5" /><path d="M5 9.5V20h14V9.5" /></svg>,
    logout: <svg {...p}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></svg>,
  };
  return m[name] || null;
}

export function AdmChip({
  label,
  color,
  bg,
  size = 12,
}: {
  label: string;
  color: string;
  bg: string;
  size?: number;
}) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        fontSize: size,
        fontWeight: 600,
        color,
        background: bg,
        padding: '3px 10px',
        borderRadius: 4,
        whiteSpace: 'nowrap',
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: color }} />
      {label}
    </span>
  );
}

export function AdmCardTitle({
  title,
  sub,
  right,
}: {
  title: string;
  sub?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 20,
        gap: 16,
        flexWrap: 'wrap',
      }}
    >
      <div>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: '#0F2E5F' }}>{title}</h3>
        {sub && <div style={{ fontSize: 12, color: '#8B96A8', marginTop: 4 }}>{sub}</div>}
      </div>
      {right}
    </div>
  );
}

export function AdmSeg({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Array<[string, string]>;
}) {
  return (
    <div style={{ display: 'inline-flex', background: '#F2F4F8', borderRadius: 6, padding: 3, flexWrap: 'wrap' }}>
      {options.map(([k, l]) => (
        <button
          key={k}
          type="button"
          onClick={() => onChange(k)}
          style={{
            border: 'none',
            background: value === k ? '#fff' : 'transparent',
            color: value === k ? '#0F2E5F' : '#4A5A78',
            fontWeight: value === k ? 600 : 400,
            fontSize: 12,
            padding: '6px 12px',
            borderRadius: 4,
            cursor: 'pointer',
            boxShadow: value === k ? '0 1px 2px rgba(15,46,95,.12)' : 'none',
            fontFamily: 'inherit',
            whiteSpace: 'nowrap',
          }}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function AdmBar({
  value,
  max = 100,
  color = '#1E4C9A',
  height = 6,
  track = '#EEF1F5',
}: {
  value: number;
  max?: number;
  color?: string;
  height?: number;
  track?: string;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div style={{ height, background: track, borderRadius: height, overflow: 'hidden', flex: 1 }}>
      <div
        style={{
          width: `${pct}%`,
          height: '100%',
          background: color,
          borderRadius: height,
          transition: 'width .35s ease',
        }}
      />
    </div>
  );
}

export interface StackSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

export function AdmStackedBar({ segments, height = 10 }: { segments: StackSegment[]; height?: number }) {
  const total = segments.reduce((sum, item) => sum + item.value, 0);
  if (total === 0) {
    return <div style={{ height, borderRadius: height, background: '#EEF1F5' }} />;
  }
  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height,
        borderRadius: height,
        overflow: 'hidden',
        background: '#EEF1F5',
      }}
    >
      {segments
        .filter((item) => item.value > 0)
        .map((item) => (
          <div
            key={item.key}
            title={`${item.label}：${item.value}（${Math.round((item.value / total) * 100)}%）`}
            style={{
              width: `${(item.value / total) * 100}%`,
              background: item.color,
              height: '100%',
            }}
          />
        ))}
    </div>
  );
}

export function AdmEmpty({ text }: { text: string }) {
  return (
    <div
      style={{
        padding: '32px 16px',
        textAlign: 'center',
        fontSize: 13,
        color: '#8B96A8',
        background: '#FAFBFC',
        borderRadius: 6,
      }}
    >
      {text}
    </div>
  );
}
