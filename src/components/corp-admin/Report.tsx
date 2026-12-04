'use client';

import { useMemo, useState } from 'react';

import {
  SEVERITY_META,
  UNGRADED_META,
  buildAssessmentStats,
  buildFindings,
  buildGroupComparison,
  countSeverities,
  formatPercent,
  formatScore,
  groupableFields,
  metricCell,
  metricColumns,
  ratio,
  type AssessmentStats,
  type LevelCount,
  type ScopedDataset,
} from '@/lib/corp-admin-metrics';
import type { CorpAdminDataset } from '@/types/corp-admin';
import { admHeatColor } from './charts';
import { AdmCardTitle, AdmEmpty, AdmIcon, AdmStackedBar, admCard, admTh, type StackSegment } from './ui';

const LEVEL_PALETTE = ['#1E4C9A', '#4B74B8', '#7C8DA6', '#7A4FA3', '#2E7D8A', '#A3B1C6'];

function levelColor(level: LevelCount, index: number) {
  if (level.severity) return SEVERITY_META[level.severity].chart;
  return level.level === '未分级' ? UNGRADED_META.chart : LEVEL_PALETTE[index % LEVEL_PALETTE.length];
}

function levelSegments(levels: LevelCount[]): StackSegment[] {
  return levels.map((level, index) => ({
    key: level.level,
    label: level.level,
    value: level.count,
    color: levelColor(level, index),
  }));
}

export default function AdmReport({
  dataset,
  scoped,
  periodLabel,
  exporting,
  onExport,
}: {
  dataset: CorpAdminDataset;
  scoped: ScopedDataset;
  periodLabel: string;
  exporting: boolean;
  onExport: () => void;
}) {
  const groupFields = useMemo(() => groupableFields(dataset.fields), [dataset.fields]);
  const [groupFieldId, setGroupFieldId] = useState(groupFields[0]?.id || '');
  const activeFieldId = groupFields.some((f) => f.id === groupFieldId) ? groupFieldId : groupFields[0]?.id || '';
  const groupField = groupFields.find((f) => f.id === activeFieldId) || null;

  const columns = useMemo(
    () => metricColumns(dataset.assessments, scoped.latest),
    [dataset.assessments, scoped.latest],
  );
  const groupRows = useMemo(
    () => (activeFieldId ? buildGroupComparison(scoped.respondents, scoped.latest, activeFieldId, columns) : []),
    [activeFieldId, columns, scoped.latest, scoped.respondents],
  );
  const overallCells = useMemo(
    () => Object.fromEntries(columns.map((column) => [column.key, metricCell(scoped.latest, column)])),
    [columns, scoped.latest],
  );
  const stats = useMemo(
    () =>
      dataset.assessments
        .map((assessment) => buildAssessmentStats(assessment, scoped.latest))
        .filter((item) => item.n > 0),
    [dataset.assessments, scoped.latest],
  );
  const findings = useMemo(
    () => buildFindings({ dataset, scoped, groupField, groupRows, columns, overallCells }),
    [columns, dataset, groupField, groupRows, overallCells, scoped],
  );

  const severity = countSeverities(scoped.respondents);
  const graded = severity.total - severity.none;
  const target = dataset.enterprise.personnelEmployeeCount;
  const toneStyle: Record<string, [string, string]> = {
    risk: ['#C8161D', '#FCEBEC'],
    good: ['#1F8F68', '#E5F5EE'],
    info: ['#1E4C9A', '#E9EFF8'],
  };

  return (
    <div>
      <div style={{ ...admCard, padding: 0, overflow: 'hidden' }}>
        <div
          style={{
            background: 'linear-gradient(120deg, #0F2E5F 0%, #1E4C9A 100%)',
            color: '#fff',
            padding: '28px 32px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            gap: 24,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ fontSize: 12, letterSpacing: 3, opacity: 0.75 }}>员工心理健康 · 总体分析报告</div>
            <h2
              style={{
                margin: '10px 0 0',
                fontSize: 26,
                fontWeight: 700,
                fontFamily: 'var(--font-serif)',
                letterSpacing: 1,
              }}
            >
              {dataset.enterprise.companyName || dataset.enterprise.siteName} · 全体已建档员工
            </h2>
            <div style={{ fontSize: 13, opacity: 0.85, marginTop: 10 }}>
              统计范围：{periodLabel} · 样本 {scoped.respondents.length.toLocaleString()} 人 · 答卷{' '}
              {scoped.reports.length.toLocaleString()} 份 · 报告基于真实测评数据实时生成
            </div>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={onExport}
            style={{
              background: '#fff',
              color: '#1E4C9A',
              border: 'none',
              padding: '9px 16px',
              borderRadius: 4,
              fontSize: 13,
              fontWeight: 600,
              cursor: exporting ? 'not-allowed' : 'pointer',
              opacity: exporting ? 0.65 : 1,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontFamily: 'inherit',
            }}
          >
            <AdmIcon name="download" size={14} /> {exporting ? '正在导出...' : '导出汇总 Excel'}
          </button>
        </div>

        <div className="adm-grid-4">
          {[
            ['已建档 / 目标', target > 0 ? `${scoped.respondents.length} / ${target}` : `${scoped.respondents.length}`],
            ['可分级样本', `${graded} 人`],
            ['中高风险人数', `${severity.high + severity.mid}（${formatPercent(ratio(severity.high + severity.mid, graded))}）`],
            ['一般关注人数', `${severity.watch}（${formatPercent(ratio(severity.watch, graded))}）`],
          ].map(([k, v], i) => (
            <div key={String(k)} style={{ padding: '18px 28px', borderLeft: i ? '1px solid #EEF1F5' : 'none' }}>
              <div style={{ fontSize: 12, color: '#8B96A8' }}>{k}</div>
              <div
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  color: k === '中高风险人数' && severity.high + severity.mid > 0 ? '#C8161D' : '#0F2E5F',
                  fontFamily: 'var(--font-serif)',
                  marginTop: 4,
                }}
              >
                {v}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ marginTop: 16 }}>
        {stats.length === 0 ? (
          <div style={admCard}>
            <AdmEmpty text="当前时间范围内暂无可分析的量表结果" />
          </div>
        ) : (
          <div className="adm-grid-2">
            {stats.map((item) => (
              <AssessmentCard key={item.assessment.id} stats={item} />
            ))}
          </div>
        )}
      </div>

      <div style={{ ...admCard, marginTop: 16 }}>
        <AdmCardTitle
          title="分组热力对比"
          sub="单元格为“一般关注及以上”比例，颜色越红越需关注；悬停可查看均分与样本数"
          right={
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              {groupFields.length > 0 && (
                <select
                  aria-label="分组维度"
                  value={activeFieldId}
                  onChange={(e) => setGroupFieldId(e.target.value)}
                  style={{
                    height: 34,
                    border: '1px solid #D0D6E0',
                    borderRadius: 4,
                    padding: '0 10px',
                    fontSize: 13,
                    color: '#0F2E5F',
                    background: '#fff',
                  }}
                >
                  {groupFields.map((field) => (
                    <option key={field.id} value={field.id}>
                      按{field.label}对比
                    </option>
                  ))}
                </select>
              )}
              <div style={{ display: 'flex', gap: 3, alignItems: 'center', fontSize: 11, color: '#8B96A8' }}>
                低 {[0, 0.1, 0.25, 0.45].map((v) => (
                  <span key={v} style={{ width: 16, height: 10, background: admHeatColor(v).bg, borderRadius: 2 }} />
                ))}{' '}
                高
              </div>
            </div>
          }
        />

        {columns.length === 0 || groupRows.length === 0 ? (
          <AdmEmpty text="暂无可对比的数据（需要员工基本信息字段与可分级的量表结果）" />
        ) : (
          <div className="adm-table-wrap">
            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 4, fontSize: 13, minWidth: 640 }}>
              <thead>
                <tr>
                  <th style={admTh}>{groupField?.label || '分组'}</th>
                  <th style={{ ...admTh, textAlign: 'center' }}>人数</th>
                  <th style={{ ...admTh, textAlign: 'center' }}>中高风险</th>
                  {columns.map((column) => (
                    <th key={column.key} style={{ ...admTh, textAlign: 'center' }} title={column.subtitle}>
                      <div style={{ color: '#0F2E5F' }}>{column.title}</div>
                      <div style={{ fontSize: 10, fontWeight: 400, color: '#8B96A8' }}>{column.subtitle}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ padding: '8px 6px', fontWeight: 700, color: '#0F2E5F', whiteSpace: 'nowrap' }}>整体</td>
                  <td style={{ textAlign: 'center', fontWeight: 600 }}>{scoped.respondents.length}</td>
                  <td style={{ textAlign: 'center', fontWeight: 600, color: '#0F2E5F' }}>
                    {formatPercent(ratio(severity.high + severity.mid, graded), 0)}
                  </td>
                  {columns.map((column) => (
                    <HeatCell key={column.key} cell={overallCells[column.key]} />
                  ))}
                </tr>
                {groupRows.map((row) => (
                  <tr key={row.value}>
                    <td style={{ padding: '8px 6px', color: '#1A2846', whiteSpace: 'nowrap' }}>{row.value}</td>
                    <td style={{ textAlign: 'center', color: '#4A5A78' }}>{row.count}</td>
                    <td
                      style={{
                        textAlign: 'center',
                        fontWeight: 600,
                        color: row.riskRate && row.riskRate > 0 ? '#C8161D' : '#1F8F68',
                      }}
                    >
                      {row.riskRate === null ? '-' : formatPercent(row.riskRate, 0)}
                    </td>
                    {columns.map((column) => (
                      <HeatCell key={column.key} cell={row.cells[column.key]} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div style={{ ...admCard, marginTop: 16 }}>
        <AdmCardTitle title="主要发现" sub="根据当前时间范围的真实测评数据自动汇总，供企业管理参考" />
        <div className="adm-grid-2">
          {findings.map((f) => (
            <div
              key={f.title}
              style={{
                display: 'flex',
                gap: 12,
                padding: 14,
                background: toneStyle[f.tone][1],
                borderRadius: 6,
              }}
            >
              <span style={{ width: 4, borderRadius: 2, background: toneStyle[f.tone][0], flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#0F2E5F' }}>{f.title}</div>
                <div style={{ fontSize: 13, color: '#4A5A78', lineHeight: 1.75, marginTop: 4 }}>{f.body}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function HeatCell({ cell }: { cell: ReturnType<typeof metricCell> | undefined }) {
  if (!cell || cell.n === 0) {
    return (
      <td style={{ background: '#FAFBFC', color: '#8B96A8', textAlign: 'center', padding: '8px 4px', borderRadius: 4 }}>
        -
      </td>
    );
  }
  const c = admHeatColor(cell.flaggedRate);
  return (
    <td
      style={{
        background: c.bg,
        color: c.fg,
        textAlign: 'center',
        padding: '8px 4px',
        borderRadius: 4,
        fontWeight: 600,
      }}
      title={`样本 ${cell.n} · 关注 ${cell.flagged}/${cell.graded} · 均分 ${formatScore(cell.avgScore)}`}
    >
      <div>{cell.flaggedRate === null ? '未分级' : formatPercent(cell.flaggedRate, 0)}</div>
      <div style={{ fontSize: 10, fontWeight: 400, opacity: 0.85 }}>均分 {formatScore(cell.avgScore)}</div>
    </td>
  );
}

function AssessmentCard({ stats }: { stats: AssessmentStats }) {
  const { assessment } = stats;
  const segments = levelSegments(stats.levels);
  return (
    <div style={admCard}>
      <AdmCardTitle
        title={assessment.title}
        sub={`${stats.n} 人最近一次结果 · ${
          assessment.resultType === 'dimension'
            ? '多维度计分'
            : assessment.resultType === 'match'
              ? '类型匹配'
              : '总分计分'
        }`}
      />
      {assessment.resultType !== 'dimension' ? (
        <>
          {stats.avgScore !== null && (
            <div className="adm-grid-3" style={{ marginBottom: 14 }}>
              {[
                ['平均分', formatScore(stats.avgScore)],
                ['最低分', formatScore(stats.minScore)],
                ['最高分', formatScore(stats.maxScore)],
              ].map(([label, value]) => (
                <div
                  key={label}
                  style={{ background: '#FAFBFC', borderRadius: 6, padding: '10px 8px', textAlign: 'center' }}
                >
                  <div style={{ fontSize: 18, fontWeight: 700, color: '#0F2E5F', fontFamily: 'var(--font-serif)' }}>
                    {value}
                  </div>
                  <div style={{ fontSize: 11, color: '#8B96A8', marginTop: 2 }}>{label}</div>
                </div>
              ))}
            </div>
          )}
          <AdmStackedBar height={12} segments={segments} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', marginTop: 12 }}>
            {segments.map((seg) => (
              <span key={seg.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#4A5A78' }}>
                <i style={{ width: 9, height: 9, borderRadius: 2, background: seg.color, display: 'inline-block' }} />
                {seg.label}
                <b style={{ color: '#0F2E5F' }}>{seg.value}</b>
                <span style={{ color: '#8B96A8' }}>({formatPercent(ratio(seg.value, stats.n), 0)})</span>
              </span>
            ))}
          </div>
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {stats.dimensions
            .filter((d) => d.n > 0)
            .map((dimension) => (
              <div key={dimension.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
                  <span style={{ fontWeight: 500, color: '#0F2E5F' }}>{dimension.title}</span>
                  <span style={{ fontSize: 12, color: '#8B96A8' }}>
                    均分 {formatScore(dimension.avgScore)} · 关注比例{' '}
                    <b style={{ color: admHeatColor(dimension.flaggedRate).fg }}>
                      {formatPercent(dimension.flaggedRate, 0)}
                    </b>
                  </span>
                </div>
                <AdmStackedBar segments={levelSegments(dimension.levels)} />
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
