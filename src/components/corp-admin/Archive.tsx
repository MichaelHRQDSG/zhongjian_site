'use client';

import { useEffect, useMemo, useState } from 'react';

import { CorpAdminApiError, fetchCorpAdminRespondentDetail } from '@/lib/corp-admin-api';
import { clearEnterpriseToken } from '@/lib/enterprise-auth';
import {
  EMPTY_GROUP_VALUE,
  FOLLOW_UP_META,
  RESPONDENT_STATUS_META,
  SEVERITY_KEYS,
  SEVERITY_META,
  UNGRADED_META,
  buildArchiveRows,
  chinaDateTimeText,
  fieldValue,
  formatScore,
  groupableFields,
  matchesKeyword,
  severityRank,
  tagColor,
} from '@/lib/corp-admin-metrics';
import type {
  CorpAdminDataset,
  CorpAdminRespondentDetail,
  RespondentStatus,
  Severity,
} from '@/types/corp-admin';
import { AdmBar, AdmCardTitle, AdmChip, AdmEmpty, AdmIcon, admBtn, admCard, admLinkBtn, admTd } from './ui';

type SeverityFilter = '' | 'risk' | 'none' | Severity;

const LEARNING_ACTION_LABELS = {
  view: '打开阅读',
  read: '阅读',
  play: '开始播放',
  complete: '播放完成',
} as const;

export function AdmArchive({
  dataset,
  exporting,
  onExport,
  openDrawer,
}: {
  dataset: CorpAdminDataset;
  exporting: boolean;
  onExport: () => void;
  openDrawer: (key: string) => void;
}) {
  const rows = useMemo(() => buildArchiveRows(dataset), [dataset]);
  const groupFields = useMemo(() => groupableFields(dataset.fields), [dataset.fields]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | RespondentStatus>('');
  const [severity, setSeverity] = useState<SeverityFilter>('');
  const [tag, setTag] = useState('');
  const [fieldId, setFieldId] = useState(groupFields[0]?.id || '');
  const [fieldVal, setFieldVal] = useState('');
  const [sort, setSort] = useState<'recent' | 'risk' | 'name'>('recent');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const authorizedCount = dataset.enterprise.assessmentIds.length;
  const activeFieldId = groupFields.some((f) => f.id === fieldId) ? fieldId : '';

  const fieldValues = useMemo(() => {
    if (!activeFieldId) return [];
    const values = new Set<string>();
    for (const row of rows) {
      if (row.respondent || Object.keys(row.info).length) {
        values.add(fieldValue(row, activeFieldId));
      }
    }
    return [...values].sort((a, b) =>
      a === EMPTY_GROUP_VALUE ? 1 : b === EMPTY_GROUP_VALUE ? -1 : a.localeCompare(b, 'zh-CN'),
    );
  }, [activeFieldId, rows]);

  const usedTags = useMemo(() => {
    const lib = dataset.tagLibrary.flatMap((g) => g.tags);
    const extra = rows.flatMap((r) => r.tags).filter((t) => !lib.includes(t));
    return [...new Set([...lib, ...extra])];
  }, [dataset.tagLibrary, rows]);

  const list = useMemo(() => {
    const filtered = rows.filter((row) => {
      if (!matchesKeyword(row, q)) return false;
      if (status && row.status !== status) return false;
      if (severity === 'risk' && row.severity !== 'high' && row.severity !== 'mid') return false;
      if (severity === 'none' && (row.severity !== null || row.status === 'todo')) return false;
      if (severity && severity !== 'risk' && severity !== 'none' && row.severity !== severity) return false;
      if (tag && !row.tags.includes(tag)) return false;
      if (activeFieldId && fieldVal) {
        if ((!row.respondent && !Object.keys(row.info).length) || fieldValue(row, activeFieldId) !== fieldVal) {
          return false;
        }
      }
      return true;
    });
    return filtered.sort((a, b) => {
      if (sort === 'risk') {
        return severityRank(b.severity) - severityRank(a.severity) || (b.lastAt || '').localeCompare(a.lastAt || '');
      }
      if (sort === 'name') {
        return a.displayName.localeCompare(b.displayName, 'zh-CN');
      }
      return (b.lastAt || '').localeCompare(a.lastAt || '');
    });
  }, [activeFieldId, fieldVal, q, rows, severity, sort, status, tag]);

  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageItems = list.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const respondentCount = rows.filter((r) => r.respondent).length;
  const doneCount = rows.filter((r) => r.status === 'done').length;
  const taggedCount = rows.filter((r) => r.tags.length > 0).length;

  const columnFields = useMemo(() => {
    const preferred = ['dept', 'workLoc', 'category', 'post'];
    return dataset.fields.filter((f) => preferred.includes(f.id)).slice(0, 2);
  }, [dataset.fields]);

  const selectStyle = {
    height: 36,
    border: '1px solid #D0D6E0',
    borderRadius: 4,
    padding: '0 10px',
    fontSize: 13,
    fontFamily: 'inherit',
    color: '#0F2E5F',
    background: '#fff',
  };

  return (
    <div>
      <div className="adm-grid-3">
        {[
          {
            k: '已建档员工',
            v: respondentCount,
            u: '人',
            d:
              dataset.enterprise.personnelEmployeeCount > 0
                ? `人员表共 ${dataset.enterprise.personnelEmployeeCount.toLocaleString()} 人`
                : '至少提交过一份测评答卷',
          },
          {
            k: '完成全部授权量表',
            v: doneCount,
            u: '人',
            d: `当前授权 ${authorizedCount} 个量表`,
          },
          {
            k: '带人工标注',
            v: taggedCount,
            u: '人',
            d: `标签库 ${dataset.tagLibrary.length} 个分组（由连心心理运营维护）`,
          },
        ].map((x) => (
          <div key={x.k} style={{ ...admCard, padding: '18px 20px' }}>
            <div style={{ fontSize: 13, color: '#4A5A78' }}>{x.k}</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, marginTop: 8 }}>
              <span style={{ fontSize: 30, fontWeight: 700, color: '#0F2E5F', fontFamily: 'var(--font-serif)' }}>
                {x.v}
              </span>
              <span style={{ fontSize: 12, color: '#8B96A8' }}>{x.u}</span>
            </div>
            <div style={{ fontSize: 12, color: '#8B96A8', marginTop: 6 }}>{x.d}</div>
          </div>
        ))}
      </div>

      <div style={{ ...admCard, marginTop: 16, padding: 0 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '16px 20px',
            borderBottom: '1px solid #EEF1F5',
            flexWrap: 'wrap',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              border: '1px solid #D0D6E0',
              borderRadius: 4,
              padding: '0 12px',
              height: 36,
              width: 220,
              background: '#fff',
            }}
          >
            <AdmIcon name="search" size={15} color="#8B96A8" />
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="搜索姓名 / 工号 / 账号 / 部门"
              style={{
                border: 'none',
                outline: 'none',
                fontSize: 13,
                flex: 1,
                fontFamily: 'inherit',
                background: 'transparent',
                minWidth: 0,
              }}
            />
          </div>

          <select
            aria-label="完成状态"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as '' | RespondentStatus);
              setPage(1);
            }}
            style={selectStyle}
          >
            <option value="">全部状态</option>
            {(['done', 'doing', 'todo'] as RespondentStatus[]).map((k) => (
              <option key={k} value={k}>
                {RESPONDENT_STATUS_META[k].label}
              </option>
            ))}
          </select>

          <select
            aria-label="风险等级"
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value as SeverityFilter);
              setPage(1);
            }}
            style={selectStyle}
          >
            <option value="">全部风险等级</option>
            <option value="risk">中高风险</option>
            {SEVERITY_KEYS.map((k) => (
              <option key={k} value={k}>
                {SEVERITY_META[k].label}
              </option>
            ))}
            <option value="none">未分级</option>
          </select>

          {groupFields.length > 0 && (
            <>
              <select
                aria-label="按员工信息筛选"
                value={activeFieldId}
                onChange={(e) => {
                  setFieldId(e.target.value);
                  setFieldVal('');
                  setPage(1);
                }}
                style={selectStyle}
              >
                {groupFields.map((f) => (
                  <option key={f.id} value={f.id}>
                    按{f.label}
                  </option>
                ))}
              </select>
              {activeFieldId && (
                <select
                  aria-label="字段取值"
                  value={fieldVal}
                  onChange={(e) => {
                    setFieldVal(e.target.value);
                    setPage(1);
                  }}
                  style={selectStyle}
                >
                  <option value="">全部取值</option>
                  {fieldValues.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}

          {usedTags.length > 0 && (
            <select
              aria-label="人工标签"
              value={tag}
              onChange={(e) => {
                setTag(e.target.value);
                setPage(1);
              }}
              style={selectStyle}
            >
              <option value="">全部标签</option>
              {usedTags.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="排序"
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
            style={selectStyle}
          >
            <option value="recent">按最近填写</option>
            <option value="risk">按风险等级</option>
            <option value="name">按姓名</option>
          </select>

          <button
            type="button"
            disabled={exporting}
            onClick={onExport}
            style={{ ...admBtn, marginLeft: 'auto', opacity: exporting ? 0.6 : 1 }}
          >
            <AdmIcon name="download" size={14} /> {exporting ? '正在导出...' : '导出档案'}
          </button>
        </div>

        {pageItems.length === 0 ? (
          <div style={{ padding: 24 }}>
            <AdmEmpty text={rows.length === 0 ? '该企业暂未有员工档案数据' : '没有符合条件的员工档案'} />
          </div>
        ) : (
          <div className="adm-table-wrap">
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 880 }}>
              <thead>
                <tr style={{ background: '#FAFBFC' }}>
                  {[
                    '员工 / 工号',
                    columnFields.map((f) => f.label).join(' · ') || '基本信息',
                    '测评结果',
                    '进度',
                    '人工标签',
                    '最近填写',
                    '操作',
                  ].map((h) => (
                    <th
                      key={h}
                      style={{
                        textAlign: 'left',
                        fontWeight: 500,
                        color: '#8B96A8',
                        fontSize: 12,
                        padding: '12px 16px',
                        borderBottom: '1px solid #EEF1F5',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageItems.map((row) => {
                  const st = RESPONDENT_STATUS_META[row.status];
                  const lv = row.severity ? SEVERITY_META[row.severity] : null;
                  const groupSummary = columnFields
                    .map((f) => fieldValue(row, f.id))
                    .filter((v) => v !== EMPTY_GROUP_VALUE)
                    .join(' · ');
                  return (
                    <tr
                      key={row.key}
                      className="adm-tr"
                      onClick={() => openDrawer(row.key)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td style={admTd}>
                        <div style={{ color: '#0F2E5F', fontWeight: 500 }}>{row.displayName}</div>
                        <div style={{ fontSize: 11.5, color: '#8B96A8', marginTop: 2, fontFamily: 'ui-monospace, Menlo, monospace' }}>
                          {[row.empNo ? `工号 ${row.empNo}` : '', row.username ? `账号 ${row.username}` : '']
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </div>
                      </td>
                      <td style={admTd}>{groupSummary || '—'}</td>
                      <td style={admTd}>
                        {row.status === 'todo' ? (
                          <span style={{ color: '#8B96A8' }}>—</span>
                        ) : lv ? (
                          <AdmChip label={lv.label} color={lv.color} bg={lv.bg} size={11} />
                        ) : (
                          <AdmChip label={UNGRADED_META.label} color={UNGRADED_META.color} bg={UNGRADED_META.bg} size={11} />
                        )}
                      </td>
                      <td style={admTd}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <AdmChip label={st.label} color={st.color} bg={st.bg} size={10} />
                          <span style={{ fontSize: 12, color: '#8B96A8' }}>
                            {row.respondent?.completedCount ?? 0}/{authorizedCount}
                          </span>
                        </div>
                      </td>
                      <td style={{ ...admTd, maxWidth: 220 }}>
                        {row.tags.length ? (
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', maxWidth: 210 }}>
                            {row.tags.slice(0, 2).map((t) => {
                              const col = tagColor(t, dataset.tagLibrary);
                              return (
                                <span
                                  key={t}
                                  style={{
                                    fontSize: 11,
                                    color: col,
                                    background: `${col}14`,
                                    padding: '2px 7px',
                                    borderRadius: 3,
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {t}
                                </span>
                              );
                            })}
                            {row.tags.length > 2 && (
                              <span style={{ fontSize: 11, color: '#8B96A8', padding: '2px 4px' }}>
                                +{row.tags.length - 2}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span style={{ color: '#B0B8C6' }}>—</span>
                        )}
                      </td>
                      <td style={{ ...admTd, fontSize: 12, color: '#8B96A8' }}>
                        {row.lastAt ? chinaDateTimeText(row.lastAt) : '—'}
                      </td>
                      <td style={admTd}>
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            openDrawer(row.key);
                          }}
                          style={{ ...admLinkBtn, gap: 4 }}
                        >
                          <AdmIcon name="eye" size={14} /> 查看档案
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div
          style={{
            padding: '14px 20px',
            fontSize: 12,
            color: '#8B96A8',
            borderTop: '1px solid #EEF1F5',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
            flexWrap: 'wrap',
          }}
        >
          <span>
            共 {list.length} 名员工 · 第 {currentPage} / {totalPages} 页 · 点击任意一行查看档案详情（只读）
          </span>
          {totalPages > 1 && (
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
          )}
        </div>
      </div>
    </div>
  );
}

export function AdmArchiveDrawer({
  apiBaseUrl,
  slug,
  dataset,
  respondentKey,
  onClose,
}: {
  apiBaseUrl: string;
  slug: string;
  dataset: CorpAdminDataset;
  respondentKey: string;
  onClose: () => void;
}) {
  const respondent = dataset.respondents.find((item) => item.key === respondentKey) || null;
  const roster = dataset.roster.find((item) => `p${item.personnelId}` === respondentKey) || null;
  const reports = useMemo(
    () =>
      dataset.reports
        .filter((r) => r.respondentKey === respondentKey)
        .sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || '')),
    [dataset.reports, respondentKey],
  );

  const [detail, setDetail] = useState<CorpAdminRespondentDetail | null>(null);
  const [detailError, setDetailError] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(reports[0]?.id || null);

  useEffect(() => {
    const controller = new AbortController();
    setDetail(null);
    setDetailError('');
    fetchCorpAdminRespondentDetail(apiBaseUrl, slug, respondentKey, controller.signal)
      .then((res) => setDetail(res))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof CorpAdminApiError && err.status === 401) {
          clearEnterpriseToken(slug);
          window.location.reload();
          return;
        }
        setDetailError(err instanceof Error ? err.message : '加载档案详情失败');
      });
    return () => controller.abort();
  }, [apiBaseUrl, respondentKey, slug]);

  if (!respondent && !roster) return null;

  const displayName = respondent?.displayName || roster?.realName || roster?.username || '员工';
  const info = respondent?.info || roster?.info || {};
  const lv = respondent?.severity ? SEVERITY_META[respondent.severity] : null;
  const status: RespondentStatus = respondent ? respondent.status : 'todo';
  const authorizedCount = dataset.enterprise.assessmentIds.length;
  const completedCount = respondent?.completedCount ?? 0;

  return (
    <>
      <div
        onClick={onClose}
        style={{ position: 'fixed', inset: 0, background: 'rgba(10,30,66,.35)', zIndex: 100 }}
      />
      <div
        role="dialog"
        aria-modal="true"
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: 640,
          maxWidth: '94vw',
          background: '#F3F5F8',
          zIndex: 101,
          boxShadow: '-20px 0 50px rgba(10,30,66,.18)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div style={{ background: 'linear-gradient(120deg, #0F2E5F, #1E4C9A)', color: '#fff', padding: '20px 24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <span
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: '50%',
                  background: 'rgba(255,255,255,.16)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 19,
                  fontWeight: 700,
                  fontFamily: 'var(--font-serif)',
                }}
              >
                {displayName.charAt(0)}
              </span>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 19, fontWeight: 700, fontFamily: 'var(--font-serif)' }}>{displayName}</span>
                  {lv && (
                    <span style={{ fontSize: 11, fontWeight: 600, background: 'rgba(255,255,255,.18)', padding: '2px 8px', borderRadius: 3 }}>
                      {lv.label}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12, opacity: 0.85, marginTop: 6 }}>
                  {[
                    respondent?.empNo || roster?.empNo ? `工号 ${respondent?.empNo || roster?.empNo}` : '',
                    respondent?.personnel?.username || roster?.username
                      ? `账号 ${respondent?.personnel?.username || roster?.username}`
                      : '',
                    respondent?.firstAt ? `首次建档 ${chinaDateTimeText(respondent.firstAt)}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ') || '企业员工档案'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              style={{
                background: 'rgba(255,255,255,.14)',
                border: 'none',
                color: '#fff',
                width: 32,
                height: 32,
                borderRadius: 4,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AdmIcon name="x" size={16} />
            </button>
          </div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={admCard}>
            <AdmCardTitle title="① 员工基本信息" sub="员工在企业站保存的基本信息" />
            {Object.keys(info).length ? (
              <div className="adm-grid-2">
                {dataset.fields.map((field) => (
                  <div key={field.id} style={{ display: 'flex', gap: 10, fontSize: 13 }}>
                    <span style={{ width: 76, color: '#8B96A8', flexShrink: 0 }}>{field.label}</span>
                    <span style={{ color: '#0F2E5F', wordBreak: 'break-word' }}>{info[field.id] || '未填写'}</span>
                  </div>
                ))}
              </div>
            ) : (
              <AdmEmpty text="该员工尚未填写基本信息" />
            )}
          </div>

          <div style={admCard}>
            <AdmCardTitle
              title="② 心理测评档案"
              sub={`已完成 ${completedCount}/${authorizedCount} 个授权量表 · 累计 ${reports.length} 份答卷`}
              right={
                lv ? (
                  <AdmChip label={lv.label} color={lv.color} bg={lv.bg} />
                ) : (
                  <AdmChip
                    label={RESPONDENT_STATUS_META[status].label}
                    color={RESPONDENT_STATUS_META[status].color}
                    bg={RESPONDENT_STATUS_META[status].bg}
                  />
                )
              }
            />
            {reports.length === 0 ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', background: '#FAFBFC', borderRadius: 6 }}>
                <AdmBar value={completedCount} max={Math.max(1, authorizedCount)} color="#1E4C9A" height={8} />
                <span style={{ fontSize: 13, color: '#4A5A78', whiteSpace: 'nowrap' }}>
                  {completedCount}/{authorizedCount} 个量表（尚未提交）
                </span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {reports.map((report, i) => {
                  const open = expandedId === report.id;
                  const rLv = report.severity ? SEVERITY_META[report.severity] : UNGRADED_META;
                  const fSt = report.followUp ? FOLLOW_UP_META[report.followUp.status] : null;
                  return (
                    <div key={report.id} style={{ padding: '12px 0', borderTop: i ? '1px solid #EEF1F5' : 'none' }}>
                      <button
                        type="button"
                        onClick={() => setExpandedId(open ? null : report.id)}
                        style={{
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          border: 'none',
                          background: 'transparent',
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 160 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 600, color: '#0F2E5F' }}>
                            {report.assessmentTitle}
                            {!report.isLatest && (
                              <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 400, color: '#8B96A8' }}>历史答卷</span>
                            )}
                          </div>
                          <div style={{ fontSize: 12, color: '#8B96A8', marginTop: 2 }}>
                            {chinaDateTimeText(report.completedAt)} ·{' '}
                            {report.resultType === 'dimension'
                              ? report.summary || '维度结果'
                              : `${report.level || '-'}${report.score !== null ? `（${formatScore(report.score)} 分）` : ''}`}
                          </div>
                        </div>
                        <AdmChip label={rLv.label} color={rLv.color} bg={rLv.bg} size={11} />
                        {fSt && <AdmChip label={fSt.label} color={fSt.color} bg={fSt.bg} size={11} />}
                        <span style={{ fontSize: 12, color: '#1E4C9A' }}>{open ? '收起' : '展开'}</span>
                      </button>
                      {open && (
                        <div style={{ marginTop: 10, padding: '12px 14px', background: '#FAFBFC', borderRadius: 6 }}>
                          {report.dimensions.length > 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                              {report.dimensions.map((d) => {
                                const dLv = d.severity ? SEVERITY_META[d.severity] : UNGRADED_META;
                                return (
                                  <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5 }}>
                                    <span style={{ width: 96, color: '#4A5A78', flexShrink: 0 }}>{d.title}</span>
                                    <span style={{ width: 48, fontWeight: 600, color: '#0F2E5F' }}>{formatScore(d.score)}</span>
                                    <span style={{ flex: 1, color: '#4A5A78' }}>{d.level || '-'}</span>
                                    <AdmChip label={dLv.label} color={dLv.color} bg={dLv.bg} size={10} />
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div style={{ fontSize: 12.5, color: '#4A5A78', lineHeight: 1.7 }}>
                              {report.summary || report.level || '已完成测评'}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div style={admCard}>
            <AdmCardTitle
              title="③ 知识库学习记录"
              sub={
                respondent?.learning
                  ? `学习 ${respondent.learning.views} 次 · 完播音频 ${respondent.learning.completes} 次 · 累计约 ${respondent.learning.minutes} 分钟`
                  : '企业站心理图文阅读与音频播放记录'
              }
            />
            {detailError ? (
              <AdmEmpty text={detailError} />
            ) : !detail ? (
              <AdmEmpty text="正在加载学习记录..." />
            ) : detail.learningEvents.length === 0 ? (
              <AdmEmpty text="暂无知识库学习记录" />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {detail.learningEvents.slice(0, 30).map((ev, i) => (
                  <div
                    key={`${ev.contentId}-${ev.at}-${i}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '11px 0',
                      borderTop: i ? '1px solid #EEF1F5' : 'none',
                    }}
                  >
                    <span
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 6,
                        background: ev.contentType === 'audio' ? '#E9EFF8' : '#E5F5EE',
                        color: ev.contentType === 'audio' ? '#1E4C9A' : '#1F8F68',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <AdmIcon name="book" size={16} />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, color: '#0F2E5F', fontWeight: 500 }}>{ev.title}</div>
                      <div style={{ fontSize: 11.5, color: '#8B96A8', marginTop: 2 }}>
                        {ev.contentType === 'audio' ? '音频' : '图文'} · {LEARNING_ACTION_LABELS[ev.action]}
                        {ev.durationSec ? ` · ${Math.max(1, Math.round(ev.durationSec / 60))} 分钟` : ''}
                      </div>
                    </div>
                    <span style={{ fontSize: 11.5, color: '#8B96A8', whiteSpace: 'nowrap' }}>
                      {chinaDateTimeText(ev.at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={admCard}>
            <AdmCardTitle title="④ 人工标注与观察记录" sub="由连心心理运营团队维护（企业端只读查看）" />
            {detailError ? (
              <AdmEmpty text={detailError} />
            ) : !detail ? (
              <AdmEmpty text="正在加载标注记录..." />
            ) : detail.annotations.length === 0 ? (
              <AdmEmpty text="暂无人工标注记录" />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {detail.annotations.map((ann) => (
                  <div key={ann.id} style={{ padding: '12px 14px', background: '#FAFBFC', borderRadius: 6 }}>
                    {ann.tags.length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: ann.note ? 8 : 0 }}>
                        {ann.tags.map((t) => {
                          const col = tagColor(t, dataset.tagLibrary);
                          return (
                            <span
                              key={t}
                              style={{
                                fontSize: 12,
                                color: col,
                                background: `${col}14`,
                                padding: '3px 9px',
                                borderRadius: 4,
                                fontWeight: 500,
                              }}
                            >
                              {t}
                            </span>
                          );
                        })}
                      </div>
                    )}
                    {ann.note && (
                      <div style={{ fontSize: 13, color: '#1A2846', lineHeight: 1.75 }}>{ann.note}</div>
                    )}
                    <div style={{ fontSize: 11.5, color: '#8B96A8', marginTop: 6 }}>
                      — {ann.operatorName || '连心心理运营'} · {chinaDateTimeText(ann.createdAt)}
                      {ann.source ? ` · 来源：${ann.source}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              padding: '14px 16px',
              background: '#F4F7FC',
              border: '1px solid #D6E2F3',
              borderRadius: 6,
              fontSize: 12,
              color: '#4A5A78',
              lineHeight: 1.8,
            }}
          >
            <AdmIcon name="lock" size={14} color="#1E4C9A" />
            <div>
              企业管理后台为<b>纯只读视图</b>，展示员工档案概览、学习情况与运营标注，不含逐题作答内容与内部咨询跟进记录。
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
