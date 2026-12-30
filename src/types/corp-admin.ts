/** 企业站管理员（纯只读）数据类型，与 backend-python build_enterprise_admin_dataset 一致。 */

export type Severity = "ok" | "watch" | "mid" | "high";
export type FollowUpStatus = "pending" | "engaged" | "following" | "resolved" | "dismissed";
export type EnterpriseResultType = "sum" | "dimension" | "match";
export type RespondentStatus = "done" | "doing" | "todo";

export interface CorpAdminEnterpriseMeta {
  id: string;
  companyName: string;
  siteName: string;
  slug: string;
  url: string;
  logoUrl: string;
  assessmentIds: string[];
  loginRequired: boolean;
  personnelEmployeeCount: number;
  personnelAdminCount: number;
  hideLibrary: boolean;
  hasEmployeeInfoFieldConfigs?: boolean;
}

export interface CorpAdminField {
  id: string;
  label: string;
  group: string;
  enabled: boolean;
  analysis?: boolean;
  required?: boolean;
  options?: string[];
}

export interface CorpAdminAssessmentDimension {
  id: string;
  title: string;
  levels: string[];
}

export interface CorpAdminAssessment {
  id: string;
  title: string;
  authorized: boolean;
  resultType: EnterpriseResultType | null;
  levels: string[];
  dimensions: CorpAdminAssessmentDimension[];
}

export interface CorpAdminPersonnel {
  id: number;
  username: string;
  empNo: string;
  realName: string;
}

export interface CorpAdminLearningStats {
  views: number;
  completes: number;
  minutes: number;
  lastAt: string | null;
}

export interface CorpAdminRespondent {
  key: string;
  personnel: CorpAdminPersonnel | null;
  name: string;
  empNo: string;
  displayName: string;
  info: Record<string, string>;
  firstAt: string | null;
  lastAt: string | null;
  reportCount: number;
  completedAssessmentIds: string[];
  completedCount: number;
  status: "done" | "doing";
  severity: Severity | null;
  tags: string[];
  annotationCount: number;
  lastAnnotatedAt: string | null;
  lastNote: string;
  lastNoteBy: string;
  lastNoteAt: string | null;
  learning: CorpAdminLearningStats | null;
}

export interface CorpAdminReportDimension {
  id: string;
  title: string;
  score: number | null;
  level: string;
  severity: Severity | null;
}

export interface CorpAdminReportTrigger {
  title: string;
  level: string;
  score: number | null;
  severity: Severity;
}

export interface CorpAdminFollowUp {
  status: FollowUpStatus;
  updatedAt: string | null;
}

export interface CorpAdminReportItem {
  id: string;
  alertCode: string;
  respondentKey: string;
  assessmentId: string;
  assessmentVersion: number;
  assessmentTitle: string;
  scoringType: string;
  completedAt: string | null;
  summary: string;
  resultType: EnterpriseResultType | null;
  score: number | null;
  level: string;
  dimensions: CorpAdminReportDimension[];
  autoSeverity: Severity | null;
  severity: Severity | null;
  triggers: CorpAdminReportTrigger[];
  isLatest: boolean;
  followUp: CorpAdminFollowUp | null;
}

export interface CorpAdminRosterItem {
  personnelId: number;
  username: string;
  empNo: string;
  realName: string;
  respondentKey: string | null;
  info?: Record<string, string>;
}

export interface CorpAdminLearningContent {
  contentType: "article" | "audio";
  contentId: string;
  title: string;
  views: number;
  completes: number;
  learners: number;
  minutes: number;
}

export interface CorpAdminLearningSummary {
  totalViews: number;
  learnerCount: number;
  linkedLearnerCount: number;
  totalMinutes: number;
  articleViews: number;
  audioPlays: number;
  topContents: CorpAdminLearningContent[];
}

export interface CorpAdminTagGroup {
  name: string;
  color: string;
  tags: string[];
}

export interface CorpAdminAnnotation {
  id: number;
  respondentKey: string;
  respondentName: string;
  tags: string[];
  note: string;
  source: string;
  operatorName: string;
  createdAt: string | null;
}

export interface CorpAdminDataset {
  enterprise: CorpAdminEnterpriseMeta;
  generatedAt: string;
  fields: CorpAdminField[];
  assessments: CorpAdminAssessment[];
  respondents: CorpAdminRespondent[];
  reports: CorpAdminReportItem[];
  roster: CorpAdminRosterItem[];
  learning: CorpAdminLearningSummary;
  tagLibrary: CorpAdminTagGroup[];
  recentAnnotations: CorpAdminAnnotation[];
  followUpStatuses: Array<{ value: FollowUpStatus; label: string }>;
}

export interface CorpAdminLearningEventItem {
  contentType: "article" | "audio";
  contentId: string;
  title: string;
  action: "view" | "read" | "play" | "complete";
  durationSec: number | null;
  at: string | null;
}

export interface CorpAdminRespondentDetail {
  key: string;
  annotations: CorpAdminAnnotation[];
  learningEvents: CorpAdminLearningEventItem[];
}
