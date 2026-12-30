'use client';

import { useMemo, useState } from 'react';

import {
  EMPTY_GROUP_VALUE,
  FOLLOW_UP_META,
  SEVERITY_KEYS,
  SEVERITY_META,
  UNGRADED_META,
  buildMonthlyTrend,
  chinaDateTimeText,
  chinaMonthKey,
  countSeverities,
  fieldValue,
  followUpStatusOf,
  formatPercent,
  groupRespondents,
  isOpenAlert,
  portraitGroupFields,
  ratio,
  severityRank,
  type ScopedDataset,
} from '@/lib/corp-admin-metrics';
import type { CorpAdminDataset } from '@/types/corp-admin';
import { AdmDonut, AdmTrendChart } from './charts';
import { AdmBar, AdmCardTitle, AdmChip, AdmEmpty, AdmIcon, AdmSeg, admCard, admLinkBtn } from './ui';

export default function AdmDashboard({
  dataset,
  scoped,
  goto,
  openAlert,
}: {
  dataset: CorpAdminDataset;
  scoped: ScopedDataset;
  goto: (k: 'report' | 'alerts' | 'archive' | 'tags') => void;
  openAlert: (id: string) => void;
}) {
  const { enterprise } = dataset;
  const severity = useMemo(() => countSeverities(scoped.respondents), [scoped.respondents]);
  const graded = severity.total - severity.none;
  const risk = severity.high + severity.mid;
  const target = enterprise.personnelEmployeeCount;
  const doneCount = scoped.respondents.filter((item) => item.status === 'done').length;
  const buildPct = target > 0 ? Math.round((scoped.respondents.length / target) * 1000) / 10 : 0;
  const thisMonth = chinaMonthKey(new Date().toISOString());
  const monthReports = scoped.reports.filter((r) => chinaMonthKey(r.completedAt) === thisMonth).length;

  const trend = useMemo(
    () => buildMonthlyTrend(scoped.reports, scoped.respondents, 6),
    [scoped.reports, scoped.respondents],
  );
  const respondentByKey = useMemo(
    () => new Map(dataset.respondents.map((item) => [item.key, item])),
    [dataset.respondents],
  );
  const openAlerts = useMemo(
    () =>
      scoped.reports
        .filter((report) => isOpenAlert(report))
        .sort(
          (left, right) =>
            severityRank(right.severity) - severityRank(left.severity) ||
            (right.completedAt || '').localeCompare(left.completedAt || ''),
        ),
    [scoped.reports],
  );

  const infoFields = useMemo(
    () => dataset.fields.filter((f) => ['dept', 'workLoc', 'category', 'post'].includes(f.id)).slice(0, 3),
    [dataset.fields],
  );

  const availableGroupFields = useMemo(
    () => portraitGroupFields(dataset.fields, enterprise.hasEmployeeInfoFieldConfigs),
    [dataset.fields, enterprise.hasEmployeeInfoFieldConfigs],
  );
  const [groupFieldId, setGroupFieldId] = useState(availableGroupFields[0]?.id || '');
  const activeFieldId = availableGroupFields.some((f) => f.id === groupFieldId)
    ? groupFieldId
    : availableGroupFields[0]?.id || '';
  const activeField = availableGroupFields.find((f) => f.id === activeFieldId) || null;
  const groupLimit = activeField?.options?.length
    ? Math.min(20, Math.max(8, activeField.options.length + 1))
    : 8;
  const groups = useMemo(
    () => (activeFieldId ? groupRespondents(scoped.respondents, activeFieldId, groupLimit) : []),
    [activeFieldId, groupLimit, scoped.respondents],
  );

  const okPct = severity.total > 0 ? `${Math.round((severity.ok / severity.total) * 100)}%` : '0%';
  const annotatedCount = dataset.respondents.filter((item) => item.annotationCount > 0).length;

  return (
    <div>
      <div className="adm-hero">
        <div
          style={{
            width: 40,
            height: 40,
            borderRadius: 8,
            background: 'rgba(255,255,255,.14)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <AdmIcon name="folder" size={20} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>
            员工心理档案建设 · {target > 0 ? `在册员工 ${target.toLocaleString()} 人` : '按实际参测员工统计'}
          </div>
          <div style={{ fontSize: 13, opacity: 0.85, marginTop: 4 }}>
            已有 {scoped.respondents.length.toLocaleString()} 人建档
            {target > 0 ? `（覆盖率 ${buildPct}%）` : ''} · 完成全部量表 {doneCount} 人 · 中高风险筛查 {risk} 人
          </div>
        </div>
        <button
          type="button"
          onClick={() => goto('archive')}
          style={{
            background: '#fff',
            color: '#1E4C9A',
            border: 'none',
            padding: '9px 16px',
            borderRadius: 4,
            fontSize: 13,
            fontWeight: 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flexShrink: 0,
            fontFamily: 'inherit',
          }}
        >
          查看员工档案 <AdmIcon name="chevron" size={14} />
        </button>
      </div>

      <div className="adm-grid-4">
        <div style={{ ...admCard, padding: '20px 22px', borderTop: '3px solid #1E4C9A' }}>
          <div style={{ fontSize: 13, color: '#4A5A78' }}>建档目标</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 10 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
              <span style={{ fontSize: 34, fontWeight: 700, color: '#0F2E5F', fontFamily: 'var(--font-serif)', lineHeight: 1 }}>
                {target > 0 ? target.toLocaleString() : '—'}
              </span>
              {target > 0 && <span style={{ fontSize: 13, color: '#8B96A8' }}>人</span>}
            </div>
            {target > 0 && (
              <div style={{ width: 84 }}>
                <AdmBar value={buildPct} color="#1F8F68" />
              </div>
            )}
          </div>
          {target > 0 && <div style={{ fontSize: 12, color: '#1F8F68', marginTop: 8 }}>建档覆盖 {buildPct}%</div>}
          <div style={{ fontSize: 12, color: '#8B96A8', marginTop: 8 }}>
            {target > 0
              ? `尚未开始 ${Math.max(0, target - dataset.roster.filter((i) => i.respondentKey).length)} 人`
              : '未生成人员表'}
          </div>
        </div>

        <div style={{ ...admCard, padding: '20px 22px', borderTop: '3px solid #1E4C9A' }}>
          <div style={{ fontSize: 13, color: '#4A5A78' }}>已建立心理档案</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, marginTop: 10 }}>
            <span style={{ fontSize: 34, fontWeight: 700, color: '#0F2E5F', fontFamily: 'var(--font-serif)', lineHeight: 1 }}>
              {scoped.respondents.length.toLocaleString()}
            </span>
            <span style={{ fontSize: 13, color: '#8B96A8' }}>人</span>
          </div>
          <div style={{ marginTop: 12, display: 'flex' }}>
            <AdmBar value={scoped.respondents.length > 0 ? (doneCount / scoped.respondents.length) * 100 : 0} />
          </div>
          <div style={{ fontSize: 12, color: '#8B96A8', marginTop: 8 }}>
            完成全部授权量表 {doneCount} 人（{formatPercent(ratio(doneCount, scoped.respondents.length))}）
          </div>
        </div>

        <div style={{ ...admCard, padding: '20px 22px', borderTop: '3px solid #1E4C9A' }}>
          <div style={{ fontSize: 13, color: '#4A5A78' }}>累计答卷</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, marginTop: 10 }}>
            <span style={{ fontSize: 34, fontWeight: 700, color: '#0F2E5F', fontFamily: 'var(--font-serif)', lineHeight: 1 }}>
              {scoped.reports.length.toLocaleString()}
            </span>
            <span style={{ fontSize: 13, color: '#8B96A8' }}>份</span>
          </div>
          <div style={{ fontSize: 12, color: '#4A5A78', marginTop: 12 }}>本月新增 {monthReports} 份</div>
          <div style={{ fontSize: 12, color: '#8B96A8', marginTop: 8 }}>
            当前授权 {dataset.enterprise.assessmentIds.length} 个专业量表
          </div>
        </div>

        <div style={{ ...admCard, padding: '20px 22px', borderTop: `3px solid ${risk > 0 ? '#C8161D' : '#1F8F68'}` }}>
          <div style={{ fontSize: 13, color: '#4A5A78' }}>提前筛查风险</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, marginTop: 10 }}>
            <span
              style={{
                fontSize: 34,
                fontWeight: 700,
                color: risk > 0 ? '#C8161D' : '#1F8F68',
                fontFamily: 'var(--font-serif)',
                lineHeight: 1,
              }}
            >
              {risk}
            </span>
            <span style={{ fontSize: 13, color: '#8B96A8' }}>人</span>
          </div>
          <div style={{ fontSize: 12, color: risk > 0 ? '#C8161D' : '#1F8F68', marginTop: 12 }}>
            高风险 {severity.high} · 中度 {severity.mid} · 一般关注 {severity.watch}
          </div>
          <div style={{ fontSize: 12, color: '#8B96A8', marginTop: 8 }}>
            中高风险占比 {formatPercent(ratio(risk, graded))}
          </div>
        </div>
      </div>

      <div className="adm-grid-wide" style={{ marginTop: 16 }}>
        <div style={admCard}>
          <AdmCardTitle
            title="月度答卷量与风险检出趋势"
            sub="柱：当月提交答卷数 · 线：中高风险检出率（近 6 个月）"
            right={
              <div style={{ display: 'flex', gap: 14, fontSize: 12, color: '#4A5A78' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <i style={{ width: 10, height: 10, background: '#1E4C9A', borderRadius: 2, display: 'inline-block' }} />
                  答卷数
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <i style={{ width: 14, height: 2, background: '#C26A0A', display: 'inline-block' }} />
                  中高风险检出率
                </span>
              </div>
            }
          />
          <AdmTrendChart points={trend} />
        </div>

        <div style={admCard}>
          <AdmCardTitle title="风险等级分布" sub={`基于范围内已建档的 ${severity.total.toLocaleString()} 人`} />
          {severity.total === 0 ? (
            <AdmEmpty text="当前时间范围内暂无答卷数据" />
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
              <AdmDonut
                size={150}
                thickness={20}
                center={okPct}
                sub="状态良好"
                segments={[
                  ...[...SEVERITY_KEYS].reverse().map((k) => ({ value: severity[k], color: SEVERITY_META[k].chart })),
                  { value: severity.none, color: UNGRADED_META.chart },
                ]}
              />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10, minWidth: 160 }}>
                {[...SEVERITY_KEYS].reverse().map((k) => (
                  <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: SEVERITY_META[k].chart, flexShrink: 0 }} />
                    <span style={{ color: '#4A5A78', flex: 1, whiteSpace: 'nowrap' }}>{SEVERITY_META[k].label}</span>
                    <span style={{ fontWeight: 600, color: '#0F2E5F' }}>{severity[k]}</span>
                    <span style={{ color: '#8B96A8', width: 46, textAlign: 'right' }}>
                      {formatPercent(ratio(severity[k], severity.total), 1)}
                    </span>
                  </div>
                ))}
                {severity.none > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: UNGRADED_META.chart, flexShrink: 0 }} />
                    <span style={{ color: '#4A5A78', flex: 1, whiteSpace: 'nowrap' }}>{UNGRADED_META.label}</span>
                    <span style={{ fontWeight: 600, color: '#0F2E5F' }}>{severity.none}</span>
                    <span style={{ color: '#8B96A8', width: 46, textAlign: 'right' }}>
                      {formatPercent(ratio(severity.none, severity.total), 1)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {availableGroupFields.length > 0 && (
        <div style={{ ...admCard, marginTop: 16 }}>
          <AdmCardTitle
            title="群体风险画像"
            sub="按员工基本信息维度分组查看 · 柱条为中高风险占比"
            right={
              <AdmSeg
                value={activeFieldId}
                onChange={setGroupFieldId}
                options={availableGroupFields.map((f) => [f.id, `按${f.label}`])}
              />
            }
          />
          {groups.length === 0 ? (
            <AdmEmpty text="当前时间范围内暂无分组样本" />
          ) : (
            <div className="adm-grid-portrait-2">
              {groups.map((group) => {
                const counts = countSeverities(group.items);
                const gGraded = counts.total - counts.none;
                const gRisk = counts.high + counts.mid;
                const rate = ratio(gRisk, gGraded);
                const pct = rate !== null ? Math.round(rate * 1000) / 10 : 0;
                const col = pct >= 25 ? '#C8161D' : pct >= 10 ? '#C26A0A' : '#1E4C9A';
                return (
                  <div
                    key={group.value}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '10px 14px',
                      background: '#FAFBFC',
                      borderRadius: 6,
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 13,
                          color: '#0F2E5F',
                          fontWeight: 500,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {group.value}
                      </div>
                      <div style={{ fontSize: 11, color: '#8B96A8', marginTop: 2 }}>
                        {group.items.length} 人建档 · 高风险 {counts.high} / 中度 {counts.mid} / 关注 {counts.watch}
                      </div>
                    </div>
                    <div style={{ width: 96, display: 'flex' }}>
                      <AdmBar value={pct} max={100} color={col} />
                    </div>
                    <span
                      style={{
                        width: 48,
                        fontSize: 13,
                        fontWeight: 700,
                        color: col,
                        textAlign: 'right',
                        fontFamily: 'var(--font-serif)',
                      }}
                    >
                      {formatPercent(rate, 0)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="adm-grid-wide" style={{ marginTop: 16 }}>
        <div style={admCard}>
          <AdmCardTitle
            title="待处理风险提醒（匿名）"
            sub="仅显示匿名编号与组织分组，员工身份由连心心理独立保管"
            right={
              <button type="button" onClick={() => goto('alerts')} style={admLinkBtn}>
                查看全部 <AdmIcon name="chevron" size={14} />
              </button>
            }
          />
          {openAlerts.length === 0 ? (
            <AdmEmpty text="当前没有待处理的风险提醒" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {openAlerts.slice(0, 5).map((report, i) => {
                const respondent = respondentByKey.get(report.respondentKey);
                const groupParts = respondent
                  ? infoFields
                      .map((f) => fieldValue(respondent, f.id))
                      .filter((v) => v !== EMPTY_GROUP_VALUE)
                  : [];
                const lv = report.severity ? SEVERITY_META[report.severity] : UNGRADED_META;
                const st = FOLLOW_UP_META[followUpStatusOf(report)];
                return (
                  <div
                    key={report.id}
                    onClick={() => openAlert(report.id)}
                    className="adm-row adm-alert-row"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '92px minmax(0,1fr) 110px 96px',
                      alignItems: 'center',
                      gap: 14,
                      padding: '14px 8px',
                      borderTop: i ? '1px solid #EEF1F5' : 'none',
                      cursor: 'pointer',
                      borderRadius: 4,
                    }}
                  >
                    <AdmChip label={lv.label} color={lv.color} bg={lv.bg} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, color: '#0F2E5F', fontWeight: 500 }}>
                        {groupParts.length > 0 ? groupParts.join(' · ') : report.assessmentTitle}
                      </div>
                      <div style={{ fontSize: 12, color: '#8B96A8', marginTop: 3 }}>
                        {report.alertCode} ·{' '}
                        {report.triggers.length > 0
                          ? report.triggers.map((t) => `${t.title} ${t.level}`).join('、')
                          : report.summary || report.assessmentTitle}
                      </div>
                    </div>
                    <AdmChip label={st.label} color={st.color} bg={st.bg} size={11} />
                    <div style={{ fontSize: 12, color: '#8B96A8', textAlign: 'right' }}>
                      {chinaDateTimeText(report.completedAt).slice(5)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div style={admCard}>
          <AdmCardTitle title="量表完成情况" sub="已建档员工在各授权量表上的完成进度" />
          {dataset.assessments.length === 0 ? (
            <AdmEmpty text="暂未配置授权量表" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {dataset.assessments.map((assessment) => {
                const completed = scoped.respondents.filter((r) => r.completedAssessmentIds.includes(assessment.id)).length;
                const reps = scoped.latest.filter((r) => r.assessmentId === assessment.id);
                const counts = countSeverities(reps);
                return (
                  <div key={assessment.id}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, marginBottom: 6 }}>
                      <span style={{ color: '#0F2E5F', fontWeight: 500 }}>
                        {assessment.title}
                        {!assessment.authorized && (
                          <span style={{ marginLeft: 6, fontSize: 11, color: '#8B96A8' }}>历史量表</span>
                        )}
                      </span>
                      <span style={{ fontSize: 12, color: '#8B96A8', whiteSpace: 'nowrap' }}>
                        {completed}/{scoped.respondents.length} 人 · 风险 {counts.high + counts.mid}
                      </span>
                    </div>
                    <AdmBar value={completed} max={Math.max(1, scoped.respondents.length)} />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div style={{ ...admCard, marginTop: 16 }}>
        <AdmCardTitle
          title="档案数据构成"
          sub="每份员工档案由心理测评、知识库学习与人工标注三类数据构成"
          right={
            <button type="button" onClick={() => goto('archive')} style={admLinkBtn}>
              进入员工档案 <AdmIcon name="chevron" size={14} />
            </button>
          }
        />
        <div className="adm-grid-3">
          {[
            {
              icon: 'report',
              title: '心理测评',
              v: `${scoped.reports.length.toLocaleString()} 份`,
              d: `已覆盖 ${scoped.respondents.length} 名员工 · 实时风险分级`,
              color: '#1E4C9A',
            },
            {
              icon: 'book',
              title: '知识库学习',
              v: `${dataset.learning.totalViews.toLocaleString()} 次`,
              d: `${dataset.learning.learnerCount} 人参与图文/音频学习 · 累计 ${dataset.learning.totalMinutes} 分钟`,
              color: '#1F8F68',
            },
            {
              icon: 'tag',
              title: '人工标注',
              v: `${annotatedCount.toLocaleString()} 人`,
              d: `由连心心理运营团队维护 · 累计 ${dataset.recentAnnotations.length} 条近期记录`,
              color: '#7A4FA3',
            },
          ].map((x) => (
            <div key={x.title} style={{ padding: 18, borderRadius: 6, background: '#FAFBFC' }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 6,
                  background: `${x.color}14`,
                  color: x.color,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <AdmIcon name={x.icon} size={18} />
              </div>
              <div style={{ fontSize: 14, fontWeight: 600, color: '#0F2E5F', marginTop: 14 }}>{x.title}</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: x.color, fontFamily: 'var(--font-serif)', marginTop: 4 }}>
                {x.v}
              </div>
              <div style={{ fontSize: 12, color: '#8B96A8', marginTop: 8, lineHeight: 1.7 }}>{x.d}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
