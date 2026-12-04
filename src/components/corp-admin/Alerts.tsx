'use client';

import { useMemo, useState } from 'react';

import {
  EMPTY_GROUP_VALUE,
  FOLLOW_UP_META,
  SEVERITY_META,
  UNGRADED_META,
  chinaDateTimeText,
  fieldValue,
  followUpStatusOf,
  formatScore,
  isFlaggedSeverity,
  isOpenAlert,
  severityRank,
  type ScopedDataset,
} from '@/lib/corp-admin-metrics';
import type { CorpAdminDataset, FollowUpStatus } from '@/types/corp-admin';
import { AdmChip, AdmEmpty, AdmIcon, AdmSeg, admCard } from './ui';

export default function AdmAlerts({
  dataset,
  scoped,
  selectedId,
  setSelectedId,
}: {
  dataset: CorpAdminDataset;
  scoped: ScopedDataset;
  selectedId: string | null;
  setSelectedId?: (id: string | null) => void;
}) {
  const [level, setLevel] = useState<'risk' | 'high' | 'mid' | 'watch' | 'all'>('risk');
  const [status, setStatus] = useState<'all' | 'open' | FollowUpStatus>('all');
  const [assessmentId, setAssessmentId] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const respondentByKey = useMemo(
    () => new Map(dataset.respondents.map((item) => [item.key, item])),
    [dataset.respondents],
  );
  const infoFields = useMemo(
    () => dataset.fields.filter((f) => ['dept', 'workLoc', 'category', 'post'].includes(f.id)).slice(0, 3),
    [dataset.fields],
  );

  const candidates = useMemo(
    () => scoped.reports.filter((report) => isFlaggedSeverity(report.severity)),
    [scoped.reports],
  );

  const summary = useMemo(() => {
    const open = candidates.filter((r) => isOpenAlert(r));
    return [
      { k: '高风险 · 跟进中', v: open.filter((r) => r.severity === 'high').length, c: '#C8161D' },
      { k: '中度风险 · 跟进中', v: open.filter((r) => r.severity === 'mid').length, c: '#C26A0A' },
      {
        k: '待 EAP 联系',
        v: candidates.filter((r) => isOpenAlert(r) && followUpStatusOf(r) === 'pending').length,
        c: '#0F2E5F',
      },
      {
        k: '已缓解 / 无需跟进',
        v: candidates.filter((r) => FOLLOW_UP_META[followUpStatusOf(r)].closed).length,
        c: '#1F8F68',
      },
    ];
  }, [candidates]);

  const list = useMemo(() => {
    return candidates
      .filter((report) => {
        if (level === 'risk' && report.severity !== 'high' && report.severity !== 'mid') return false;
        if ((level === 'high' || level === 'mid' || level === 'watch') && report.severity !== level) return false;
        const cur = followUpStatusOf(report);
        if (status === 'open' && FOLLOW_UP_META[cur].closed) return false;
        if (status !== 'all' && status !== 'open' && cur !== status) return false;
        if (assessmentId && report.assessmentId !== assessmentId) return false;
        return true;
      })
      .sort(
        (left, right) =>
          severityRank(right.severity) - severityRank(left.severity) ||
          (right.completedAt || '').localeCompare(left.completedAt || ''),
      );
  }, [assessmentId, candidates, level, status]);

  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageItems = list.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 12,
          padding: '14px 18px',
          background: '#F4F7FC',
          border: '1px solid #D6E2F3',
          borderRadius: 6,
          fontSize: 13,
          color: '#1A2846',
          lineHeight: 1.7,
        }}
      >
        <AdmIcon name="lock" size={16} color="#1E4C9A" />
        <div>
          异常风险提醒仅展示<b>匿名编号、组织分组、触发指标与 EAP 跟进状态（只读）</b>。原始答卷与跟进详情由连心心理独立保管，遵循行业保密规范。
        </div>
      </div>

      <div className="adm-grid-4" style={{ marginTop: 16 }}>
        {summary.map((s) => (
          <div
            key={s.k}
            style={{
              ...admCard,
              padding: '16px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span style={{ fontSize: 13, color: '#4A5A78' }}>{s.k}</span>
            <span style={{ fontSize: 28, fontWeight: 700, color: s.c, fontFamily: 'var(--font-serif)' }}>{s.v}</span>
          </div>
        ))}
      </div>

      <div style={{ ...admCard, padding: 0, marginTop: 16 }}>
        <div
          style={{
            display: 'flex',
            gap: 12,
            alignItems: 'center',
            padding: '16px 20px',
            borderBottom: '1px solid #EEF1F5',
            flexWrap: 'wrap',
          }}
        >
          <AdmSeg
            value={level}
            onChange={(v) => {
              setLevel(v as typeof level);
              setPage(1);
            }}
            options={[
              ['risk', '中高风险'],
              ['high', '高风险'],
              ['mid', '中度风险'],
              ['watch', '一般关注'],
              ['all', '全部'],
            ]}
          />
          <AdmSeg
            value={status}
            onChange={(v) => {
              setStatus(v as typeof status);
              setPage(1);
            }}
            options={[
              ['all', '全部状态'],
              ['open', '未完结'],
              ['pending', '待联系'],
              ['engaged', '已介入'],
              ['following', '跟进中'],
              ['resolved', '已缓解'],
            ]}
          />
          {dataset.assessments.length > 1 && (
            <select
              aria-label="量表筛选"
              value={assessmentId}
              onChange={(e) => {
                setAssessmentId(e.target.value);
                setPage(1);
              }}
              style={{
                height: 34,
                border: '1px solid #D0D6E0',
                borderRadius: 4,
                padding: '0 10px',
                fontSize: 12.5,
                color: '#0F2E5F',
                background: '#fff',
              }}
            >
              <option value="">全部量表</option>
              {dataset.assessments.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
          )}
          <span style={{ marginLeft: 'auto', fontSize: 12, color: '#8B96A8' }}>共 {list.length} 条</span>
        </div>

        {pageItems.length === 0 ? (
          <div style={{ padding: 24 }}>
            <AdmEmpty text="当前筛选条件下没有风险提醒" />
          </div>
        ) : (
          pageItems.map((report) => {
            const respondent = respondentByKey.get(report.respondentKey);
            const groupText = respondent
              ? infoFields
                  .map((f) => fieldValue(respondent, f.id))
                  .filter((v) => v !== EMPTY_GROUP_VALUE)
                  .join(' · ')
              : '';
            const lv = report.severity ? SEVERITY_META[report.severity] : UNGRADED_META;
            const st = FOLLOW_UP_META[followUpStatusOf(report)];
            const active = selectedId === report.id;

            return (
              <div
                key={report.id}
                onClick={() => setSelectedId?.(active ? null : report.id)}
                style={{
                  padding: '16px 20px',
                  borderBottom: '1px solid #EEF1F5',
                  background: active ? '#F4F7FC' : '#fff',
                  borderLeft: `3px solid ${active ? '#1E4C9A' : 'transparent'}`,
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <AdmChip label={lv.label} color={lv.color} bg={lv.bg} size={11} />
                  <span style={{ fontSize: 13, color: '#8B96A8', fontFamily: 'ui-monospace, Menlo, monospace' }}>
                    {report.alertCode}
                  </span>
                  {!report.isLatest && (
                    <span style={{ fontSize: 11, color: '#8B96A8', background: '#F2F4F8', padding: '2px 7px', borderRadius: 3 }}>
                      已有更新答卷
                    </span>
                  )}
                  <span style={{ marginLeft: 'auto', fontSize: 12, color: '#8B96A8' }}>
                    {chinaDateTimeText(report.completedAt)}
                  </span>
                </div>
                <div style={{ fontSize: 14, color: '#0F2E5F', fontWeight: 500, marginTop: 10 }}>
                  {groupText ? `${groupText} · ` : ''}
                  {report.assessmentTitle}
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginTop: 8,
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: 12, color: '#4A5A78' }}>
                    触发：
                    {report.triggers.length > 0
                      ? report.triggers
                          .map((t) => `${t.title} ${t.level}${t.score !== null ? `（${formatScore(t.score)}）` : ''}`)
                          .join('、')
                      : report.summary || '量表风险触发'}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {report.followUp?.updatedAt && (
                      <span style={{ fontSize: 11.5, color: '#8B96A8' }}>
                        同步于 {chinaDateTimeText(report.followUp.updatedAt).slice(5)}
                      </span>
                    )}
                    <AdmChip label={st.label} color={st.color} bg={st.bg} size={11} />
                  </div>
                </div>
              </div>
            );
          })
        )}

        {totalPages > 1 && (
          <div
            style={{
              padding: '14px 20px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: 12,
              color: '#8B96A8',
            }}
          >
            <span>
              第 {currentPage} / {totalPages} 页
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                style={{
                  border: '1px solid #D0D6E0',
                  background: '#fff',
                  borderRadius: 4,
                  padding: '5px 12px',
                  fontSize: 12,
                  color: '#0F2E5F',
                  cursor: currentPage <= 1 ? 'not-allowed' : 'pointer',
                  opacity: currentPage <= 1 ? 0.5 : 1,
                }}
              >
                上一页
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                style={{
                  border: '1px solid #D0D6E0',
                  background: '#fff',
                  borderRadius: 4,
                  padding: '5px 12px',
                  fontSize: 12,
                  color: '#0F2E5F',
                  cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer',
                  opacity: currentPage >= totalPages ? 0.5 : 1,
                }}
              >
                下一页
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
