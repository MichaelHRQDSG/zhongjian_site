'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { Icon } from '@/components/shared/data';
import { formatPdfReportNo } from '@/lib/download-report-pdf';
import { withEnterpriseQuery } from '@/lib/enterprise-context';
import {
  bandForScore,
  buildReportVisualModel,
  formatVisualScore,
  type ReportVisualModel,
  type VisualAssessmentInput,
  type VisualBand,
  type VisualMatch,
  type VisualQuadrant,
  type VisualResultInput,
  type VisualScore,
  type VisualTone,
} from '@/lib/report-visual-model';

const SERIF = '"Noto Serif SC", "Songti SC", serif';

export interface ReportScaleDefinition {
  id: string;
  name?: string;
  subtitle?: string;
  total?: number;
  items?: unknown[];
  reportIntro?: string;
  disclaimer?: string;
  report?: VisualAssessmentInput | null;
}

export interface SubmittedScaleReport {
  assessmentId?: string;
  publicId?: string;
  assessmentTitle?: string;
  assessmentSubtitle?: string;
  scoringType?: string;
  resultSummary?: string;
  result?: (VisualResultInput & {
    scoringVariant?: { id?: string; title?: string; description?: string } | null;
  }) | null;
  reportStructure?: VisualAssessmentInput | null;
  submittedAt?: string | null;
  completedAt?: string | null;
}

export interface OnboardingReportViewProps {
  report: SubmittedScaleReport | null;
  scale: ReportScaleDefinition | null;
  scales?: ReportScaleDefinition[];
  resultsByScale?: Record<string, SubmittedScaleReport | undefined>;
  completedCount?: number;
  totalEnterpriseScales?: number;
  primary: string;
  primaryDark: string;
  accent: string;
  warm: string;
  companyName?: string;
  siteName?: string;
  slug?: string;
  homeHref: string;
  hideConsultation?: boolean;
  hideLibrary?: boolean;
  submitError?: string;
  resultPageIndex?: number;
  resultPageTotal?: number;
  onSelectScale?: (scaleId: string) => void;
  onPrevResult?: () => void;
  onNextResult?: () => void;
  onDownload?: () => void;
  downloadState?: { busy: boolean; message: string; error: boolean };
  downloadScope?: 'all' | 'single';
  onBack?: () => void;
}

interface TonePalette {
  color: string;
  soft: string;
  border: string;
  text: string;
  label: string;
}

const ZJ_TONES: Record<Exclude<VisualTone, 'neutral'>, TonePalette> = {
  good: {
    color: '#1F9D73',
    soft: 'rgba(31, 157, 115, 0.12)',
    border: 'rgba(31, 157, 115, 0.28)',
    text: '#146C4E',
    label: '状态良好',
  },
  mild: {
    color: '#D89B1C',
    soft: 'rgba(216, 155, 28, 0.14)',
    border: 'rgba(216, 155, 28, 0.32)',
    text: '#8A5E08',
    label: '轻度关注',
  },
  moderate: {
    color: '#DF7332',
    soft: 'rgba(223, 115, 50, 0.14)',
    border: 'rgba(223, 115, 50, 0.32)',
    text: '#9E4614',
    label: '需要关注',
  },
  severe: {
    color: '#C8232C',
    soft: 'rgba(200, 35, 44, 0.12)',
    border: 'rgba(200, 35, 44, 0.30)',
    text: '#96151C',
    label: '重点关注',
  },
};

function toneStyle(tone: VisualTone | undefined, primary: string): TonePalette {
  if (tone && tone !== 'neutral' && ZJ_TONES[tone]) {
    return ZJ_TONES[tone];
  }
  return {
    color: primary,
    soft: `${primary}14`,
    border: `${primary}30`,
    text: primary,
    label: '测评结果',
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** 是否具备明确的量表分值上下界（避免未配置区间时把本次得分误标为“满分”）。 */
function hasExplicitBounds(item: VisualScore, preset: ReportVisualModel['preset']): boolean {
  return item.bands.length > 0 || item.markers.length > 0 || preset !== 'generic';
}

function bandRangeText(band: VisualBand): string {
  return band.min === band.max
    ? formatVisualScore(band.min)
    : `${formatVisualScore(band.min)}–${formatVisualScore(band.max)}`;
}

function bandSentence(item: VisualScore): string {
  const band = bandForScore(item.score, item.bands);
  if (!band || item.bands.length < 2) return '';
  return `当前处于「${band.level}」区间（${bandRangeText(band)} 分）`;
}

function bandSegments(item: VisualScore) {
  const span = item.max - item.min || 1;
  return item.bands.map((band, index) => {
    const next = item.bands[index + 1];
    const start = clamp01((band.min - item.min) / span);
    const end = Math.max(start, clamp01(((next ? next.min : item.max) - item.min) / span));
    return { band, start, end };
  });
}

/** 规范化匹配结果图片地址：剥离本机回环地址，改为走同源 /static 转发。 */
function normalizeReportImageUrl(source?: string | null): string {
  const value = String(source || '').trim();
  if (!value) return '';
  if (value.startsWith('data:')) return value;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(value)) {
    return value.replace(/^https?:\/\/[^/]+/i, '');
  }
  if (/^https?:\/\//i.test(value) || value.startsWith('/static/') || value.startsWith('/assets/')) {
    return value;
  }
  return '';
}

/** 解析报告真实提交时间，避免每次翻页或刷新都变成当前时间。 */
function formatReportTimestamp(completedAt?: string | null, submittedAt?: string | null): string {
  const raw = String(completedAt || submittedAt || '').trim();
  let date: Date | null = null;
  if (raw) {
    const normalized = /(?:z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : `${raw}Z`;
    const parsed = new Date(normalized);
    if (!Number.isNaN(parsed.getTime())) {
      date = parsed;
    }
  }
  const target = date || new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())} ${pad(target.getHours())}:${pad(target.getMinutes())}`;
}

function formatDisplayReportNo(publicId?: string): string {
  if (publicId && String(publicId).trim()) {
    return formatPdfReportNo(publicId);
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `RPT-${y}${m}${d}`;
}

interface SuggestionCardItem {
  icon: string;
  title: string;
  desc: string;
}

function buildDefaultSuggestionCards(hideConsultation: boolean): SuggestionCardItem[] {
  return [
    {
      icon: 'clock',
      title: '关注当下身心节奏',
      desc: '建议结合近期作息、工作负荷与情绪变化进行自我觉察，保持规律睡眠与适度运动。',
    },
    {
      icon: 'group',
      title: '主动建立支持连接',
      desc: hideConsultation
        ? '建议与信任的家人、朋友或团队伙伴保持坦诚沟通，在压力升高时及时分担与倾诉。'
        : '建议与信任的人保持沟通，或在需要时预约企业 EAP 心理咨询，扩展可求助的支持网络。',
    },
    {
      icon: 'sparkle',
      title: '给自己留出恢复空间',
      desc: '接纳阶段性的情绪波动，在忙碌的工作间隙安排简短的正念呼吸或放松练习。',
    },
  ];
}

/** 建议卡片：优先提取需要关注的维度 / 总分里配置的建议，不足 3 条时补充通用建议。 */
function buildSuggestionCards(model: ReportVisualModel | null, hideConsultation: boolean): SuggestionCardItem[] {
  const icons = ['clock', 'group', 'sparkle'];
  const cards: SuggestionCardItem[] = [];
  const push = (title: string, desc: string) => {
    const text = String(desc || '').trim();
    if (!text || cards.length >= 3 || cards.some((card) => card.desc === text)) return;
    cards.push({ icon: icons[cards.length] || 'sparkle', title, desc: text });
  };

  if (model) {
    const rank = (tone: VisualTone) => ({ severe: 3, moderate: 2, mild: 1, good: 0, neutral: 0 }[tone] || 0);
    const scored: VisualScore[] = [];
    if (model.hero) scored.push(model.hero);
    for (const group of model.groups) {
      for (const item of group.items) {
        scored.push(item);
        for (const child of item.children) scored.push(child);
      }
    }
    const ordered = [...scored].sort((a, b) => rank(b.tone) - rank(a.tone));
    for (const item of ordered) {
      for (const tip of item.suggestions) {
        push(item === model.hero ? '综合改善建议' : `关于「${item.title}」`, tip);
      }
    }
    if (model.match) {
      for (const tip of model.match.suggestions) {
        push(`关于「${model.match.title}」`, tip);
      }
    }
    const focus = ordered.find((item) => rank(item.tone) >= 2 && item !== model.hero);
    if (focus) {
      push(
        `重点关注 · ${focus.title}`,
        focus.description
          || (hideConsultation
            ? `本次测评中「${focus.title}」相对需要关注，建议近期留意压力源与作息节律，适时调整节奏。`
            : `本次测评中「${focus.title}」相对需要关注，建议近期留意作息与压力源，必要时使用企业 EAP 支持资源。`),
      );
    }
  }

  for (const card of buildDefaultSuggestionCards(hideConsultation)) {
    push(card.title, card.desc);
  }
  return cards.slice(0, 3);
}

/** 极坐标辅助（半圆仪表：从左 π 到右 0）。 */
function semiPolar(cx: number, cy: number, radius: number, ratio: number) {
  const angle = Math.PI - clamp01(ratio) * Math.PI;
  return {
    x: cx + radius * Math.cos(angle),
    y: cy - radius * Math.sin(angle),
  };
}

function semiArcPath(cx: number, cy: number, radius: number, from: number, to: number): string {
  const safeFrom = clamp01(from);
  const safeTo = Math.max(safeFrom, clamp01(to));
  if (safeTo - safeFrom <= 0.0005) return '';
  const start = semiPolar(cx, cy, radius, safeFrom);
  const end = semiPolar(cx, cy, radius, safeTo);
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 0 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/** 半圆分段仪表盘：外圈展示区间色阶，内圈展示当前得分弧线与指针。 */
const ZjScoreGauge: React.FC<{
  item: VisualScore;
  caption: string;
  knownBounds: boolean;
  primary: string;
}> = ({ item, caption, knownBounds, primary }) => {
  const width = 260;
  const height = 158;
  const cx = width / 2;
  const cy = 136;
  const outerR = 110;
  const innerR = 90;
  const tone = toneStyle(item.tone, primary);
  const segments = bandSegments(item);
  const activeBand = bandForScore(item.score, item.bands);
  const ratio = knownBounds ? clamp01(item.ratio) : 0.72;
  const pointer = semiPolar(cx, cy, innerR, ratio);
  const progressArc = semiArcPath(cx, cy, innerR, 0, Math.max(ratio, item.score > item.min ? 0.02 : 0));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${caption} ${formatVisualScore(item.score)}`}
        style={{ width: '100%', maxWidth: 260, height: 'auto', display: 'block', overflow: 'visible' }}
      >
        {segments.length > 1 ? (
          segments.map(({ band, start, end }) => {
            const path = semiArcPath(cx, cy, outerR, start + 0.005, Math.max(start + 0.006, end - 0.005));
            if (!path) return null;
            return (
              <path
                key={`${band.min}-${band.max}-${band.level}`}
                d={path}
                fill="none"
                stroke={toneStyle(band.tone, primary).color}
                strokeWidth={7}
                strokeOpacity={activeBand === band ? 0.95 : 0.28}
                strokeLinecap="butt"
              />
            );
          })
        ) : (
          <path d={semiArcPath(cx, cy, outerR, 0, 1)} fill="none" stroke="#E8ECF3" strokeWidth={6} />
        )}

        <path
          d={semiArcPath(cx, cy, innerR, 0, 1)}
          fill="none"
          stroke="#EEF1F6"
          strokeWidth={13}
          strokeLinecap="round"
        />
        {progressArc ? (
          <path
            d={progressArc}
            fill="none"
            stroke={tone.color}
            strokeWidth={13}
            strokeLinecap="round"
          />
        ) : null}
        <circle
          cx={pointer.x}
          cy={pointer.y}
          r={7.5}
          fill="#fff"
          stroke={tone.color}
          strokeWidth={3.5}
        />

        {knownBounds ? (
          <>
            <text x={cx - innerR} y={cy + 18} textAnchor="middle" fontSize="11" fill="#8B96A8">
              {formatVisualScore(item.min)}
            </text>
            <text x={cx + innerR} y={cy + 18} textAnchor="middle" fontSize="11" fill="#8B96A8">
              {formatVisualScore(item.max)}
            </text>
          </>
        ) : null}

        <text x={cx} y={cy - 54} textAnchor="middle" fontSize="12" fill="#6B7A90" fontWeight="500">
          {caption}
        </text>
        <text
          x={cx}
          y={cy - 14}
          textAnchor="middle"
          fontSize="38"
          fontWeight="700"
          fontFamily={SERIF}
          fill={tone.text}
        >
          {formatVisualScore(item.score)}
        </text>
        <text x={cx} y={cy + 5} textAnchor="middle" fontSize="11" fill="#8B96A8">
          {knownBounds
            ? (item.min > 0
                ? `分值范围 ${formatVisualScore(item.min)}–${formatVisualScore(item.max)}`
                : `满分 ${formatVisualScore(item.max)}`)
            : '本次计分结果'}
        </text>
      </svg>

      {item.level ? (
        <span
          style={{
            marginTop: 4,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '5px 14px',
            borderRadius: 999,
            fontSize: 13,
            fontWeight: 600,
            color: tone.text,
            background: tone.soft,
            border: `1px solid ${tone.border}`,
          }}
        >
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: tone.color }} />
          {item.level}
        </span>
      ) : null}
    </div>
  );
};

/** 条件组合判定总分徽章（无单一数值总分）。 */
const ZjConditionalEmblem: React.FC<{
  item: VisualScore;
  caption: string;
  primary: string;
}> = ({ item, caption, primary }) => {
  const tone = toneStyle(item.tone, primary);
  const levelText = item.level || '已完成判定';
  const fontSize = levelText.length > 6 ? 17 : levelText.length > 4 ? 20 : 24;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div
        style={{
          width: 156,
          height: 156,
          borderRadius: '50%',
          border: `3.5px solid ${tone.color}`,
          background: `radial-gradient(circle at 50% 35%, #fff 0%, ${tone.soft} 100%)`,
          boxShadow: `0 10px 26px -12px ${tone.color}`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
          textAlign: 'center',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ fontSize: 11, color: '#6B7A90', fontWeight: 500 }}>{caption}</div>
        <div
          style={{
            marginTop: 6,
            fontSize,
            fontWeight: 700,
            fontFamily: SERIF,
            color: tone.text,
            lineHeight: 1.3,
            wordBreak: 'break-word',
          }}
        >
          {levelText}
        </div>
        <div style={{ marginTop: 6, fontSize: 11, color: '#8B96A8' }}>多维条件组合判定</div>
      </div>
    </div>
  );
};

/** 横向区间刻度：分段色带 + 当前位置指针 + 参考界值 + 自适应区间标签条（窄屏/窄区间不重叠）。 */
const ZjBandScale: React.FC<{ item: VisualScore; primary: string; compact?: boolean }> = ({
  item,
  primary,
  compact = false,
}) => {
  const tone = toneStyle(item.tone, primary);
  const span = item.max - item.min || 1;
  const segments = bandSegments(item);
  const active = bandForScore(item.score, item.bands);
  const pointerPct = clamp01(item.ratio) * 100;
  // 存在过窄分段或分段超过 5 个时，底部用自适应胶囊图例代替绝对定位文字，防止窄屏重叠截断
  const hasNarrowSegment = segments.length > 5 || segments.some(({ start, end }) => end - start < 0.14);

  return (
    <div>
      <div style={{ position: 'relative', paddingTop: 14 }}>
        <div
          style={{
            position: 'relative',
            height: compact ? 9 : 11,
            borderRadius: 999,
            background: '#EEF1F6',
            overflow: 'hidden',
          }}
        >
          {segments.length > 1 ? (
            segments.map(({ band, start, end }, idx) => (
              <div
                key={`${band.min}-${band.max}-${idx}`}
                title={`${band.level}（${bandRangeText(band)} 分）`}
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${start * 100}%`,
                  width: `${Math.max(0, end - start) * 100}%`,
                  background: toneStyle(band.tone, primary).color,
                  opacity: band === active ? 0.95 : 0.26,
                  borderRight: idx < segments.length - 1 ? '2px solid #fff' : 'none',
                  boxSizing: 'border-box',
                }}
              />
            ))
          ) : (
            <div
              style={{
                width: `${item.score > item.min ? Math.max(pointerPct, 2.5) : 0}%`,
                height: '100%',
                background: tone.color,
                borderRadius: 999,
                transition: 'width .6s ease',
              }}
            />
          )}

          {item.markers.map((marker) => (
            <div
              key={marker.label}
              title={marker.label}
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                width: 2,
                left: `${clamp01((marker.value - item.min) / span) * 100}%`,
                background: '#0F2E5F',
                opacity: 0.65,
              }}
            />
          ))}
        </div>

        {/* 顶部定位三角指针（边缘留出 6px 防止贴边裁切） */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 2,
            left: `clamp(6px, ${pointerPct}%, calc(100% - 6px))`,
            transform: 'translateX(-50%)',
            width: 0,
            height: 0,
            borderLeft: '6px solid transparent',
            borderRight: '6px solid transparent',
            borderTop: `8px solid ${tone.color}`,
          }}
        />
      </div>

      {segments.length > 1 && !hasNarrowSegment ? (
        <div
          className="gxa-band-inline-labels"
          style={{ position: 'relative', height: 34, marginTop: 6, fontSize: 11, color: '#8B96A8' }}
        >
          {segments.map(({ band, start, end }, idx) => {
            const bandTone = toneStyle(band.tone, primary);
            const isActive = band === active;
            return (
              <div
                key={`${band.level}-${band.min}-${idx}`}
                title={`${band.level} ${bandRangeText(band)} 分`}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: `${start * 100}%`,
                  width: `${(end - start) * 100}%`,
                  textAlign: 'center',
                  overflow: 'hidden',
                  padding: '0 2px',
                  boxSizing: 'border-box',
                  color: isActive ? bandTone.text : '#8B96A8',
                  fontWeight: isActive ? 600 : 400,
                }}
              >
                <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {band.level}
                </div>
                <div style={{ whiteSpace: 'nowrap', fontSize: 10, opacity: 0.85 }}>
                  {bandRangeText(band)}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {segments.length > 1 ? (
        <div
          className={hasNarrowSegment ? 'gxa-band-chips gxa-band-chips--always' : 'gxa-band-chips gxa-band-chips--mobile'}
          style={{
            display: hasNarrowSegment ? 'flex' : undefined,
            flexWrap: 'wrap',
            gap: 6,
            marginTop: 8,
          }}
        >
          {item.bands.map((band, idx) => {
            const bandTone = toneStyle(band.tone, primary);
            const isActive = band === active;
            return (
              <span
                key={`${band.level}-${band.min}-${idx}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '2px 8px',
                  borderRadius: 4,
                  fontSize: 11,
                  lineHeight: 1.5,
                  background: isActive ? bandTone.soft : '#F6F8FB',
                  color: isActive ? bandTone.text : '#6B7A90',
                  border: `1px solid ${isActive ? bandTone.border : '#E8ECF3'}`,
                  fontWeight: isActive ? 600 : 400,
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: bandTone.color,
                    opacity: isActive ? 1 : 0.55,
                    flexShrink: 0,
                  }}
                />
                <span>{band.level}</span>
                <span style={{ opacity: 0.8 }}>{bandRangeText(band)}</span>
              </span>
            );
          })}
        </div>
      ) : (
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 11, color: '#8B96A8' }}>
          <span>{formatVisualScore(item.min)}</span>
          <span>{formatVisualScore(item.max)}</span>
        </div>
      )}

      {item.markers.length > 0 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11, color: '#6B7A90', marginTop: 6 }}>
          {item.markers.map((marker) => (
            <span
              key={marker.label}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '2px 8px',
                borderRadius: 4,
                background: '#F4F6FA',
              }}
            >
              <span style={{ width: 2, height: 10, background: '#0F2E5F', opacity: 0.65 }} />
              {marker.label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
};

const ZjSuggestionList: React.FC<{ items: string[]; primary: string }> = ({ items, primary }) =>
  items.length ? (
    <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {items.map((tip, index) => (
        <li
          key={`${index}-${tip}`}
          style={{ display: 'flex', gap: 10, fontSize: 13.5, color: '#4A5A78', lineHeight: 1.75, alignItems: 'flex-start' }}
        >
          <span
            style={{
              flexShrink: 0,
              width: 20,
              height: 20,
              marginTop: 2,
              borderRadius: '50%',
              background: `${primary}14`,
              color: primary,
              fontSize: 11,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {index + 1}
          </span>
          <span style={{ wordBreak: 'break-word', minWidth: 0 }}>{tip}</span>
        </li>
      ))}
    </ul>
  ) : null;

/** 总分 / 求和得分主卡片：左侧仪表或条件判定徽章，右侧区间刻度、解读与建议。 */
const ZjHeroScorePanel: React.FC<{
  item: VisualScore;
  title: string;
  eyebrow: string;
  caption: string;
  knownBounds: boolean;
  primary: string;
}> = ({ item, title, eyebrow, caption, knownBounds, primary }) => {
  const conditional = Boolean(item.conditional);
  const sentence = conditional ? '' : bandSentence(item);
  const showScaleBar = !conditional && (item.bands.length > 1 || item.markers.length > 0);
  const hasFooterText = Boolean(item.description || item.suggestions.length);

  return (
    <section
      className="gxa-hero-score-card"
      style={{
        background: '#fff',
        borderRadius: 10,
        padding: 0,
        marginTop: 24,
        border: '1px solid #E8ECF3',
        boxShadow: '0 4px 24px rgba(15, 46, 95, 0.05)',
        overflow: 'hidden',
      }}
    >
      <div
        className="gxa-hero-score-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 260px) minmax(0, 1fr)',
          gap: 28,
          padding: '28px 32px',
          alignItems: 'center',
        }}
      >
        {conditional ? (
          <ZjConditionalEmblem item={item} caption={caption} primary={primary} />
        ) : (
          <ZjScoreGauge item={item} caption={caption} knownBounds={knownBounds} primary={primary} />
        )}

        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: primary, letterSpacing: 0.8 }}>{eyebrow}</div>
          <h3
            style={{
              margin: '6px 0 0',
              fontSize: 20,
              fontWeight: 700,
              color: '#0F2E5F',
              fontFamily: SERIF,
              wordBreak: 'break-word',
            }}
          >
            {title}
          </h3>
          {sentence ? (
            <p style={{ margin: '6px 0 0', fontSize: 13.5, color: '#4A5A78', lineHeight: 1.6 }}>{sentence}</p>
          ) : null}

          {showScaleBar ? (
            <div style={{ marginTop: 18 }}>
              <ZjBandScale item={item} primary={primary} />
            </div>
          ) : null}

          {item.intro ? (
            <div
              style={{
                marginTop: 14,
                padding: '10px 14px',
                background: '#F7F9FC',
                border: '1px solid #E8ECF3',
                borderRadius: 6,
                fontSize: 12.5,
                color: '#4A5A78',
                lineHeight: 1.7,
                wordBreak: 'break-word',
              }}
            >
              {item.intro}
            </div>
          ) : null}
        </div>
      </div>

      {hasFooterText ? (
        <div
          className="gxa-hero-score-footer"
          style={{
            borderTop: '1px solid #EEF1F6',
            background: '#FCFBF9',
            padding: '22px 32px 26px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          {item.description ? (
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>结果解读</div>
              <p
                style={{
                  margin: '8px 0 0',
                  fontSize: 14,
                  color: '#3A4A68',
                  lineHeight: 1.85,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {item.description}
              </p>
            </div>
          ) : null}
          {item.suggestions.length > 0 ? (
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>行动建议</div>
              <ZjSuggestionList items={item.suggestions} primary={primary} />
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
};

/** 维度状态分布概览条：一眼看清各等级维度数量。 */
const ZjToneSummaryStrip: React.FC<{ items: VisualScore[]; primary: string }> = ({ items, primary }) => {
  if (items.length < 2) return null;
  const counts: Record<Exclude<VisualTone, 'neutral'>, number> = {
    good: 0,
    mild: 0,
    moderate: 0,
    severe: 0,
  };
  let neutralCount = 0;
  for (const item of items) {
    if (item.tone !== 'neutral' && counts[item.tone] !== undefined) {
      counts[item.tone] += 1;
    } else {
      neutralCount += 1;
    }
  }
  const order: Array<Exclude<VisualTone, 'neutral'>> = ['good', 'mild', 'moderate', 'severe'];
  const activeTones = order.filter((key) => counts[key] > 0);
  if (!activeTones.length && !neutralCount) return null;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '8px 12px',
        padding: '12px 16px',
        background: '#F8FAFD',
        border: '1px solid #E8ECF3',
        borderRadius: 8,
        marginBottom: 20,
      }}
    >
      <span style={{ fontSize: 12.5, color: '#4A5A78', fontWeight: 500 }}>
        共评估 <strong style={{ color: '#0F2E5F' }}>{items.length}</strong> 个核心维度
      </span>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {activeTones.map((key) => {
          const palette = ZJ_TONES[key];
          return (
            <span
              key={key}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '3px 10px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 600,
                background: palette.soft,
                color: palette.text,
                border: `1px solid ${palette.border}`,
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: palette.color }} />
              {palette.label} {counts[key]}
            </span>
          );
        })}
        {neutralCount > 0 ? (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '3px 10px',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 500,
              background: `${primary}10`,
              color: primary,
            }}
          >
            其他维度 {neutralCount}
          </span>
        ) : null}
      </div>
    </div>
  );
};

/**
 * 雷达图轴标签换行：
 * - 去掉「维度一：」等前缀；
 * - 组合量表（形如「母量表名 · 维度名」）优先完整保留维度名，避免母量表名过长把维度名截掉。
 */
function formatRadarAxisLines(label: string, maxChars = 6): string[] {
  const cleaned = String(label || '').replace(/^维度[一二三四五六七八九十\d]+[：:]\s*/, '').trim() || '维度';
  if (cleaned.includes(' · ')) {
    const [rawParent, ...rest] = cleaned.split(' · ');
    const dimName = rest.join(' · ').trim() || cleaned;
    const parentShort = rawParent.trim().length > maxChars
      ? `${rawParent.trim().slice(0, maxChars - 1)}…`
      : rawParent.trim();
    const dimLines: string[] = [];
    for (let i = 0; i < dimName.length; i += maxChars) {
      dimLines.push(dimName.slice(i, i + maxChars));
    }
    const cappedDim = dimLines.slice(0, 2);
    if (dimLines.length > 2 && cappedDim[1]) {
      cappedDim[1] = `${cappedDim[1].slice(0, Math.max(1, maxChars - 1))}…`;
    }
    return [parentShort, ...cappedDim];
  }
  const lines: string[] = [];
  for (let index = 0; index < cleaned.length; index += maxChars) {
    lines.push(cleaned.slice(index, index + maxChars));
  }
  if (lines.length > 3) {
    const sliced = lines.slice(0, 3);
    sliced[2] = `${sliced[2].slice(0, Math.max(1, maxChars - 1))}…`;
    return sliced;
  }
  return lines;
}

/** 交互式心理画像雷达图：支持悬停/点击联动，节点按维度状态着色，标签自适应左右对齐不裁切。 */
const InteractiveRadarChart: React.FC<{
  items: VisualScore[];
  primary: string;
  focusedId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  onJumpToDetail: (id: string) => void;
}> = ({ items, primary, focusedId, onHover, onSelect, onJumpToDetail }) => {
  const width = 460;
  const height = 390;
  const cx = width / 2;
  const cy = height / 2 + 4;
  const maxR = 112;
  const count = items.length;

  const nodes = useMemo(() => {
    return items.map((item, index) => {
      const angle = ((-90 + index * (360 / Math.max(count, 1))) * Math.PI) / 180;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const ratio = Math.max(0.06, clamp01(item.ratio));
      const vx = cx + ratio * maxR * cos;
      const vy = cy + ratio * maxR * sin;
      const ax = cx + maxR * cos;
      const ay = cy + maxR * sin;
      const labelRadius = maxR + (Math.abs(cos) > 0.45 ? 18 : 24);
      const lx = cx + labelRadius * cos;
      const ly = cy + labelRadius * sin;
      const anchor: 'start' | 'middle' | 'end' =
        cos > 0.28 ? 'start' : cos < -0.28 ? 'end' : 'middle';
      return {
        item,
        vx,
        vy,
        ax,
        ay,
        lx,
        ly,
        anchor,
        tone: toneStyle(item.tone, primary),
        lines: formatRadarAxisLines(item.label, count >= 9 ? 5 : 6),
      };
    });
  }, [count, cx, cy, items, primary]);

  const polygonPoints = nodes.map((n) => `${n.vx.toFixed(1)},${n.vy.toFixed(1)}`).join(' ');
  const focusedNode = nodes.find((n) => n.item.id === focusedId) || nodes[0] || null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div
        className="gxa-report-radar-inner"
        style={{
          display: 'flex',
          justifyContent: 'center',
          width: '100%',
          maxWidth: '100%',
          overflow: 'hidden',
        }}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="多维度心理画像雷达图"
          style={{ width: '100%', maxWidth: width, height: 'auto', display: 'block' }}
          onMouseLeave={() => onHover(null)}
        >
          {[1, 0.75, 0.5, 0.25].map((lv) => {
            const r = lv * maxR;
            const ringPts = nodes
              .map((_, index) => {
                const angle = ((-90 + index * (360 / Math.max(count, 1))) * Math.PI) / 180;
                return `${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`;
              })
              .join(' ');
            return (
              <polygon
                key={lv}
                points={ringPts}
                fill={lv === 1 ? '#FBFCFE' : 'none'}
                stroke={lv === 1 ? '#D8E0EC' : '#E8ECF3'}
                strokeWidth={lv === 1 ? 1 : 0.8}
                strokeDasharray={lv === 1 ? undefined : '3 3'}
              />
            );
          })}

          {nodes.map((node) => {
            const isFocused = focusedId === node.item.id;
            return (
              <line
                key={`axis-${node.item.id}`}
                x1={cx}
                y1={cy}
                x2={node.ax}
                y2={node.ay}
                stroke={isFocused ? primary : '#E3E8F0'}
                strokeWidth={isFocused ? 1.4 : 0.8}
                strokeOpacity={isFocused ? 0.65 : 1}
              />
            );
          })}

          {/* 轴刻度百分比轻提示 */}
          {[0.5, 1].map((lv) => (
            <text
              key={`tick-${lv}`}
              x={cx + 4}
              y={cy - lv * maxR + 10}
              fontSize="9.5"
              fill="#9AA5B8"
            >
              {Math.round(lv * 100)}%
            </text>
          ))}

          <polygon
            points={polygonPoints}
            fill={primary}
            fillOpacity={0.18}
            stroke={primary}
            strokeWidth={2.2}
            strokeLinejoin="round"
          />

          {nodes.map((node) => {
            const isFocused = focusedId === node.item.id;
            const lineH = 14;
            const startDy = -((node.lines.length - 1) * lineH) / 2;
            return (
              <g
                key={node.item.id}
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => onHover(node.item.id)}
                onClick={() => onSelect(node.item.id)}
              >
                {isFocused ? (
                  <circle cx={node.vx} cy={node.vy} r={10} fill={node.tone.color} opacity={0.2} />
                ) : null}
                <circle
                  cx={node.vx}
                  cy={node.vy}
                  r={isFocused ? 5.2 : 4.2}
                  fill={node.tone.color}
                  stroke="#fff"
                  strokeWidth={2}
                />
                <circle cx={node.vx} cy={node.vy} r={14} fill="transparent" />
                <text
                  x={node.lx}
                  y={node.ly}
                  textAnchor={node.anchor}
                  dominantBaseline="middle"
                  fontSize={count >= 9 ? '11.5' : '12'}
                  fontWeight={isFocused ? '700' : '600'}
                  fill={isFocused ? primary : '#1A2846'}
                >
                  {node.lines.map((line, li) => (
                    <tspan key={`${node.item.id}-${li}`} x={node.lx} dy={li === 0 ? startDy : lineH}>
                      {line}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {focusedNode ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            padding: '10px 14px',
            borderRadius: 8,
            background: '#F7F9FC',
            border: '1px solid #E6ECF5',
            fontSize: 12.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: focusedNode.tone.color, flexShrink: 0 }} />
            <strong style={{ color: '#0F2E5F', wordBreak: 'break-word' }}>{focusedNode.item.label}</strong>
            <span style={{ color: '#4A5A78' }}>
              <b style={{ color: focusedNode.tone.text, fontFamily: SERIF, fontSize: 15 }}>
                {formatVisualScore(focusedNode.item.score)}
              </b>
              {' / '}
              {formatVisualScore(focusedNode.item.max)}
            </span>
            {focusedNode.item.level ? (
              <span
                style={{
                  padding: '1px 8px',
                  borderRadius: 999,
                  fontSize: 11,
                  fontWeight: 600,
                  color: focusedNode.tone.text,
                  background: focusedNode.tone.soft,
                }}
              >
                {focusedNode.item.level}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => onJumpToDetail(focusedNode.item.id)}
            style={{
              background: 'transparent',
              border: 'none',
              padding: 0,
              color: primary,
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            查看解读 ↓
          </button>
        </div>
      ) : null}
    </div>
  );
};

/** 维度横向条形对比列表：与雷达图悬停联动，点击平滑滚动到下方维度详解。 */
const ZjBars: React.FC<{
  items: VisualScore[];
  primary: string;
  preset: ReportVisualModel['preset'];
  focusedId?: string | null;
  onHover?: (id: string | null) => void;
  onJumpToDetail: (id: string) => void;
}> = ({ items, primary, preset, focusedId, onHover, onJumpToDetail }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
    {items.map((item) => {
      const tone = toneStyle(item.tone, primary);
      const span = item.max - item.min || 1;
      const knownBounds = hasExplicitBounds(item, preset);
      const fillPct = item.score > item.min ? Math.max(clamp01(item.ratio) * 100, 2.5) : 0;
      const isFocused = focusedId === item.id;
      return (
        <button
          key={item.id}
          type="button"
          onMouseEnter={() => onHover?.(item.id)}
          onMouseLeave={() => onHover?.(null)}
          onClick={() => onJumpToDetail(item.id)}
          style={{
            textAlign: 'left',
            background: isFocused ? '#F6F9FE' : 'transparent',
            border: `1px solid ${isFocused ? `${primary}35` : 'transparent'}`,
            borderRadius: 8,
            padding: '8px 10px',
            cursor: 'pointer',
            transition: 'background .18s, border-color .18s',
            width: '100%',
            boxSizing: 'border-box',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: 10,
              marginBottom: 6,
              flexWrap: 'wrap',
            }}
          >
            <span
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: isFocused ? primary : '#0F2E5F',
                minWidth: 0,
                flex: '1 1 140px',
                wordBreak: 'break-word',
                lineHeight: 1.45,
              }}
            >
              {item.label}
            </span>
            <span style={{ flexShrink: 0, fontSize: 12, color: '#8B96A8', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span>
                <b style={{ fontSize: 16, color: tone.text, fontFamily: SERIF }}>
                  {formatVisualScore(item.score)}
                </b>
                {knownBounds ? ` / ${formatVisualScore(item.max)}` : ''}
              </span>
              {item.level ? (
                <span
                  style={{
                    color: tone.text,
                    background: tone.soft,
                    border: `1px solid ${tone.border}`,
                    padding: '1px 7px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                >
                  {item.level}
                </span>
              ) : null}
            </span>
          </div>
          <div style={{ position: 'relative', height: 8, borderRadius: 999, background: '#EEF1F6', overflow: 'hidden' }}>
            <div
              style={{
                width: `${knownBounds ? fillPct : 65}%`,
                height: '100%',
                background: tone.color,
                borderRadius: 999,
                transition: 'width .6s ease',
              }}
            />
            {item.markers.map((marker) => (
              <div
                key={marker.label}
                title={marker.label}
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  width: 2,
                  left: `${clamp01((marker.value - item.min) / span) * 100}%`,
                  background: '#0F2E5F',
                  opacity: 0.65,
                }}
              />
            ))}
          </div>
          {item.markers.length > 0 ? (
            <div style={{ marginTop: 4, fontSize: 11, color: '#8B96A8' }}>
              {item.markers.map((m) => m.label).join(' · ')}
            </div>
          ) : null}
        </button>
      );
    })}
  </div>
);

/** 二维象限（PBI 父母教养方式：关爱 × 控制），高亮命中的教养类型区域并避免界值线与文字重叠。 */
const ZjQuadrant: React.FC<{ quadrant: VisualQuadrant; primary: string }> = ({ quadrant, primary }) => {
  const size = 276;
  const pad = 38;
  const plot = size - pad * 2;
  const xSpan = quadrant.x.max - quadrant.x.min || 1;
  const ySpan = quadrant.y.max - quadrant.y.min || 1;
  const xAt = (value: number) => pad + clamp01((value - quadrant.x.min) / xSpan) * plot;
  const yAt = (value: number) => size - pad - clamp01((value - quadrant.y.min) / ySpan) * plot;
  const point = { x: xAt(quadrant.x.score), y: yAt(quadrant.y.score) };
  const midX = pad + plot / 2;
  const midY = pad + plot / 2;

  const quadrantsMeta = [
    { key: 'lowHigh', text: quadrant.cells.lowHigh, rx: pad, ry: pad, lx: pad + 10, ly: pad + 20, anchor: 'start' as const },
    { key: 'highHigh', text: quadrant.cells.highHigh, rx: midX, ry: pad, lx: size - pad - 10, ly: pad + 20, anchor: 'end' as const },
    { key: 'lowLow', text: quadrant.cells.lowLow, rx: pad, ry: midY, lx: pad + 10, ly: size - pad - 12, anchor: 'start' as const },
    { key: 'highLow', text: quadrant.cells.highLow, rx: midX, ry: midY, lx: size - pad - 10, ly: size - pad - 12, anchor: 'end' as const },
  ];

  return (
    <div
      className="gxa-report-panel"
      style={{
        background: '#fff',
        borderRadius: 10,
        padding: 24,
        border: '1px solid #E8ECF3',
        boxShadow: '0 4px 24px rgba(15, 46, 95, 0.05)',
        minWidth: 0,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>
          {quadrant.title}
        </h3>
        <span
          style={{
            fontSize: 12.5,
            fontWeight: 600,
            color: primary,
            background: `${primary}14`,
            border: `1px solid ${primary}30`,
            padding: '3px 12px',
            borderRadius: 999,
          }}
        >
          {quadrant.result}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${size} ${size}`}
        style={{ width: '100%', maxWidth: 296, height: 'auto', display: 'block', margin: '14px auto 0' }}
        role="img"
        aria-label={`${quadrant.title}：${quadrant.result}`}
      >
        <rect x={pad} y={pad} width={plot} height={plot} rx={10} fill="#FBFAF7" stroke="#E2E7F0" />
        {quadrantsMeta.map((cell) =>
          cell.text === quadrant.result ? (
            <rect
              key={`bg-${cell.key}`}
              x={cell.rx}
              y={cell.ry}
              width={plot / 2}
              height={plot / 2}
              fill={primary}
              opacity={0.07}
            />
          ) : null,
        )}

        <line
          x1={xAt(quadrant.x.high)}
          x2={xAt(quadrant.x.high)}
          y1={pad}
          y2={size - pad}
          stroke={primary}
          strokeOpacity={0.5}
          strokeDasharray="4 4"
        />
        <line
          x1={pad}
          x2={size - pad}
          y1={yAt(quadrant.y.high)}
          y2={yAt(quadrant.y.high)}
          stroke={primary}
          strokeOpacity={0.5}
          strokeDasharray="4 4"
        />
        <line
          x1={xAt(quadrant.x.low)}
          x2={xAt(quadrant.x.low)}
          y1={pad}
          y2={size - pad}
          stroke="#8B96A8"
          strokeOpacity={0.45}
          strokeDasharray="2 4"
        />
        <line
          x1={pad}
          x2={size - pad}
          y1={yAt(quadrant.y.low)}
          y2={yAt(quadrant.y.low)}
          stroke="#8B96A8"
          strokeOpacity={0.45}
          strokeDasharray="2 4"
        />

        {quadrantsMeta.map((cell) => {
          const isCurrent = cell.text === quadrant.result;
          const pillW = 50;
          const pillX = cell.anchor === 'start' ? cell.lx - 4 : cell.lx - pillW + 4;
          return (
            <g key={cell.key}>
              <rect
                x={pillX}
                y={cell.ly - 13}
                width={pillW}
                height={18}
                rx={4}
                fill={isCurrent ? primary : 'rgba(255,255,255,0.88)'}
              />
              <text
                x={pillX + pillW / 2}
                y={cell.ly - 1}
                textAnchor="middle"
                fontSize="11.5"
                fontWeight={isCurrent ? 700 : 500}
                fill={isCurrent ? '#fff' : '#6B7A90'}
              >
                {cell.text}
              </text>
            </g>
          );
        })}

        <circle cx={point.x} cy={point.y} r="14" fill={primary} opacity="0.16" />
        <circle cx={point.x} cy={point.y} r="6.5" fill={primary} stroke="#fff" strokeWidth="2.5" />

        <text x={size / 2} y={size - 10} textAnchor="middle" fontSize="11.5" fill="#4A5A78" fontWeight="500">
          {quadrant.x.label} {formatVisualScore(quadrant.x.score)} / {quadrant.x.max} →
        </text>
        <text
          x={14}
          y={size / 2}
          textAnchor="middle"
          fontSize="11.5"
          fill="#4A5A78"
          fontWeight="500"
          transform={`rotate(-90 14 ${size / 2})`}
        >
          {quadrant.y.label} {formatVisualScore(quadrant.y.score)} / {quadrant.y.max} →
        </text>
      </svg>

      <div
        style={{
          marginTop: 10,
          display: 'flex',
          justifyContent: 'center',
          flexWrap: 'wrap',
          gap: '4px 14px',
          fontSize: 11,
          color: '#8B96A8',
        }}
      >
        <span>虚线：高分参考界值（{quadrant.x.high} / {quadrant.y.high}）</span>
        <span>点线：低分参考界值（{quadrant.x.low} / {quadrant.y.low}）</span>
      </div>
    </div>
  );
};

/** AAS 依恋类型：亲近与依赖 × 关系焦虑 的 2×2 坐标示意。 */
const ZjMatchMap: React.FC<{ map: NonNullable<VisualMatch['map']>; primary: string }> = ({ map, primary }) => {
  const ordered = [...map.cells].sort((a, b) => b.row - a.row || a.column - b.column);
  return (
    <section
      className="gxa-report-panel"
      style={{
        background: '#fff',
        borderRadius: 10,
        padding: 32,
        marginTop: 24,
        border: '1px solid #E8ECF3',
        boxShadow: '0 4px 24px rgba(15, 46, 95, 0.05)',
      }}
    >
      <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>类型坐标定位</h3>
      <p style={{ fontSize: 13, color: '#4A5A78', margin: '6px 0 20px' }}>
        横向代表「{map.xLabel}」，纵向代表「{map.yLabel}」
      </p>

      <div style={{ display: 'flex', gap: 12, maxWidth: 560, margin: '0 auto', alignItems: 'stretch' }}>
        <div
          style={{
            writingMode: 'vertical-rl',
            transform: 'rotate(180deg)',
            fontSize: 11.5,
            fontWeight: 500,
            color: '#6B7A90',
            textAlign: 'center',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '6px 2px',
            background: '#F7F9FC',
            borderRadius: 6,
          }}
        >
          {map.yLabel}：低 → 高
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {ordered.map((cell) => {
              const coordNote = `${map.xLabel}${cell.column === 1 ? '较高' : '较低'} · ${map.yLabel}${cell.row === 1 ? '较高' : '较低'}`;
              return (
                <div
                  key={cell.id}
                  style={{
                    minHeight: 96,
                    padding: '14px 12px',
                    borderRadius: 8,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    textAlign: 'center',
                    border: `1.5px solid ${cell.active ? primary : '#E6ECF5'}`,
                    background: cell.active ? `${primary}10` : '#FBFAF7',
                    boxShadow: cell.active ? `0 8px 20px -12px ${primary}` : 'none',
                    boxSizing: 'border-box',
                  }}
                >
                  <span
                    style={{
                      fontSize: 16,
                      fontFamily: SERIF,
                      fontWeight: cell.active ? 700 : 600,
                      color: cell.active ? primary : '#4A5A78',
                    }}
                  >
                    {cell.title}
                  </span>
                  <span style={{ marginTop: 4, fontSize: 11, color: '#8B96A8' }}>{coordNote}</span>
                  {cell.active ? (
                    <span
                      style={{
                        marginTop: 8,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 11,
                        fontWeight: 600,
                        color: '#fff',
                        background: primary,
                        padding: '2px 10px',
                        borderRadius: 999,
                      }}
                    >
                      <Icon name="check" size={11} color="#fff" stroke={2.5} />
                      你的类型
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
          <div
            style={{
              marginTop: 10,
              padding: '5px 10px',
              background: '#F7F9FC',
              borderRadius: 6,
              textAlign: 'center',
              fontSize: 11.5,
              fontWeight: 500,
              color: '#6B7A90',
            }}
          >
            {map.xLabel}：低 → 高
          </div>
        </div>
      </div>
    </section>
  );
};

/** 维度详情卡片：支持子维度嵌套、组合量表母量表总分高亮、锚点跳转聚焦高亮。 */
const ZjDimensionCard: React.FC<{
  item: VisualScore;
  primary: string;
  preset: ReportVisualModel['preset'];
  highlightedId: string | null;
  depth?: number;
}> = ({ item, primary, preset, highlightedId, depth = 0 }) => {
  const tone = toneStyle(item.tone, primary);
  const sentence = bandSentence(item);
  const isParentTotal = depth === 0 && item.id.endsWith('-total');
  const isHighlighted = highlightedId === item.id;
  const knownBounds = hasExplicitBounds(item, preset);

  return (
    <article
      id={`zj-dim-${item.id}`}
      style={{
        padding: depth > 0 ? '14px 16px' : '20px 22px',
        background: isHighlighted ? '#F6F9FE' : isParentTotal ? '#FCFBF8' : depth > 0 ? '#F9FAFC' : '#fff',
        border: `1px solid ${isHighlighted ? primary : isParentTotal ? `${primary}35` : '#E8ECF3'}`,
        borderLeft: `3.5px solid ${tone.color}`,
        borderRadius: 8,
        marginTop: depth > 0 ? 12 : 0,
        scrollMarginTop: 96,
        boxShadow: isHighlighted ? `0 0 0 3px ${primary}1A` : 'none',
        transition: 'box-shadow .25s, border-color .25s, background .25s',
      }}
    >
      <div
        className="gxa-report-dim-row"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14 }}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          {depth > 0 ? (
            <div style={{ fontSize: 11, color: '#8B96A8', marginBottom: 3, fontWeight: 500 }}>子维度</div>
          ) : null}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h4
              style={{
                margin: 0,
                fontSize: depth > 0 ? 15 : 17,
                fontWeight: 700,
                color: '#0F2E5F',
                fontFamily: SERIF,
                wordBreak: 'break-word',
              }}
            >
              {item.title}
            </h4>
            {isParentTotal ? (
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: primary,
                  background: `${primary}12`,
                  padding: '2px 8px',
                  borderRadius: 4,
                }}
              >
                量表总分
              </span>
            ) : null}
            {item.level ? (
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: tone.text,
                  background: tone.soft,
                  border: `1px solid ${tone.border}`,
                  padding: '2px 9px',
                  borderRadius: 999,
                }}
              >
                {item.level}
              </span>
            ) : null}
          </div>
          {sentence ? <div style={{ fontSize: 12, color: '#6B7A90', marginTop: 5 }}>{sentence}</div> : null}
        </div>

        <div style={{ textAlign: 'right', flexShrink: 0, whiteSpace: 'nowrap' }}>
          <span style={{ fontSize: depth > 0 ? 20 : 24, fontWeight: 700, color: tone.text, fontFamily: SERIF }}>
            {formatVisualScore(item.score)}
          </span>
          {knownBounds ? (
            <span style={{ fontSize: 12, color: '#8B96A8' }}> / {formatVisualScore(item.max)}</span>
          ) : null}
        </div>
      </div>

      {knownBounds ? (
        <div style={{ marginTop: 12 }}>
          <ZjBandScale item={item} primary={primary} compact={depth > 0} />
        </div>
      ) : null}

      {item.intro ? (
        <div
          style={{
            marginTop: 12,
            padding: '10px 12px',
            background: '#F5F7FA',
            borderRadius: 6,
            fontSize: 12.5,
            color: '#4A5A78',
            lineHeight: 1.7,
            wordBreak: 'break-word',
          }}
        >
          {item.intro}
        </div>
      ) : null}

      {item.description ? (
        <p
          style={{
            margin: '12px 0 0',
            fontSize: 13.5,
            color: '#3A4A68',
            lineHeight: 1.82,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {item.description}
        </p>
      ) : null}

      <ZjSuggestionList items={item.suggestions} primary={primary} />

      {item.children.length > 0 ? (
        <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px dashed #E6EAF0' }}>
          {item.children.map((child) => (
            <ZjDimensionCard
              key={child.id}
              item={child}
              primary={primary}
              preset={preset}
              highlightedId={highlightedId}
              depth={depth + 1}
            />
          ))}
        </div>
      ) : null}
    </article>
  );
};

/** 多量表快速切换器：展示每张量表的企业定制名与结果等级胶囊，支持一键直达与前后翻页。 */
const MultiScaleSwitcher: React.FC<{
  scales: ReportScaleDefinition[];
  resultsByScale?: Record<string, SubmittedScaleReport | undefined>;
  activeIndex: number;
  primary: string;
  onSelectScale?: (scaleId: string) => void;
  onPrevResult?: () => void;
  onNextResult?: () => void;
}> = ({ scales, resultsByScale = {}, activeIndex, primary, onSelectScale, onPrevResult, onNextResult }) => {
  const summaries = useMemo(() => {
    return scales.map((item) => {
      const rep = resultsByScale[item.id];
      const res = rep?.result && typeof rep.result === 'object' ? rep.result : null;
      const struct = rep?.reportStructure || item.report || {};
      const m = res ? buildReportVisualModel(struct, res) : null;
      let badgeText = '';
      let badgeTone: VisualTone = 'neutral';
      if (m?.kind === 'match' && m.match) {
        badgeText = m.match.title;
      } else if (m?.hero?.level) {
        badgeText = m.hero.level;
        badgeTone = m.hero.tone;
      } else if (m) {
        const dims = m.groups.flatMap((g) => g.items);
        const concern = dims.filter((d) => d.tone === 'moderate' || d.tone === 'severe').length;
        if (dims.length) {
          badgeText = concern > 0 ? `${concern}项关注` : '整体平稳';
          badgeTone = concern > 0 ? 'moderate' : 'good';
        }
      }
      return { id: item.id, name: item.name || rep?.assessmentTitle || item.id, badgeText, badgeTone };
    });
  }, [resultsByScale, scales]);

  return (
    <nav
      aria-label="多量表结果切换"
      className="gxa-report-switcher"
      style={{
        marginBottom: 18,
        padding: '16px 18px',
        borderRadius: 10,
        background: '#fff',
        border: '1px solid #E8ECF3',
        boxShadow: '0 2px 16px rgba(15, 46, 95, 0.04)',
      }}
    >
      <div
        className="gxa-report-pager"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div className="gxa-report-pager-name" style={{ fontSize: 13.5, color: '#0F2E5F', fontWeight: 600 }}>
          <span>企业测评报告总览</span>
          <span style={{ marginLeft: 8, fontSize: 12.5, fontWeight: 500, color: '#6B7A90' }}>
            当前第 {activeIndex + 1} / {scales.length} 份
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="gxa-report-pager-btn"
            onClick={onPrevResult}
            disabled={activeIndex <= 0 || typeof onPrevResult !== 'function'}
            style={{
              background: activeIndex <= 0 ? '#F5F7FA' : '#fff',
              color: activeIndex <= 0 ? '#A0AAB8' : '#0F2E5F',
              border: '1px solid #E0E4EC',
              padding: '7px 14px',
              borderRadius: 6,
              fontSize: 13,
              cursor: activeIndex <= 0 ? 'not-allowed' : 'pointer',
            }}
          >
            ← 上一份
          </button>
          <button
            type="button"
            className="gxa-report-pager-btn"
            onClick={onNextResult}
            disabled={activeIndex >= scales.length - 1 || typeof onNextResult !== 'function'}
            style={{
              background: activeIndex >= scales.length - 1 ? '#F5F7FA' : '#fff',
              color: activeIndex >= scales.length - 1 ? '#A0AAB8' : '#0F2E5F',
              border: '1px solid #E0E4EC',
              padding: '7px 14px',
              borderRadius: 6,
              fontSize: 13,
              cursor: activeIndex >= scales.length - 1 ? 'not-allowed' : 'pointer',
            }}
          >
            下一份 →
          </button>
        </div>
      </div>

      {typeof onSelectScale === 'function' ? (
        <div
          className="gxa-report-tabs"
          style={{
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            marginTop: 12,
            paddingTop: 12,
            borderTop: '1px solid #EEF1F6',
          }}
        >
          {summaries.map((item, idx) => {
            const active = idx === activeIndex;
            const palette = toneStyle(item.badgeTone, primary);
            return (
              <button
                key={item.id || idx}
                type="button"
                onClick={() => onSelectScale(item.id)}
                aria-current={active ? 'page' : undefined}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: active ? `1.5px solid ${primary}` : '1px solid #E5E9F2',
                  background: active ? `${primary}0D` : '#FAFBFD',
                  color: active ? '#0F2E5F' : '#4A5A78',
                  fontSize: 13,
                  fontWeight: active ? 600 : 500,
                  cursor: 'pointer',
                  maxWidth: '100%',
                  textAlign: 'left',
                  transition: 'all .18s',
                }}
              >
                <span
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: '50%',
                    background: active ? primary : '#E8ECF3',
                    color: active ? '#fff' : '#4A5A78',
                    fontSize: 11,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {idx + 1}
                </span>
                <span
                  style={{
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    maxWidth: 200,
                  }}
                >
                  {item.name}
                </span>
                {item.badgeText ? (
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      padding: '1px 7px',
                      borderRadius: 999,
                      background: palette.soft,
                      color: palette.text,
                      flexShrink: 0,
                      maxWidth: 96,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.badgeText}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </nav>
  );
};

export const OnboardingReportView: React.FC<OnboardingReportViewProps> = ({
  report,
  scale,
  scales = [],
  resultsByScale,
  completedCount = 1,
  totalEnterpriseScales = 1,
  primary,
  primaryDark,
  warm,
  companyName,
  siteName = '心安 EAP',
  slug,
  homeHref,
  hideConsultation = false,
  hideLibrary = false,
  submitError,
  resultPageIndex = 0,
  resultPageTotal = 1,
  onSelectScale,
  onPrevResult,
  onNextResult,
  onDownload,
  downloadState = { busy: false, message: '', error: false },
  downloadScope = 'single',
  onBack,
}) => {
  const result = report?.result && typeof report.result === 'object' ? report.result : null;
  const structure = report?.reportStructure || scale?.report || null;
  const model = useMemo(
    () => (result ? buildReportVisualModel(structure || {}, result) : null),
    [result, structure],
  );

  const [focusedDimId, setFocusedDimId] = useState<string | null>(null);
  const [highlightedDimId, setHighlightedDimId] = useState<string | null>(null);
  const [dimFilter, setDimFilter] = useState<'all' | 'concern'>('all');
  const [matchImgFailed, setMatchImgFailed] = useState(false);

  const matchImage = normalizeReportImageUrl(model?.match?.image);
  useEffect(() => {
    setMatchImgFailed(false);
    setFocusedDimId(null);
    setHighlightedDimId(null);
    setDimFilter('all');
  }, [scale?.id, report?.publicId, matchImage]);

  const jumpToDimensionDetail = useCallback((dimId: string) => {
    setDimFilter('all');
    setFocusedDimId(dimId);
    setHighlightedDimId(dimId);
    window.requestAnimationFrame(() => {
      const target = document.getElementById(`zj-dim-${dimId}`);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    window.setTimeout(() => {
      setHighlightedDimId((current) => (current === dimId ? null : current));
    }, 2200);
  }, []);

  const isMatch = model?.kind === 'match';
  const match = model?.match || null;
  const hero = model?.hero || null;
  const topItems = useMemo(() => (model ? model.groups.flatMap((group) => group.items) : []), [model]);
  const concernItems = useMemo(
    () => topItems.filter((item) => item.tone === 'moderate' || item.tone === 'severe'),
    [topItems],
  );
  const concernCount = concernItems.length;
  const healthyCount = Math.max(0, topItems.length - concernCount);

  // 企业定制量表名（scale.name）优先于后端报告快照里的原始量表名
  const scaleTitle = scale?.name || report?.assessmentTitle || '你的心理测评报告';
  const scaleSubtitle = scale?.subtitle || report?.assessmentSubtitle || '';
  const currentQuestionCount = Array.isArray(scale?.items) && scale.items.length > 0
    ? scale.items.length
    : Number(scale?.total) || 0;
  const reportNo = formatDisplayReportNo(report?.publicId);
  const reportTime = formatReportTimestamp(report?.completedAt, report?.submittedAt);
  const reportIntro = String(scale?.reportIntro || '').trim();
  const summaryText = model ? model.summary : String(report?.resultSummary || '').trim();
  const scoringVariantTitle = String(result?.scoringVariant?.title || '').trim();

  // 顶部横幅右侧圆环：有总分画总分环；无总分的多维量表画「平稳维度占比环」，不再显示令人困惑的“0”
  const heroKnownBounds = hero ? hasExplicitBounds(hero, model?.preset || 'generic') : false;
  let bannerRing: {
    conditional?: boolean;
    progress: number;
    value: string;
    caption: string;
    sub: string;
    level: string;
  } | null = null;

  if (hero) {
    if (hero.conditional) {
      bannerRing = {
        conditional: true,
        progress: 100,
        value: hero.level || '—',
        caption: hero.title || '综合判定',
        sub: '条件组合判定',
        level: hero.level || '—',
      };
    } else {
      bannerRing = {
        progress: heroKnownBounds ? hero.ratio * 100 : 75,
        value: formatVisualScore(hero.score),
        caption: model?.kind === 'score' ? '量表得分' : (hero.title || '综合总分'),
        sub: heroKnownBounds
          ? (hero.min > 0
              ? `范围 ${formatVisualScore(hero.min)}–${formatVisualScore(hero.max)}`
              : `满分 ${formatVisualScore(hero.max)}`)
          : '本次计分',
        level: hero.level || '已完成',
      };
    }
  } else if (topItems.length > 0) {
    bannerRing = {
      progress: (healthyCount / topItems.length) * 100,
      value: `${healthyCount}/${topItems.length}`,
      caption: '平稳维度',
      sub: concernCount > 0 ? `${concernCount} 项建议关注` : '全部维度表现平稳',
      level: concernCount > 0 ? '建议关注' : '整体平稳',
    };
  }

  const radarItems = model?.overview === 'radar' ? model.radar : [];
  const barItems = model?.overview === 'bars' ? model.bars : [];
  const suggestions = useMemo(
    () => buildSuggestionCards(model, hideConsultation),
    [hideConsultation, model],
  );
  const showResultPager =
    resultPageTotal > 1 &&
    (typeof onPrevResult === 'function' || typeof onNextResult === 'function' || typeof onSelectScale === 'function');
  const showMatchCover = Boolean(isMatch && matchImage && !matchImgFailed);
  const showSupportLinks = Boolean(slug) && (!hideLibrary || !hideConsultation);

  const filteredGroups = useMemo(() => {
    if (!model) return [];
    if (dimFilter !== 'concern' || concernCount === 0) return model.groups;
    return model.groups
      .map((group) => ({
        ...group,
        items: group.items.filter(
          (item) =>
            item.tone === 'moderate' ||
            item.tone === 'severe' ||
            item.children.some((c) => c.tone === 'moderate' || c.tone === 'severe'),
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [concernCount, dimFilter, model]);

  return (
    <div
      className="gxa-report-page"
      style={{ maxWidth: 1080, margin: '0 auto', width: '100%', boxSizing: 'border-box', overflowX: 'hidden' }}
    >
      {submitError ? (
        <div
          className="gxa-report-alert"
          style={{
            marginBottom: 16,
            padding: '14px 18px',
            background: '#FFF6F4',
            border: '1px solid #F3C6C2',
            borderRadius: 8,
            color: '#8A2F2A',
            fontSize: 13,
            lineHeight: 1.7,
            wordBreak: 'break-word',
          }}
        >
          真实答卷未能完整保存到服务器（{submitError}）。若下方有结果，仍来自本次计分返回。
        </div>
      ) : null}

      {showResultPager && scales.length > 1 ? (
        <MultiScaleSwitcher
          scales={scales}
          resultsByScale={resultsByScale}
          activeIndex={resultPageIndex}
          primary={primary}
          onSelectScale={onSelectScale}
          onPrevResult={onPrevResult}
          onNextResult={onNextResult}
        />
      ) : null}

      {/* 报告主抬头横幅 */}
      <div
        className="gxa-report-banner"
        style={{
          background: `linear-gradient(135deg, ${primary} 0%, ${primaryDark} 100%)`,
          borderRadius: 12,
          padding: '40px 44px',
          color: '#fff',
          position: 'relative',
          overflow: 'hidden',
          boxShadow: `0 16px 38px -18px ${primaryDark}`,
        }}
      >
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: -80,
            right: -80,
            width: 300,
            height: 300,
            borderRadius: '50%',
            background: 'rgba(255,255,255,.05)',
          }}
        />
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: -120,
            right: -120,
            width: 400,
            height: 400,
            borderRadius: '50%',
            border: '1px solid rgba(255,255,255,.08)',
          }}
        />

        <div
          className="gxa-report-hero"
          style={{
            position: 'relative',
            display: 'grid',
            gridTemplateColumns: bannerRing || showMatchCover ? '1fr auto' : '1fr',
            gap: 36,
            alignItems: 'center',
          }}
        >
          <div className="gxa-report-hero-copy" style={{ minWidth: 0 }}>
            <div
              className="gxa-report-kicker"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                fontSize: 12,
                opacity: 0.9,
                letterSpacing: 0.8,
                marginBottom: 14,
              }}
            >
              <span
                style={{
                  background: 'rgba(255,255,255,0.16)',
                  padding: '3px 10px',
                  borderRadius: 999,
                  fontWeight: 600,
                }}
              >
                {companyName ? `${companyName} · 心理测评报告` : `${siteName} · 心理测评报告`}
              </span>
              <span style={{ opacity: 0.8 }}>个人专属 · 严格保密</span>
            </div>

            <h1
              className="gxa-report-title"
              style={{
                fontFamily: SERIF,
                fontSize: 34,
                fontWeight: 700,
                margin: 0,
                letterSpacing: 0.8,
                lineHeight: 1.35,
                wordBreak: 'break-word',
                overflowWrap: 'anywhere',
              }}
            >
              {isMatch ? (match?.title || scaleTitle) : scaleTitle}
            </h1>

            <div
              className="gxa-report-sub"
              style={{
                opacity: 0.9,
                fontSize: 16,
                fontWeight: 500,
                marginTop: 10,
                lineHeight: 1.6,
                wordBreak: 'break-word',
                overflowWrap: 'anywhere',
              }}
            >
              {isMatch
                ? scaleTitle
                : scaleSubtitle || (hero?.level ? `综合等级：${hero.level}` : '基于本次真实作答生成')}
              <span className="gxa-report-sub-sep"> · </span>
              <span className="gxa-report-no" title={report?.publicId ? `完整报告 ID：${report.publicId}` : undefined}>
                报告编号 {reportNo}
              </span>
            </div>

            {scoringVariantTitle ? (
              <div style={{ marginTop: 12 }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12,
                    padding: '3px 10px',
                    borderRadius: 6,
                    background: 'rgba(255,255,255,0.14)',
                    color: 'rgba(255,255,255,0.95)',
                  }}
                >
                  适用计分方案：{scoringVariantTitle}
                </span>
              </div>
            ) : null}

            <div
              className="gxa-report-meta"
              style={{ display: 'flex', gap: '8px 16px', marginTop: 22, fontSize: 13, opacity: 0.86, flexWrap: 'wrap' }}
            >
              <span>完成于 {reportTime}</span>
              {currentQuestionCount > 0 ? (
                <>
                  <span className="gxa-report-meta-dot">·</span>
                  <span>本量表共 {currentQuestionCount} 题</span>
                </>
              ) : null}
              {totalEnterpriseScales > 1 ? (
                <>
                  <span className="gxa-report-meta-dot">·</span>
                  <span>
                    已完成 {Math.min(completedCount, totalEnterpriseScales)} / {totalEnterpriseScales} 个授权量表
                  </span>
                </>
              ) : (
                <>
                  <span className="gxa-report-meta-dot">·</span>
                  <span>分数与解读均由真实作答计算</span>
                </>
              )}
            </div>
          </div>

          {bannerRing ? (
            <div
              className="gxa-report-score"
              style={{ position: 'relative', width: 168, height: 168, flexShrink: 0 }}
            >
              <svg viewBox="0 0 160 160" style={{ width: '100%', height: '100%' }}>
                <circle cx="80" cy="80" r="66" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,.16)" strokeWidth="10" />
                <circle
                  cx="80"
                  cy="80"
                  r="66"
                  fill="none"
                  stroke="#fff"
                  strokeWidth="10"
                  strokeDasharray={`${clamp01(bannerRing.progress / 100) * 414.7} 414.7`}
                  strokeLinecap="round"
                  transform="rotate(-90 80 80)"
                  style={{ transition: 'stroke-dasharray 0.9s ease' }}
                />
              </svg>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  padding: '0 14px',
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    opacity: 0.82,
                    letterSpacing: 0.8,
                    maxWidth: 112,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {bannerRing.caption}
                </div>
                <div
                  className={
                    bannerRing.conditional
                      ? 'gxa-report-score-num gxa-report-score-num--text'
                      : String(bannerRing.value).includes('/')
                        ? 'gxa-report-score-num gxa-report-score-num--ratio'
                        : 'gxa-report-score-num'
                  }
                  style={{
                    fontSize: bannerRing.conditional
                      ? String(bannerRing.value).length > 4
                        ? 17
                        : String(bannerRing.value).length > 2
                          ? 21
                          : 26
                      : String(bannerRing.value).includes('/')
                        ? 30
                        : 38,
                    fontWeight: 700,
                    fontFamily: SERIF,
                    lineHeight: 1.2,
                    marginTop: 4,
                    wordBreak: 'break-word',
                  }}
                >
                  {bannerRing.value}
                </div>
                <div style={{ fontSize: 11, opacity: 0.78, marginTop: 3, maxWidth: 122, lineHeight: 1.3 }}>
                  {bannerRing.sub}
                </div>
                {!bannerRing.conditional ? (
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      marginTop: 5,
                      background: 'rgba(255,255,255,.20)',
                      padding: '2px 10px',
                      borderRadius: 999,
                      maxWidth: 122,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {bannerRing.level}
                  </div>
                ) : null}
              </div>
            </div>
          ) : showMatchCover ? (
            <div
              className="gxa-report-score"
              style={{
                width: 168,
                height: 168,
                borderRadius: 12,
                overflow: 'hidden',
                border: '3px solid rgba(255,255,255,.35)',
                flexShrink: 0,
                background: 'rgba(255,255,255,0.1)',
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={matchImage}
                alt={match?.title || ''}
                onError={() => setMatchImgFailed(true)}
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* 量表测评说明（后台配置的 reportIntro / features） */}
      {reportIntro ? (
        <section
          className="gxa-report-panel"
          style={{
            background: '#fff',
            borderRadius: 10,
            padding: '20px 26px',
            marginTop: 20,
            border: '1px solid #E8ECF3',
            boxShadow: '0 2px 16px rgba(15, 46, 95, 0.03)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <Icon name="book" size={16} color={primary} />
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>测评说明</h3>
          </div>
          <p
            style={{
              margin: 0,
              fontSize: 13.5,
              color: '#4A5A78',
              lineHeight: 1.8,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {reportIntro}
          </p>
        </section>
      ) : null}

      {/* 结果综述（如 PBI / CBCL / 暗黑人格综述或服务端摘要） */}
      {summaryText ? (
        <section
          className="gxa-report-panel"
          style={{
            background: '#FCFBF8',
            borderRadius: 10,
            padding: '20px 26px',
            marginTop: 20,
            border: '1px solid #EDE6DA',
            borderLeft: `4px solid ${primary}`,
            boxShadow: '0 2px 16px rgba(15, 46, 95, 0.03)',
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF, marginBottom: 6 }}>
            结果概览
          </div>
          <div
            style={{
              fontSize: 14,
              color: '#3A4A68',
              lineHeight: 1.85,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {summaryText}
          </div>
        </section>
      ) : null}

      {/* 求和量表：总分仪表与解读卡片 */}
      {model?.kind === 'score' && hero ? (
        <ZjHeroScorePanel
          item={hero}
          title="量表得分与解读"
          eyebrow="测评结果"
          caption="测评得分"
          knownBounds={heroKnownBounds}
          primary={primary}
        />
      ) : null}

      {/* 多维度量表：总分解读置于最前（含数值总分与条件组合判定总分） */}
      {model?.kind === 'profile' && hero ? (
        <ZjHeroScorePanel
          item={hero}
          title={`${hero.title || '总分'}解读`}
          eyebrow="整体结果"
          caption={hero.conditional ? '综合判定' : hero.id === 'total' ? '总分' : '综合得分'}
          knownBounds={heroKnownBounds}
          primary={primary}
        />
      ) : null}

      {/* 二维象限（如 PBI 父母教养方式） */}
      {model?.quadrants?.length ? (
        <div
          className="gxa-report-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: model.quadrants.length > 1 ? '1fr 1fr' : '1fr',
            gap: 24,
            marginTop: 24,
          }}
        >
          {model.quadrants.map((quadrant) => (
            <ZjQuadrant key={quadrant.id} quadrant={quadrant} primary={primary} />
          ))}
        </div>
      ) : null}

      {/* 3~12 个主维度：左交互雷达图 + 右联动维度一览 */}
      {radarItems.length >= 3 ? (
        <section style={{ marginTop: 24 }}>
          <div
            className="gxa-report-grid"
            style={{ display: 'grid', gridTemplateColumns: '1.18fr 1fr', gap: 24, alignItems: 'start' }}
          >
            <div
              className="gxa-report-panel"
              style={{
                background: '#fff',
                borderRadius: 10,
                padding: 28,
                border: '1px solid #E8ECF3',
                boxShadow: '0 4px 24px rgba(15, 46, 95, 0.05)',
                minWidth: 0,
                overflow: 'hidden',
              }}
            >
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>心理画像</h3>
              <p style={{ fontSize: 13, color: '#6B7A90', margin: '6px 0 14px' }}>
                各维度得分在对应分值区间中的相对位置（点击节点可查看该维度详情）
              </p>
              <div className="gxa-report-radar">
                <InteractiveRadarChart
                  items={radarItems}
                  primary={primary}
                  focusedId={focusedDimId}
                  onHover={setFocusedDimId}
                  onSelect={(id) => setFocusedDimId((prev) => (prev === id ? null : id))}
                  onJumpToDetail={jumpToDimensionDetail}
                />
              </div>
            </div>

            <div
              className="gxa-report-panel"
              style={{
                background: '#fff',
                borderRadius: 10,
                padding: 28,
                border: '1px solid #E8ECF3',
                boxShadow: '0 4px 24px rgba(15, 46, 95, 0.05)',
                minWidth: 0,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>维度一览</h3>
              <p style={{ fontSize: 13, color: '#6B7A90', margin: '6px 0 16px' }}>
                点击任意维度可快速定位至下方详细解读
              </p>
              <ZjToneSummaryStrip items={radarItems} primary={primary} />
              <ZjBars
                items={radarItems}
                primary={primary}
                preset={model?.preset || 'generic'}
                focusedId={focusedDimId}
                onHover={setFocusedDimId}
                onJumpToDetail={jumpToDimensionDetail}
              />
            </div>
          </div>
        </section>
      ) : null}

      {/* 2 个主维度或 CBCL 参考界值量表：横向条形对比 */}
      {barItems.length > 0 ? (
        <section
          className="gxa-report-panel"
          style={{
            background: '#fff',
            borderRadius: 10,
            padding: 30,
            marginTop: 24,
            border: '1px solid #E8ECF3',
            boxShadow: '0 4px 24px rgba(15, 46, 95, 0.05)',
          }}
        >
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>维度对比</h3>
          <p style={{ fontSize: 13, color: '#6B7A90', margin: '6px 0 18px' }}>
            条形长度为得分在该维度满分中的位置{barItems.some((b) => b.markers.length) ? '，深色竖线为参考界值' : ''}
          </p>
          <ZjToneSummaryStrip items={barItems} primary={primary} />
          <ZjBars
            items={barItems}
            primary={primary}
            preset={model?.preset || 'generic'}
            focusedId={focusedDimId}
            onHover={setFocusedDimId}
            onJumpToDetail={jumpToDimensionDetail}
          />
        </section>
      ) : null}

      {/* 各维度详解（支持组合量表分组、子维度嵌套与“需关注”快速筛选） */}
      {model?.kind === 'profile' && model.groups.length > 0 ? (
        <section
          className="gxa-report-panel"
          style={{
            background: '#fff',
            borderRadius: 10,
            padding: 30,
            marginTop: 24,
            border: '1px solid #E8ECF3',
            boxShadow: '0 4px 24px rgba(15, 46, 95, 0.05)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 14,
              flexWrap: 'wrap',
              marginBottom: 18,
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>
                {topItems.length > 1 ? '各维度详解' : '结果详解'}
              </h3>
              <p style={{ fontSize: 13, color: '#6B7A90', margin: '6px 0 0' }}>
                分数、所处区间、详细解读与针对性建议
              </p>
            </div>

            {topItems.length >= 4 && concernCount > 0 ? (
              <div style={{ display: 'inline-flex', background: '#F4F6FA', padding: 3, borderRadius: 8, gap: 4 }}>
                <button
                  type="button"
                  onClick={() => setDimFilter('all')}
                  style={{
                    border: 'none',
                    padding: '6px 12px',
                    borderRadius: 6,
                    fontSize: 12.5,
                    fontWeight: dimFilter === 'all' ? 600 : 500,
                    background: dimFilter === 'all' ? '#fff' : 'transparent',
                    color: dimFilter === 'all' ? '#0F2E5F' : '#6B7A90',
                    boxShadow: dimFilter === 'all' ? '0 1px 3px rgba(15,46,95,0.08)' : 'none',
                    cursor: 'pointer',
                  }}
                >
                  全部维度 ({topItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDimFilter('concern')}
                  style={{
                    border: 'none',
                    padding: '6px 12px',
                    borderRadius: 6,
                    fontSize: 12.5,
                    fontWeight: dimFilter === 'concern' ? 600 : 500,
                    background: dimFilter === 'concern' ? '#fff' : 'transparent',
                    color: dimFilter === 'concern' ? '#9E4614' : '#6B7A90',
                    boxShadow: dimFilter === 'concern' ? '0 1px 3px rgba(15,46,95,0.08)' : 'none',
                    cursor: 'pointer',
                  }}
                >
                  建议关注 ({concernCount})
                </button>
              </div>
            ) : null}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {filteredGroups.map((group, groupIndex) => (
              <div key={`${group.title}-${groupIndex}`}>
                {group.title ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      margin: groupIndex === 0 ? '2px 0 14px' : '10px 0 14px',
                    }}
                  >
                    <span style={{ width: 4, height: 16, borderRadius: 2, background: primary, flexShrink: 0 }} />
                    <span style={{ fontSize: 15.5, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>
                      {group.title}
                    </span>
                    <span style={{ flex: 1, height: 1, background: '#EEF1F6' }} />
                  </div>
                ) : null}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {group.items.map((item) => (
                    <ZjDimensionCard
                      key={item.id}
                      item={item}
                      primary={primary}
                      preset={model.preset}
                      highlightedId={highlightedDimId}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* 类型匹配结果卡片（含 AAS 等） */}
      {isMatch && match ? (
        <section
          className="gxa-report-panel"
          style={{
            background: '#fff',
            borderRadius: 10,
            padding: 32,
            marginTop: 24,
            border: '1px solid #E8ECF3',
            boxShadow: '0 4px 24px rgba(15, 46, 95, 0.05)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>类型解读</h3>
            <span
              style={{
                fontSize: 12.5,
                fontWeight: 600,
                color: primary,
                background: `${primary}12`,
                padding: '4px 12px',
                borderRadius: 999,
              }}
            >
              {match.title}
            </span>
          </div>

          {match.description ? (
            <p
              style={{
                margin: '16px 0 0',
                fontSize: 14.5,
                color: '#3A4A68',
                lineHeight: 1.88,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {match.description}
            </p>
          ) : null}

          {match.suggestions.length > 0 ? (
            <div style={{ marginTop: 20, paddingTop: 18, borderTop: '1px solid #EEF1F6' }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>相处与成长建议</div>
              <ZjSuggestionList items={match.suggestions} primary={primary} />
            </div>
          ) : null}

          {match.shareText ? (
            <div
              style={{
                marginTop: 20,
                padding: '14px 16px',
                background: `${primary}08`,
                borderLeft: `3px solid ${primary}`,
                borderRadius: 6,
                fontSize: 13.5,
                color: '#0F2E5F',
                lineHeight: 1.75,
              }}
            >
              「{match.shareText}」
            </div>
          ) : null}
        </section>
      ) : null}

      {isMatch && match?.map ? <ZjMatchMap map={match.map} primary={primary} /> : null}

      {!model ? (
        <div
          className="gxa-report-panel"
          style={{
            background: '#fff',
            borderRadius: 10,
            padding: 32,
            marginTop: 24,
            border: '1px solid #E8ECF3',
            fontSize: 14,
            color: '#4A5A78',
            lineHeight: 1.8,
          }}
        >
          已成功提交本量表。详细解读可在测评结果中查看，或稍后刷新本页同步最新报告。
        </div>
      ) : null}

      {/* 个性化行动建议（3 卡） */}
      <section
        className="gxa-report-panel"
        style={{
          background: '#fff',
          borderRadius: 10,
          padding: 36,
          marginTop: 24,
          border: '1px solid #E8ECF3',
          boxShadow: '0 4px 24px rgba(15, 46, 95, 0.05)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6, flexWrap: 'wrap' }}>
          <Icon name="sparkle" size={20} color={primary} />
          <h3 style={{ margin: 0, fontSize: 19, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>
            给你的 3 条个性化建议
          </h3>
        </div>
        <p style={{ fontSize: 13, color: '#6B7A90', margin: '0 0 22px' }}>根据本量表作答结果整理的优先关注方向</p>

        <div className="gxa-report-tips" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 18 }}>
          {suggestions.map((s, i) => (
            <div
              key={`${s.title}-${i}`}
              style={{
                padding: 22,
                background: warm,
                borderRadius: 8,
                border: '1px solid rgba(15,46,95,0.05)',
                position: 'relative',
                minWidth: 0,
              }}
            >
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: 16,
                  right: 18,
                  fontSize: 38,
                  opacity: 0.1,
                  color: primary,
                  fontFamily: SERIF,
                  lineHeight: 1,
                }}
              >
                {i + 1}
              </div>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 8,
                  background: '#fff',
                  color: primary,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 14,
                  boxShadow: '0 2px 8px rgba(15,46,95,0.06)',
                }}
              >
                <Icon name={s.icon} size={20} />
              </div>
              <h4
                style={{
                  margin: 0,
                  fontSize: 15.5,
                  fontWeight: 700,
                  color: '#0F2E5F',
                  fontFamily: SERIF,
                  wordBreak: 'break-word',
                }}
              >
                {s.title}
              </h4>
              <p
                style={{
                  fontSize: 13,
                  color: '#4A5A78',
                  lineHeight: 1.8,
                  marginTop: 8,
                  marginBottom: 0,
                  wordBreak: 'break-word',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {s.desc}
              </p>
            </div>
          ))}
        </div>

        {/* 企业站延伸资源入口（严格遵循企业后台 hideLibrary / hideConsultation 配置） */}
        {showSupportLinks ? (
          <div
            style={{
              marginTop: 22,
              paddingTop: 18,
              borderTop: '1px solid #EEF1F6',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div style={{ fontSize: 13, color: '#4A5A78' }}>
              需要延伸阅读或专业支持？你可以使用本企业开放的 EAP 关爱资源：
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {!hideLibrary ? (
                <a
                  href={withEnterpriseQuery('/articles', slug)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 14px',
                    borderRadius: 6,
                    border: `1px solid ${primary}35`,
                    background: `${primary}08`,
                    color: primary,
                    fontSize: 13,
                    fontWeight: 600,
                    textDecoration: 'none',
                  }}
                >
                  <Icon name="book" size={14} color={primary} />
                  心理知识库
                </a>
              ) : null}
              {!hideConsultation ? (
                <a
                  href={withEnterpriseQuery('/counselors', slug)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 14px',
                    borderRadius: 6,
                    border: `1px solid ${primary}35`,
                    background: `${primary}08`,
                    color: primary,
                    fontSize: 13,
                    fontWeight: 600,
                    textDecoration: 'none',
                  }}
                >
                  <Icon name="calendar" size={14} color={primary} />
                  预约心理咨询
                </a>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      {/* 底部翻页条 */}
      {showResultPager && resultPageTotal > 1 ? (
        <div
          style={{
            marginTop: 24,
            padding: '14px 18px',
            borderRadius: 10,
            background: '#fff',
            border: '1px solid #E8ECF3',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            onClick={onPrevResult}
            disabled={resultPageIndex <= 0 || typeof onPrevResult !== 'function'}
            style={{
              background: resultPageIndex <= 0 ? '#F5F7FA' : '#fff',
              color: resultPageIndex <= 0 ? '#A0AAB8' : '#0F2E5F',
              border: '1px solid #E0E4EC',
              padding: '10px 16px',
              borderRadius: 6,
              fontSize: 13.5,
              cursor: resultPageIndex <= 0 ? 'not-allowed' : 'pointer',
            }}
          >
            ← 上一份报告
          </button>
          <div style={{ fontSize: 13.5, color: '#4A5A78', textAlign: 'center', flex: 1 }}>
            第 {resultPageIndex + 1} / {resultPageTotal} 份 · {scaleTitle}
          </div>
          <button
            type="button"
            onClick={onNextResult}
            disabled={resultPageIndex >= resultPageTotal - 1 || typeof onNextResult !== 'function'}
            style={{
              background: resultPageIndex >= resultPageTotal - 1 ? '#F5F7FA' : '#fff',
              color: resultPageIndex >= resultPageTotal - 1 ? '#A0AAB8' : '#0F2E5F',
              border: '1px solid #E0E4EC',
              padding: '10px 16px',
              borderRadius: 6,
              fontSize: 13.5,
              cursor: resultPageIndex >= resultPageTotal - 1 ? 'not-allowed' : 'pointer',
            }}
          >
            下一份报告 →
          </button>
        </div>
      ) : null}

      {/* 操作按钮组 */}
      <div
        className="gxa-report-actions"
        style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 34, flexWrap: 'wrap' }}
      >
        {typeof onBack === 'function' ? (
          <button
            type="button"
            onClick={onBack}
            style={{
              background: '#fff',
              color: '#0F2E5F',
              border: '1px solid #D8E0EC',
              padding: '12px 22px',
              borderRadius: 6,
              fontSize: 14,
              fontWeight: 500,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              boxSizing: 'border-box',
            }}
          >
            ← 返回量表选择
          </button>
        ) : null}
        {typeof onDownload === 'function' ? (
          <button
            type="button"
            onClick={onDownload}
            disabled={downloadState.busy}
            title={downloadScope === 'all' ? '把全部已完成量表的结果合成一份 PDF 下载' : '下载本量表结果 PDF'}
            style={{
              background: primary,
              color: '#fff',
              border: `1px solid ${primary}`,
              padding: '12px 24px',
              borderRadius: 6,
              fontSize: 14,
              fontWeight: 600,
              cursor: downloadState.busy ? 'wait' : 'pointer',
              opacity: downloadState.busy ? 0.72 : 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              boxSizing: 'border-box',
              boxShadow: `0 10px 22px -12px ${primary}`,
            }}
          >
            <Icon name="chart" size={15} />
            {downloadState.busy
              ? '正在生成报告 PDF…'
              : downloadScope === 'all'
                ? `下载全部报告 PDF（${resultPageTotal} 份）`
                : '下载测评报告 PDF'}
          </button>
        ) : null}
        <a
          href={homeHref}
          style={{
            background: '#fff',
            color: '#0F2E5F',
            border: '1px solid #D8E0EC',
            padding: '12px 22px',
            borderRadius: 6,
            fontSize: 14,
            fontWeight: 500,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            textDecoration: 'none',
            boxSizing: 'border-box',
          }}
        >
          返回{siteName}首页 <Icon name="arrow" size={14} />
        </a>
      </div>

      {downloadState.message ? (
        <div
          role={downloadState.error ? 'alert' : 'status'}
          style={{
            marginTop: 14,
            padding: '10px 16px',
            borderRadius: 8,
            fontSize: 13,
            lineHeight: 1.7,
            textAlign: 'center',
            background: downloadState.error ? '#FFF6F4' : '#EEF7F2',
            border: `1px solid ${downloadState.error ? '#F3C6C2' : '#BFE3D0'}`,
            color: downloadState.error ? '#8A2F2A' : '#1F6B4A',
            wordBreak: 'break-word',
          }}
        >
          {downloadState.message}
        </div>
      ) : null}

      {/* 免责声明与数据保密提示 */}
      <div
        className="gxa-report-about"
        style={{
          marginTop: 28,
          padding: '18px 22px',
          background: '#FBFAF7',
          borderRadius: 8,
          border: '1px solid #EDE8DE',
          borderLeft: `3.5px solid ${primary}`,
          fontSize: 12.5,
          color: '#4A5A78',
          lineHeight: 1.8,
          wordBreak: 'break-word',
          overflowWrap: 'anywhere',
          whiteSpace: 'pre-wrap',
        }}
      >
        <strong style={{ color: '#0F2E5F' }}>关于本报告 · </strong>
        {scale?.disclaimer || '本结果仅供参考，不作为临床诊断依据。分数与解读根据本次真实作答计算，报告仅您本人可见。'}
      </div>
    </div>
  );
};

export default OnboardingReportView;
