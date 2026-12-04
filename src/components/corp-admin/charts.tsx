'use client';

import type { TrendPoint } from '@/lib/corp-admin-metrics';

export function AdmTrendChart({
  points,
  primary = '#1E4C9A',
  height = 220,
}: {
  points: TrendPoint[];
  primary?: string;
  height?: number;
}) {
  const W = 560;
  const H = height;
  const pl = 38;
  const pr = 42;
  const pt = 18;
  const pb = 28;
  const iw = W - pl - pr;
  const ih = H - pt - pb;

  const maxReports = Math.max(4, ...points.map((p) => p.reports));
  const tickStep = Math.ceil(maxReports / 3);
  const maxC = tickStep * 3;
  const bw = points.length > 0 ? iw / points.length : iw;
  const yC = (v: number) => pt + ih - (v / maxC) * ih;
  const yR = (rate: number) => pt + ih - Math.max(0, Math.min(1, rate)) * ih;

  const rateCoords = points
    .map((p, i) => (p.riskRate !== null ? { x: pl + bw * i + bw / 2, y: yR(p.riskRate), rate: p.riskRate } : null))
    .filter((item): item is { x: number; y: number; rate: number } => item !== null);
  const line = rateCoords.map((c) => `${c.x},${c.y}`).join(' ');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', display: 'block' }}>
      {[0, tickStep, tickStep * 2, maxC].map((v) => (
        <g key={v}>
          <line x1={pl} x2={W - pr} y1={yC(v)} y2={yC(v)} stroke="#EEF1F5" />
          <text x={pl - 8} y={yC(v) + 4} textAnchor="end" fontSize="10" fill="#8B96A8">
            {v}
          </text>
        </g>
      ))}
      {[0, 0.5, 1].map((r) => (
        <text key={r} x={W - pr + 8} y={yR(r) + 4} fontSize="10" fill="#C26A0A">
          {Math.round(r * 100)}%
        </text>
      ))}
      {points.map((p, i) => {
        const barH = Math.max(0, pt + ih - yC(p.reports));
        return (
          <g key={p.key}>
            <rect
              x={pl + bw * i + bw * 0.28}
              y={yC(p.reports)}
              width={bw * 0.44}
              height={barH}
              rx="3"
              fill={i === points.length - 1 ? primary : `${primary}55`}
            />
            {p.reports > 0 && (
              <text
                x={pl + bw * i + bw / 2}
                y={Math.max(12, yC(p.reports) - 5)}
                textAnchor="middle"
                fontSize="10"
                fill="#4A5A78"
              >
                {p.reports}
              </text>
            )}
            <text x={pl + bw * i + bw / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="#4A5A78">
              {p.label}
            </text>
          </g>
        );
      })}
      {rateCoords.length >= 2 && <polyline points={line} fill="none" stroke="#C26A0A" strokeWidth="2" />}
      {rateCoords.map((c, i) => (
        <g key={i}>
          <circle cx={c.x} cy={c.y} r="3.5" fill="#fff" stroke="#C26A0A" strokeWidth="2" />
          <text x={c.x} y={Math.max(12, c.y - 9)} textAnchor="middle" fontSize="10" fill="#C26A0A" fontWeight="600">
            {Math.round(c.rate * 100)}%
          </text>
        </g>
      ))}
    </svg>
  );
}

export function AdmDonut({
  segments,
  size = 156,
  thickness = 20,
  center,
  sub,
}: {
  segments: { value: number; color: string }[];
  size?: number;
  thickness?: number;
  center: string;
  sub: string;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const r = (size - thickness) / 2;
  const C = 2 * Math.PI * r;
  let acc = 0;

  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#EEF1F5" strokeWidth={thickness} />
        {total > 0 &&
          segments
            .filter((s) => s.value > 0)
            .map((s, i) => {
              const len = (s.value / total) * C;
              const el = (
                <circle
                  key={i}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={thickness}
                  strokeDasharray={`${len} ${C - len}`}
                  strokeDashoffset={-acc}
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                />
              );
              acc += len;
              return el;
            })}
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            fontSize: 24,
            fontWeight: 700,
            color: '#0F2E5F',
            fontFamily: 'var(--font-serif)',
            lineHeight: 1,
          }}
        >
          {center}
        </div>
        <div style={{ fontSize: 11, color: '#8B96A8', marginTop: 6 }}>{sub}</div>
      </div>
    </div>
  );
}

/** 关注比例越高颜色越偏红。 */
export function admHeatColor(flaggedRate: number | null) {
  if (flaggedRate === null) return { bg: '#F2F4F8', fg: '#6B7890' };
  if (flaggedRate >= 0.4) return { bg: '#FCEBEC', fg: '#C8161D' };
  if (flaggedRate >= 0.2) return { bg: '#FDF1E3', fg: '#C26A0A' };
  if (flaggedRate > 0) return { bg: '#FAF5DF', fg: '#9A7B0A' };
  return { bg: '#E5F5EE', fg: '#1F8F68' };
}
