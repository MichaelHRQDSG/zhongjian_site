/**
 * 企业站管理后台（纯只读）的纯计算逻辑，复用 admin-web 企业数据口径并适配蓝金主题。
 */
import type {
  CorpAdminAssessment,
  CorpAdminDataset,
  CorpAdminField,
  CorpAdminReportItem,
  CorpAdminRespondent,
  CorpAdminRosterItem,
  FollowUpStatus,
  RespondentStatus,
  Severity,
} from "@/types/corp-admin";

export const ADM_P = {
  primary: "#1E4C9A",
  dark: "#0F2E5F",
  deep: "#0A1E42",
  accent: "#C8161D",
  warm: "#F5EFE6",
};

export const SEVERITY_KEYS: Severity[] = ["high", "mid", "watch", "ok"];

export const SEVERITY_META: Record<
  Severity,
  { label: string; short: string; color: string; bg: string; chart: string; rank: number }
> = {
  high: { label: "高风险", short: "高", color: "#C8161D", bg: "#FCEBEC", chart: "#C8161D", rank: 3 },
  mid: { label: "中度风险", short: "中", color: "#C26A0A", bg: "#FDF1E3", chart: "#E08A2E", rank: 2 },
  watch: { label: "一般关注", short: "关注", color: "#9A7B0A", bg: "#FAF5DF", chart: "#E3C34D", rank: 1 },
  ok: { label: "状态良好", short: "良好", color: "#1F8F68", bg: "#E5F5EE", chart: "#1F8F68", rank: 0 },
};

export const UNGRADED_META = {
  label: "未分级",
  short: "未分级",
  color: "#6B7890",
  bg: "#EEF1F5",
  chart: "#C5CEDB",
};

export const FOLLOW_UP_META: Record<FollowUpStatus, { label: string; color: string; bg: string; closed: boolean }> = {
  pending: { label: "待联系", color: "#C8161D", bg: "#FCEBEC", closed: false },
  engaged: { label: "EAP 已介入", color: "#1E4C9A", bg: "#E9EFF8", closed: false },
  following: { label: "跟进中", color: "#C26A0A", bg: "#FDF1E3", closed: false },
  resolved: { label: "已缓解", color: "#1F8F68", bg: "#E5F5EE", closed: true },
  dismissed: { label: "无需跟进", color: "#6B7890", bg: "#EEF1F5", closed: true },
};

export const FOLLOW_UP_KEYS: FollowUpStatus[] = ["pending", "engaged", "following", "resolved", "dismissed"];

export const RESPONDENT_STATUS_META: Record<RespondentStatus, { label: string; color: string; bg: string }> = {
  done: { label: "已完成", color: "#1F8F68", bg: "#E5F5EE" },
  doing: { label: "进行中", color: "#1E4C9A", bg: "#E9EFF8" },
  todo: { label: "未开始", color: "#4A5A78", bg: "#EEF0F4" },
};

export type PeriodKey = "all" | "30" | "90" | "180" | "365";

export const PERIOD_OPTIONS: Array<{ value: PeriodKey; label: string }> = [
  { value: "all", label: "全部时间" },
  { value: "30", label: "近 30 天" },
  { value: "90", label: "近 90 天" },
  { value: "180", label: "近 180 天" },
  { value: "365", label: "近一年" },
];

export const EMPTY_GROUP_VALUE = "未填写";
export const OTHER_GROUP_VALUE = "其他";

const CHINA_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function severityRank(value: Severity | null | undefined): number {
  return value ? SEVERITY_META[value].rank : -1;
}

export function maxSeverity(values: Array<Severity | null | undefined>): Severity | null {
  let best: Severity | null = null;
  for (const value of values) {
    if (value && severityRank(value) > severityRank(best)) {
      best = value;
    }
  }
  return best;
}

export function isRiskSeverity(value: Severity | null | undefined) {
  return value === "high" || value === "mid";
}

export function isFlaggedSeverity(value: Severity | null | undefined) {
  return value === "high" || value === "mid" || value === "watch";
}

export function followUpStatusOf(report: Pick<CorpAdminReportItem, "followUp">): FollowUpStatus {
  return report.followUp?.status || "pending";
}

export function isOpenAlert(report: Pick<CorpAdminReportItem, "severity" | "followUp">) {
  return isRiskSeverity(report.severity) && !FOLLOW_UP_META[followUpStatusOf(report)].closed;
}

export function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const normalized = /(?:z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : `${value}Z`;
  const time = Date.parse(normalized);
  return Number.isNaN(time) ? null : time;
}

export function chinaMonthKey(value: string | null | undefined): string | null {
  const time = parseTime(value);
  if (time === null) return null;
  const china = new Date(time + CHINA_OFFSET_MS);
  return `${china.getUTCFullYear()}-${String(china.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function chinaDateText(value: string | null | undefined): string {
  const time = parseTime(value);
  if (time === null) return "-";
  const china = new Date(time + CHINA_OFFSET_MS);
  return `${china.getUTCFullYear()}-${String(china.getUTCMonth() + 1).padStart(2, "0")}-${String(
    china.getUTCDate(),
  ).padStart(2, "0")}`;
}

export function chinaDateTimeText(value: string | null | undefined): string {
  const time = parseTime(value);
  if (time === null) return "-";
  const china = new Date(time + CHINA_OFFSET_MS);
  return `${chinaDateText(value)} ${String(china.getUTCHours()).padStart(2, "0")}:${String(
    china.getUTCMinutes(),
  ).padStart(2, "0")}`;
}

export function periodStart(period: PeriodKey, now: number = Date.now()): number | null {
  if (period === "all") return null;
  return now - Number(period) * DAY_MS;
}

export function filterByPeriod<T extends { completedAt: string | null }>(
  items: T[],
  period: PeriodKey,
  now: number = Date.now(),
): T[] {
  const start = periodStart(period, now);
  if (start === null) return items;
  return items.filter((item) => {
    const time = parseTime(item.completedAt);
    return time !== null && time >= start;
  });
}

export function latestReports(reports: CorpAdminReportItem[]): CorpAdminReportItem[] {
  const latest = new Map<string, CorpAdminReportItem>();
  for (const report of reports) {
    const key = `${report.respondentKey}::${report.assessmentId}`;
    const current = latest.get(key);
    if (!current || (parseTime(report.completedAt) ?? 0) >= (parseTime(current.completedAt) ?? 0)) {
      latest.set(key, report);
    }
  }
  return [...latest.values()];
}

export interface ScopedDataset {
  reports: CorpAdminReportItem[];
  latest: CorpAdminReportItem[];
  respondents: CorpAdminRespondent[];
  severityByKey: Map<string, Severity | null>;
}

export function scopeDataset(dataset: CorpAdminDataset, period: PeriodKey, now: number = Date.now()): ScopedDataset {
  const reports = filterByPeriod(dataset.reports, period, now);
  const latest = latestReports(reports);
  const severityByKey = new Map<string, Severity | null>();
  for (const report of latest) {
    severityByKey.set(report.respondentKey, maxSeverity([severityByKey.get(report.respondentKey), report.severity]));
  }
  const respondents = dataset.respondents
    .filter((respondent) => severityByKey.has(respondent.key))
    .map((respondent) => ({ ...respondent, severity: severityByKey.get(respondent.key) ?? null }));
  return { reports, latest, respondents, severityByKey };
}

export interface SeverityCounts {
  high: number;
  mid: number;
  watch: number;
  ok: number;
  none: number;
  total: number;
}

export function countSeverities(items: Array<{ severity: Severity | null }>): SeverityCounts {
  const counts: SeverityCounts = { high: 0, mid: 0, watch: 0, ok: 0, none: 0, total: items.length };
  for (const item of items) {
    if (item.severity) counts[item.severity] += 1;
    else counts.none += 1;
  }
  return counts;
}

export function ratio(part: number, total: number): number | null {
  return total > 0 ? part / total : null;
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  const percent = Math.round(value * 100 * 10 ** digits) / 10 ** digits;
  return `${percent}%`;
}

export function formatScore(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  return String(Math.round(value * 100) / 100);
}

export interface TrendPoint {
  key: string;
  label: string;
  reports: number;
  newRespondents: number;
  riskRate: number | null;
}

export function buildMonthlyTrend(
  reports: CorpAdminReportItem[],
  respondents: Array<Pick<CorpAdminRespondent, "firstAt">>,
  months = 6,
  now: number = Date.now(),
): TrendPoint[] {
  const china = new Date(now + CHINA_OFFSET_MS);
  const points: TrendPoint[] = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(china.getUTCFullYear(), china.getUTCMonth() - offset, 1));
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    points.push({ key, label: `${date.getUTCMonth() + 1}月`, reports: 0, newRespondents: 0, riskRate: null });
  }
  const byKey = new Map(points.map((point) => [point.key, point]));
  const graded = new Map<string, { graded: number; risk: number }>();
  for (const report of reports) {
    const key = chinaMonthKey(report.completedAt);
    const point = key ? byKey.get(key) : undefined;
    if (!point || !key) continue;
    point.reports += 1;
    if (report.severity) {
      const bucket = graded.get(key) || { graded: 0, risk: 0 };
      bucket.graded += 1;
      if (isRiskSeverity(report.severity)) bucket.risk += 1;
      graded.set(key, bucket);
    }
  }
  for (const respondent of respondents) {
    const key = chinaMonthKey(respondent.firstAt);
    const point = key ? byKey.get(key) : undefined;
    if (point) point.newRespondents += 1;
  }
  for (const point of points) {
    const bucket = graded.get(point.key);
    point.riskRate = bucket ? ratio(bucket.risk, bucket.graded) : null;
  }
  return points;
}

export function fieldValue(respondent: Pick<CorpAdminRespondent, "info">, fieldId: string): string {
  return (respondent.info?.[fieldId] || "").trim() || EMPTY_GROUP_VALUE;
}

export function groupableFields(fields: CorpAdminField[]): CorpAdminField[] {
  const preferred = ["dept", "workLoc", "category", "post", "age", "gender", "edu", "livingStatus", "hasFamily"];
  const excluded = new Set(["name", "empNo", "joinDate"]);
  const analysisFields = fields.filter((field) => field.enabled && field.analysis);
  const analysisIds = new Set(analysisFields.map((field) => field.id));
  const others = fields
    .filter((field) => !analysisIds.has(field.id) && !excluded.has(field.id))
    .sort((left, right) => {
      const leftIndex = preferred.indexOf(left.id);
      const rightIndex = preferred.indexOf(right.id);
      return (leftIndex < 0 ? 99 : leftIndex) - (rightIndex < 0 ? 99 : rightIndex);
    });
  return [...analysisFields, ...others];
}

/** 企业站管理后台「群体风险画像」维度：有勾选分析项时展示全部已勾选分析项，否则沿用默认分组字段。 */
export function portraitGroupFields(
  fields: CorpAdminField[],
  hasEmployeeInfoFieldConfigs?: boolean,
): CorpAdminField[] {
  const configured = fields.filter((field) => field.enabled && field.analysis);
  if (configured.length > 0) return configured;
  if (hasEmployeeInfoFieldConfigs) return [];
  return groupableFields(fields).slice(0, 4);
}

export interface GroupBucket<T> {
  value: string;
  items: T[];
}

export function groupRespondents<T extends Pick<CorpAdminRespondent, "info">>(
  respondents: T[],
  fieldId: string,
  limit = 12,
): GroupBucket<T>[] {
  const groups = new Map<string, T[]>();
  for (const respondent of respondents) {
    const value = fieldValue(respondent, fieldId);
    const list = groups.get(value) || [];
    list.push(respondent);
    groups.set(value, list);
  }
  const sorted = [...groups.entries()]
    .map(([value, items]) => ({ value, items }))
    .sort((left, right) => {
      if (left.value === EMPTY_GROUP_VALUE) return 1;
      if (right.value === EMPTY_GROUP_VALUE) return -1;
      return right.items.length - left.items.length || left.value.localeCompare(right.value, "zh-CN");
    });
  if (sorted.length <= limit) return sorted;
  const head = sorted.slice(0, limit - 1);
  const rest = sorted.slice(limit - 1).flatMap((group) => group.items);
  return [...head, { value: OTHER_GROUP_VALUE, items: rest }];
}

export interface MetricColumn {
  key: string;
  assessmentId: string;
  dimensionId: string | null;
  title: string;
  subtitle: string;
}

export function metricColumns(assessments: CorpAdminAssessment[], latest: CorpAdminReportItem[]): MetricColumn[] {
  const withData = new Set(latest.map((report) => report.assessmentId));
  const columns: MetricColumn[] = [];
  for (const assessment of assessments) {
    if (!withData.has(assessment.id) || assessment.resultType === "match") continue;
    if (assessment.resultType === "dimension" && assessment.dimensions.length > 0) {
      for (const dimension of assessment.dimensions) {
        columns.push({
          key: `${assessment.id}::${dimension.id}`,
          assessmentId: assessment.id,
          dimensionId: dimension.id,
          title: dimension.title,
          subtitle: assessment.title,
        });
      }
    } else {
      columns.push({
        key: assessment.id,
        assessmentId: assessment.id,
        dimensionId: null,
        title: assessment.title,
        subtitle: "总分",
      });
    }
  }
  return columns;
}

export interface MetricCell {
  n: number;
  flagged: number;
  flaggedRate: number | null;
  graded: number;
  avgScore: number | null;
}

export function metricCell(reports: CorpAdminReportItem[], column: MetricColumn): MetricCell {
  let n = 0;
  let flagged = 0;
  let graded = 0;
  let scoreSum = 0;
  let scoreCount = 0;
  for (const report of reports) {
    if (report.assessmentId !== column.assessmentId) continue;
    let severity: Severity | null;
    let score: number | null;
    if (column.dimensionId) {
      const dimension = report.dimensions.find((item) => item.id === column.dimensionId);
      if (!dimension) continue;
      severity = dimension.severity;
      score = dimension.score;
    } else {
      severity = report.severity;
      score = report.score;
    }
    n += 1;
    if (severity) {
      graded += 1;
      if (isFlaggedSeverity(severity)) flagged += 1;
    }
    if (typeof score === "number") {
      scoreSum += score;
      scoreCount += 1;
    }
  }
  return {
    n,
    flagged,
    graded,
    flaggedRate: graded > 0 ? flagged / graded : null,
    avgScore: scoreCount > 0 ? scoreSum / scoreCount : null,
  };
}

export interface GroupComparisonRow {
  value: string;
  count: number;
  risk: number;
  riskRate: number | null;
  severity: SeverityCounts;
  cells: Record<string, MetricCell>;
}

export function buildGroupComparison(
  respondents: CorpAdminRespondent[],
  latest: CorpAdminReportItem[],
  fieldId: string,
  columns: MetricColumn[],
  limit = 12,
): GroupComparisonRow[] {
  const reportsByKey = new Map<string, CorpAdminReportItem[]>();
  for (const report of latest) {
    const list = reportsByKey.get(report.respondentKey) || [];
    list.push(report);
    reportsByKey.set(report.respondentKey, list);
  }
  return groupRespondents(respondents, fieldId, limit).map((group) => {
    const reports = group.items.flatMap((respondent) => reportsByKey.get(respondent.key) || []);
    const severity = countSeverities(group.items);
    const graded = severity.total - severity.none;
    const risk = severity.high + severity.mid;
    const cells: Record<string, MetricCell> = {};
    for (const column of columns) {
      cells[column.key] = metricCell(reports, column);
    }
    return {
      value: group.value,
      count: group.items.length,
      risk,
      riskRate: ratio(risk, graded),
      severity,
      cells,
    };
  });
}

export interface LevelCount {
  level: string;
  count: number;
  severity: Severity | null;
}

function orderLevels(counts: Map<string, LevelCount>, preferred: string[]): LevelCount[] {
  const items = [...counts.values()];
  return items.sort((left, right) => {
    const leftIndex = preferred.indexOf(left.level);
    const rightIndex = preferred.indexOf(right.level);
    if (leftIndex >= 0 || rightIndex >= 0) {
      return (leftIndex < 0 ? 999 : leftIndex) - (rightIndex < 0 ? 999 : rightIndex);
    }
    return severityRank(left.severity) - severityRank(right.severity) || right.count - left.count;
  });
}

export interface DimensionStats {
  id: string;
  title: string;
  n: number;
  avgScore: number | null;
  minScore: number | null;
  maxScore: number | null;
  flaggedRate: number | null;
  levels: LevelCount[];
}

export interface AssessmentStats {
  assessment: CorpAdminAssessment;
  n: number;
  avgScore: number | null;
  minScore: number | null;
  maxScore: number | null;
  levels: LevelCount[];
  severity: SeverityCounts;
  dimensions: DimensionStats[];
}

function scoreStats(values: number[]) {
  if (values.length === 0) return { avgScore: null, minScore: null, maxScore: null };
  const sum = values.reduce((total, value) => total + value, 0);
  return {
    avgScore: sum / values.length,
    minScore: Math.min(...values),
    maxScore: Math.max(...values),
  };
}

export function buildAssessmentStats(assessment: CorpAdminAssessment, latest: CorpAdminReportItem[]): AssessmentStats {
  const reports = latest.filter((report) => report.assessmentId === assessment.id);
  const levelCounts = new Map<string, LevelCount>();
  const scores: number[] = [];
  for (const report of reports) {
    const level = report.level || (report.resultType === "dimension" ? "" : "未分级");
    if (level) {
      const entry = levelCounts.get(level) || { level, count: 0, severity: report.autoSeverity };
      entry.count += 1;
      levelCounts.set(level, entry);
    }
    if (typeof report.score === "number") scores.push(report.score);
  }
  const dimensions: DimensionStats[] = assessment.dimensions.map((dimension) => {
    const dimensionLevels = new Map<string, LevelCount>();
    const dimensionScores: number[] = [];
    let n = 0;
    let graded = 0;
    let flagged = 0;
    for (const report of reports) {
      const item = report.dimensions.find((entry) => entry.id === dimension.id);
      if (!item) continue;
      n += 1;
      if (typeof item.score === "number") dimensionScores.push(item.score);
      if (item.severity) {
        graded += 1;
        if (isFlaggedSeverity(item.severity)) flagged += 1;
      }
      const level = item.level || "未分级";
      const entry = dimensionLevels.get(level) || { level, count: 0, severity: item.severity };
      entry.count += 1;
      dimensionLevels.set(level, entry);
    }
    return {
      id: dimension.id,
      title: dimension.title,
      n,
      ...scoreStats(dimensionScores),
      flaggedRate: graded > 0 ? flagged / graded : null,
      levels: orderLevels(dimensionLevels, dimension.levels),
    };
  });
  return {
    assessment,
    n: reports.length,
    ...scoreStats(scores),
    levels: orderLevels(levelCounts, assessment.levels),
    severity: countSeverities(reports),
    dimensions,
  };
}

export interface Finding {
  tone: "risk" | "good" | "info";
  title: string;
  body: string;
}

export function buildFindings(input: {
  dataset: CorpAdminDataset;
  scoped: ScopedDataset;
  groupField: CorpAdminField | null;
  groupRows: GroupComparisonRow[];
  columns: MetricColumn[];
  overallCells: Record<string, MetricCell>;
}): Finding[] {
  const { dataset, scoped, groupField, groupRows, columns, overallCells } = input;
  const findings: Finding[] = [];
  const severity = countSeverities(scoped.respondents);
  const graded = severity.total - severity.none;
  const target = dataset.enterprise.personnelEmployeeCount;
  const coverage = target > 0 ? `，占在册人员表 ${target} 人的 ${formatPercent(ratio(scoped.respondents.length, target))}` : "";
  findings.push({
    tone: "info",
    title: `样本 ${scoped.respondents.length} 人 · 答卷 ${scoped.reports.length} 份`,
    body: `统计范围内共有 ${scoped.respondents.length} 名员工完成填写${coverage}；${
      severity.none > 0
        ? `${graded} 人的结果已按量表等级自动分级，另有 ${severity.none} 人填写的量表未区分风险等级`
        : "所有人的结果均已按量表等级自动分级"
    }。`,
  });

  const risk = severity.high + severity.mid;
  if (risk > 0) {
    const open = scoped.reports.filter((report) => isOpenAlert(report)).length;
    findings.push({
      tone: "risk",
      title: `${risk} 人处于中高风险，EAP 持续跟进中`,
      body: `高风险 ${severity.high} 人、中度风险 ${severity.mid} 人，占可分级人数的 ${formatPercent(ratio(risk, graded))}；当前仍有 ${open} 例风险提醒处于跟进中。`,
    });
  } else if (graded > 0) {
    findings.push({
      tone: "good",
      title: "未发现中高风险个案",
      body: `可分级的 ${graded} 人中没有中度及以上风险，一般关注 ${severity.watch} 人，建议保持例行关怀与定期复测。`,
    });
  }

  const ranked = columns
    .map((column) => ({ column, cell: overallCells[column.key] }))
    .filter((item) => item.cell && item.cell.graded >= 3 && item.cell.flaggedRate !== null)
    .sort((left, right) => (right.cell.flaggedRate ?? 0) - (left.cell.flaggedRate ?? 0));
  if (ranked.length > 0 && (ranked[0].cell.flaggedRate ?? 0) > 0) {
    const top = ranked[0];
    findings.push({
      tone: "risk",
      title: `「${top.column.title}」是当前最突出的关注点`,
      body: `${top.column.subtitle === "总分" ? top.column.title : `${top.column.subtitle} · ${top.column.title}`}中一般关注及以上的比例为 ${formatPercent(top.cell.flaggedRate)}（${top.cell.flagged}/${top.cell.graded}），平均分 ${formatScore(top.cell.avgScore)}。`,
    });
  }

  if (groupField) {
    const comparable = groupRows.filter(
      (row) => row.value !== EMPTY_GROUP_VALUE && row.value !== OTHER_GROUP_VALUE && row.count >= 3 && row.riskRate !== null,
    );
    if (comparable.length >= 2) {
      const sorted = [...comparable].sort((left, right) => (right.riskRate ?? 0) - (left.riskRate ?? 0));
      const worst = sorted[0];
      const best = sorted[sorted.length - 1];
      const overall = ratio(risk, graded);
      if ((worst.riskRate ?? 0) > 0) {
        findings.push({
          tone: "risk",
          title: `${groupField.label}「${worst.value}」需重点关注`,
          body: `该组 ${worst.count} 人中有 ${worst.risk} 人处于中高风险，比例 ${formatPercent(worst.riskRate)}，整体为 ${formatPercent(overall)}。`,
        });
      }
      if (best.value !== worst.value) {
        findings.push({
          tone: "good",
          title: `${groupField.label}「${best.value}」整体状态较好`,
          body: `该组 ${best.count} 人中风险比例 ${formatPercent(best.riskRate)}，可作为其他分组的对标样本。`,
        });
      }
    }
  }

  if (dataset.learning.totalViews > 0) {
    findings.push({
      tone: "info",
      title: `知识库累计学习 ${dataset.learning.totalViews} 次`,
      body: `${dataset.learning.learnerCount} 人参与心理图文阅读或音频练习，累计约 ${dataset.learning.totalMinutes} 分钟。`,
    });
  }
  return findings;
}

export interface ArchiveRow {
  key: string;
  respondent: CorpAdminRespondent | null;
  roster: CorpAdminRosterItem | null;
  displayName: string;
  empNo: string;
  username: string;
  info: Record<string, string>;
  status: RespondentStatus;
  severity: Severity | null;
  tags: string[];
  lastAt: string | null;
}

export function buildArchiveRows(dataset: CorpAdminDataset): ArchiveRow[] {
  const rosterByKey = new Map<string, CorpAdminRosterItem>();
  for (const person of dataset.roster) {
    rosterByKey.set(`p${person.personnelId}`, person);
  }
  const rows: ArchiveRow[] = dataset.respondents.map((respondent) => ({
    key: respondent.key,
    respondent,
    roster: rosterByKey.get(respondent.key) || null,
    displayName: respondent.displayName,
    empNo: respondent.empNo,
    username: respondent.personnel?.username || "",
    info: respondent.info,
    status: respondent.status,
    severity: respondent.severity,
    tags: respondent.tags,
    lastAt: respondent.lastAt,
  }));
  for (const person of dataset.roster) {
    if (person.respondentKey) continue;
    rows.push({
      key: `p${person.personnelId}`,
      respondent: null,
      roster: person,
      displayName: person.realName || person.username,
      empNo: person.empNo,
      username: person.username,
      info: person.info || {},
      status: "todo",
      severity: null,
      tags: [],
      lastAt: null,
    });
  }
  return rows;
}

export function matchesKeyword(row: ArchiveRow, keyword: string): boolean {
  const normalized = keyword.trim().toLowerCase();
  if (!normalized) return true;
  const haystack = [
    row.displayName,
    row.empNo,
    row.username,
    ...Object.values(row.info),
    ...row.tags,
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(normalized);
}

export function tagColor(tag: string, groups: CorpAdminDataset["tagLibrary"]): string {
  return groups.find((group) => group.tags.includes(tag))?.color || "#4A5A78";
}

export function tagUsage(respondents: Array<Pick<CorpAdminRespondent, "tags">>): Map<string, number> {
  const usage = new Map<string, number>();
  for (const respondent of respondents) {
    for (const tag of respondent.tags) {
      usage.set(tag, (usage.get(tag) || 0) + 1);
    }
  }
  return usage;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
