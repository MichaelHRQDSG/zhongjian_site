import {
  resolveApiBaseUrl,
  resolveBrowserApiBaseUrl,
  resolvePublicBaseUrl,
} from "@/lib/backend-env";
import type {
  EmployeeInfoFieldConfig,
  EmployeeInfoFieldConfigMap,
} from "@/lib/enterprise-employee-info";
import type { VisualAssessmentInput } from "@/lib/report-visual-model";
import {
  normalizeDemographicQuestions,
  type DemographicAnswers,
  type DemographicQuestion,
} from "@/lib/onboarding-demographics";

export interface SiteHeroSlide {
  imageUrl: string;
  title: string;
  desc: string;
}

export interface SiteBranding {
  companyName: string;
  siteName: string;
  logoUrl: string;
  slogan: string;
  /** EAP 首页心理测评入口文案（导航 + 主按钮） */
  onboardingEntryLabel: string;
  /** EAP 首页右侧三张轮播 */
  heroSlides: SiteHeroSlide[];
  /** 仅定制化企业：为 true 时隐藏预约心理咨询及相关图片 */
  hideConsultation?: boolean;
  /** 仅定制化企业：为 true 时隐藏心理知识库（图文与音频） */
  hideLibrary?: boolean;
}

export interface CustomEmployeeInfoField {
  id: string;
  label: string;
}

export type EnterpriseQuestionInputType = "choice" | "text" | "number";
export type EnterpriseScoreMode = "filled" | "value";

export interface EnterpriseQuestionValidation {
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
}

export interface EnterpriseOptionFollowUp {
  inputType: "text" | "number";
  label?: string;
  required?: boolean;
  scoreMode?: EnterpriseScoreMode;
  completedScore?: number;
  emptyScore?: number;
  validation?: EnterpriseQuestionValidation;
}

/** 选项多追问中的单个追问字段。 */
export interface EnterpriseOptionFollowUpField extends EnterpriseOptionFollowUp {
  id: string;
}

export type EnterpriseOptionFollowUpAggregate = "sum";

/** 题目条件显隐规则：当引用的前置选择题未答或未命中条件时隐藏并跳过本题。 */
export interface EnterpriseQuestionVisibilityRule {
  questionId: string;
  operator: "in" | "not_in";
  optionIds: string[];
}

/** 选择题单个选项的作答：无追问的选项为选项 ID，有追问的选项带上填写内容。 */
export type EnterpriseChoiceAnswer =
  | string
  | {
      optionId: string;
      followUp?: string | number;
      followUps?: Record<string, string | number>;
    };

export type EnterpriseAnswerValue =
  | EnterpriseChoiceAnswer
  /** 多选题：按题目选项顺序排列的已选项 */
  | EnterpriseChoiceAnswer[]
  | { text: string }
  | { number: number };

/** 结果页可视化需要的计分结构（区间、维度、总分、匹配结果、组合来源）。 */
type EnterpriseAssessmentReportStructure = Pick<
  VisualAssessmentInput,
  | "scoringType"
  | "scoringPreset"
  | "scoreRanges"
  | "dimensions"
  | "totalScore"
  | "matchResults"
  | "composedFrom"
  | "sourceReports"
>;

export interface EnterpriseSessionUser {
  id?: number;
  username?: string;
  role?: string;
  realName?: string;
  empNo?: string;
}

export interface EnterpriseAssessmentPayload extends SiteBranding {
  slug: string;
  loginRequired?: boolean;
  authenticated?: boolean;
  sessionUser?: EnterpriseSessionUser | null;
  /** 企业链接需展示的员工基本信息字段 ID；未返回时前端按全部字段处理 */
  employeeInfoFields?: string[];
  /** 仅当前企业新增的字段定义，未勾选的不会出现在 employeeInfoFields 里 */
  customEmployeeInfoFields?: CustomEmployeeInfoField[];
  /** 员工信息逐字段配置：分析项（含自定义下拉选项）与必填项 */
  employeeInfoFieldConfigs?: EmployeeInfoFieldConfigMap | null;
  articles?: unknown;
  assessments: Array<EnterpriseAssessmentReportStructure & {
    id: string;
    version?: number;
    title: string;
    subtitle?: string;
    instructions?: string;
    description?: string;
    reportIntro?: string;
    features?: string;
    disclaimer?: string;
    duration: number;
    /** 量表自带的人口学题：答题前填写，可决定按哪套计分方案计分 */
    demographicQuestions?: DemographicQuestion[];
    questions: Array<{
      id: string;
      text: string;
      helpText?: string;
      required?: boolean;
      inputType?: EnterpriseQuestionInputType;
      /** 选择题是否多选；缺省为单选 */
      multiple?: boolean;
      scoreMode?: EnterpriseScoreMode;
      completedScore?: number;
      emptyScore?: number;
      validation?: EnterpriseQuestionValidation;
      visibleWhen?: EnterpriseQuestionVisibilityRule;
      options: Array<{
        id: string;
        text: string;
        value?: number;
        followUp?: EnterpriseOptionFollowUp;
        followUps?: EnterpriseOptionFollowUpField[];
        followUpAggregate?: EnterpriseOptionFollowUpAggregate;
      }>;
    }>;
  }>;
}

export interface EnterpriseReportSubmitItem {
  clientSubmissionId: string;
  assessmentId: string;
  assessmentVersion: number;
  answers: Record<string, EnterpriseAnswerValue>;
  /** 量表人口学题的答案；没有人口学题的量表不传 */
  demographicAnswers?: DemographicAnswers;
}

export interface EnterpriseReportsSubmitPayload {
  visitorKey: string;
  employeeInfo: Record<string, unknown>;
  reports: EnterpriseReportSubmitItem[];
}

/** 企业站单量表提交后返回的结果摘要（后端在 reports 项中附带） */
export interface EnterpriseSubmittedReport {
  assessmentId: string;
  publicId?: string;
  assessmentTitle?: string;
  assessmentSubtitle?: string;
  scoringType?: string;
  resultSummary?: string;
  result?: Record<string, unknown> | null;
  /** 按人口学计分方案计分时，这套方案实际使用的计分结构（结果页据此画区间、维度） */
  reportStructure?: VisualAssessmentInput | null;
}

export interface EnterpriseReportsSubmitResult {
  accountId?: number | string;
  sourceLabel?: string;
  savedCount?: number;
  reports?: EnterpriseSubmittedReport[];
}

/** 与后台默认员工信息模板一致的字段顺序 */
export const DEFAULT_EMPLOYEE_INFO_FIELD_IDS = [
  "empNo",
  "name",
  "gender",
  "age",
  "edu",
  "joinDate",
  "dept",
  "post",
  "category",
  "workLoc",
  "livingStatus",
  "hasFamily",
] as const;

const CUSTOM_EMPLOYEE_INFO_FIELD_ID = /^custom-[a-f0-9]{12}$/;

export function normalizeCustomEmployeeInfoFields(
  value?: Array<{ id?: string; label?: string }> | null,
): CustomEmployeeInfoField[] {
  if (!Array.isArray(value)) return [];
  const result: CustomEmployeeInfoField[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    const id = String(raw?.id || "").trim().toLowerCase();
    const label = String(raw?.label || "").trim().slice(0, 40);
    if (!CUSTOM_EMPLOYEE_INFO_FIELD_ID.test(id) || !label || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, label });
    if (result.length >= 20) break;
  }
  return result;
}

export function resolveEmployeeInfoFields(payload?: {
  employeeInfoFields?: string[] | null;
  customEmployeeInfoFields?: Array<{ id?: string; label?: string }> | null;
}) {
  const customIds = normalizeCustomEmployeeInfoFields(payload?.customEmployeeInfoFields).map((field) => field.id);
  const raw = payload?.employeeInfoFields;
  if (!Array.isArray(raw) || raw.length === 0) {
    return [...DEFAULT_EMPLOYEE_INFO_FIELD_IDS];
  }
  const allowed = new Set<string>([...DEFAULT_EMPLOYEE_INFO_FIELD_IDS, ...customIds]);
  const selected = new Set(
    raw.map((value) => String(value || "").trim()).filter((value) => allowed.has(value)),
  );
  if (selected.size === 0) {
    return [...DEFAULT_EMPLOYEE_INFO_FIELD_IDS];
  }
  return [
    ...DEFAULT_EMPLOYEE_INFO_FIELD_IDS.filter((id) => selected.has(id)),
    ...customIds.filter((id) => selected.has(id)),
  ];
}

export function normalizeEmployeeInfoFieldConfigs(
  raw: unknown,
  allowedIds: string[],
): EmployeeInfoFieldConfigMap | null {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const allowed = new Set(allowedIds);
  const result: EmployeeInfoFieldConfigMap = {};
  for (const [rawId, rawCfg] of Object.entries(raw as Record<string, unknown>)) {
    const fieldId = String(rawId || "").trim();
    if (!fieldId || !allowed.has(fieldId) || !rawCfg || typeof rawCfg !== "object" || Array.isArray(rawCfg)) {
      continue;
    }
    const record = rawCfg as Record<string, unknown>;
    const rawOptions = Array.isArray(record.options) ? record.options : [];
    const seen = new Set<string>();
    const options: string[] = [];
    for (const item of rawOptions) {
      const text = String(item || "").trim().slice(0, 60);
      if (!text || seen.has(text)) continue;
      seen.add(text);
      options.push(text);
      if (options.length >= 50) break;
    }
    const analysis = Boolean(record.analysis) && options.length > 0;
    const required = Boolean(record.required);
    if (!analysis && !required) continue;
    result[fieldId] = { analysis, required, options: analysis ? options : [] } satisfies EmployeeInfoFieldConfig;
  }
  return result;
}

const API_BASE_URL = resolveApiBaseUrl({ preferAssessment: true });
/** 浏览器可访问的静态/公网前缀（勿用 127.0.0.1） */
const PUBLIC_BASE_URL = resolvePublicBaseUrl();

async function enterpriseAuthHeader(slug?: string): Promise<HeadersInit> {
  const normalized = String(slug || "").trim().toLowerCase();
  if (!normalized) return {};
  if (typeof window !== "undefined") {
    const token = window.localStorage.getItem(`eap_ent_token_${normalized}`) || "";
    return token ? { Authorization: `Bearer ${token}` } : {};
  }
  try {
    const { cookies } = await import("next/headers");
    const store = await cookies();
    const raw = store.get(`eap_ent_${normalized}`)?.value || "";
    const token = raw ? decodeURIComponent(raw) : "";
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

const FALLBACK_HERO_SLIDES: SiteHeroSlide[] = [
  {
    imageUrl: "/assets/hero-site.jpg",
    title: "心理测评",
    desc: "专业量表，帮助你更好认识自己",
  },
  {
    imageUrl: "/assets/hero-office.jpg",
    title: "职场支持",
    desc: "关注工作压力与情绪健康",
  },
  {
    imageUrl: "/assets/hero-family.jpg",
    title: "生活与家庭",
    desc: "陪伴你与家人共同成长",
  },
];

const FALLBACK_BRANDING: SiteBranding = {
  siteName: "心安 EAP",
  companyName: "",
  logoUrl: "/static/uploads/eap-default-logo.png",
  slogan: "专业测评，贴心陪伴",
  onboardingEntryLabel: "员工心理测评",
  heroSlides: FALLBACK_HERO_SLIDES,
};

/** 兼容后端 ApiResponseEnvelope：优先取 data，再回退顶层字段 */
function unwrapPayload<T extends object>(raw: unknown): T | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const nested = obj.data;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    return nested as T;
  }
  return obj as T;
}

function normalizeMediaUrl(url: string | undefined, fallback: string): string {
  const value = (url || "").trim();
  if (!value) return fallback;
  if (value.startsWith("data:")) return value;
  // 后端偶发返回 loopback 绝对地址，浏览器无法加载 → 换成公网或同源相对路径
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(value)) {
    const path = value.replace(/^https?:\/\/[^/]+/i, "") || "/";
    return PUBLIC_BASE_URL ? `${PUBLIC_BASE_URL}${path}` : path;
  }
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("/static/")) {
    // 优先公网 EAP 静态域；否则走 corp 同源 /static（Next rewrite）
    return PUBLIC_BASE_URL ? `${PUBLIC_BASE_URL}${value}` : value;
  }
  return value.startsWith("/") ? value : `/${value}`;
}

function normalizeLogoUrl(logoUrl: string | undefined): string {
  return normalizeMediaUrl(logoUrl, FALLBACK_BRANDING.logoUrl);
}

function normalizeHeroSlides(raw: unknown): SiteHeroSlide[] {
  const list = Array.isArray(raw) ? raw : [];
  return FALLBACK_HERO_SLIDES.map((fallback, index) => {
    const item = list[index];
    const source = item && typeof item === "object" && !Array.isArray(item)
      ? (item as Partial<SiteHeroSlide>)
      : {};
    return {
      imageUrl: normalizeMediaUrl(source.imageUrl, fallback.imageUrl),
      title: String(source.title || fallback.title).trim() || fallback.title,
      desc: String(source.desc || fallback.desc).trim() || fallback.desc,
    };
  });
}

function normalizeBranding(raw: unknown): SiteBranding {
  const payload = unwrapPayload<Partial<SiteBranding>>(raw) || {};
  return {
    siteName: String(payload.siteName || FALLBACK_BRANDING.siteName).trim() || FALLBACK_BRANDING.siteName,
    // 公司名允许为空，不回填默认企业名
    companyName: String(payload.companyName ?? "").trim(),
    logoUrl: normalizeLogoUrl(payload.logoUrl),
    slogan: String(payload.slogan || FALLBACK_BRANDING.slogan).trim() || FALLBACK_BRANDING.slogan,
    onboardingEntryLabel:
      String(payload.onboardingEntryLabel || FALLBACK_BRANDING.onboardingEntryLabel).trim()
      || FALLBACK_BRANDING.onboardingEntryLabel,
    heroSlides: normalizeHeroSlides(payload.heroSlides),
    hideConsultation: Boolean(payload.hideConsultation),
    hideLibrary: Boolean(payload.hideLibrary),
  };
}

export async function fetchEnterpriseAssessments(slug: string) {
  try {
    const response = await fetch(
      `${API_BASE_URL}/api/web/assessment-enterprises/${encodeURIComponent(slug)}`,
      { cache: "no-store", headers: await enterpriseAuthHeader(slug) },
    );
    if (!response.ok) return undefined;
    const raw = await response.json();
    const payload = unwrapPayload<EnterpriseAssessmentPayload>(raw);
    if (!payload?.slug && !payload?.assessments) return undefined;
    const branding = normalizeBranding(payload);
    const resolvedEmployeeInfoFields = resolveEmployeeInfoFields(payload);
    const normalizedCustomFields = normalizeCustomEmployeeInfoFields(payload.customEmployeeInfoFields);
    return {
      ...payload,
      ...branding,
      employeeInfoFields: resolvedEmployeeInfoFields,
      customEmployeeInfoFields: normalizedCustomFields,
      employeeInfoFieldConfigs: normalizeEmployeeInfoFieldConfigs(
        payload.employeeInfoFieldConfigs,
        resolvedEmployeeInfoFields,
      ),
      assessments: Array.isArray(payload.assessments) ? payload.assessments : [],
    } as EnterpriseAssessmentPayload;
  } catch (error) {
    console.error(
      `[enterprise-assessments] fetch failed for slug=${slug} base=${API_BASE_URL}`,
      error,
    );
    return undefined;
  }
}

export async function fetchDefaultBranding(): Promise<SiteBranding> {
  try {
    const response = await fetch(
      `${API_BASE_URL}/api/web/assessment-enterprises/default`,
      { cache: "no-store" },
    );
    if (!response.ok) return FALLBACK_BRANDING;
    return normalizeBranding(await response.json());
  } catch {
    return FALLBACK_BRANDING;
  }
}

/** 读取通用或某企业解析后的心理图文。请求失败返回 null，空列表表示确实没有图文。 */
export async function fetchPublicArticles(slug?: string): Promise<unknown[] | null> {
  try {
    const url = slug
      ? `${API_BASE_URL}/api/web/assessment-enterprises/${encodeURIComponent(slug)}`
      : `${API_BASE_URL}/api/web/assessment-enterprises/default`;
    const response = await fetch(url, {
      cache: "no-store",
      headers: await enterpriseAuthHeader(slug),
    });
    if (!response.ok) return null;
    const payload = unwrapPayload<{ articles?: unknown }>(await response.json());
    return Array.isArray(payload?.articles) ? payload.articles : null;
  } catch {
    return null;
  }
}

export function toOnboardingScales(payload: EnterpriseAssessmentPayload) {
  return (payload.assessments || []).map((assessment) => {
    const questions = Array.isArray(assessment.questions) ? assessment.questions : [];
    // title 已由后端按企业 assessmentTitles 覆盖：有自定义名用自定义名，否则为量表原名
    return {
      id: assessment.id,
      version: Number(assessment.version) > 0 ? Number(assessment.version) : 1,
      name: assessment.title || assessment.id,
      // 副标题、报告引导文案为非必填，未填写时来访端不展示，也不拿其他字段顶替
      subtitle: assessment.subtitle || "",
      dur: `${assessment.duration || 0} 分钟`,
      total: questions.length,
      demoTotal: questions.length,
      scale: "dynamic" as const,
      question: assessment.instructions || "请根据你的实际情况完成以下题目",
      reportIntro: assessment.reportIntro || "",
      disclaimer: assessment.disclaimer || "",
      // 有人口学题的量表答题前先填基本信息；没有的保持原来的作答流程
      demographics: normalizeDemographicQuestions(assessment.demographicQuestions),
      // 结果页按量表类型选择可视化方案；风险维度只在后台，接口不会下发
      report: {
        scoringType: assessment.scoringType,
        scoringPreset: assessment.scoringPreset,
        questions: questions.map((question) => ({ id: question.id })),
        scoreRanges: assessment.scoreRanges,
        dimensions: assessment.dimensions,
        totalScore: assessment.totalScore,
        matchResults: assessment.matchResults,
        composedFrom: assessment.composedFrom,
        sourceReports: assessment.sourceReports,
      } satisfies VisualAssessmentInput,
      items: questions.map((question) => ({
        id: question.id,
        text: question.text,
        helpText: question.helpText || "",
        required: question.required !== false,
        inputType: (question.inputType || "choice") as EnterpriseQuestionInputType,
        multiple: (question.inputType || "choice") === "choice" && question.multiple === true,
        scoreMode: question.scoreMode,
        completedScore: question.completedScore,
        emptyScore: question.emptyScore,
        validation: question.validation,
        ...(question.visibleWhen ? { visibleWhen: question.visibleWhen } : {}),
        options: (Array.isArray(question.options) ? question.options : []).map((option) => ({
          ...option,
          label: option.text,
        })),
      })),
    };
  });
}

/** @deprecated 服务端 loopback 地址，勿再传给浏览器；请用 getBrowserAssessmentApiBaseUrl */
export function getAssessmentApiBaseUrl() {
  return API_BASE_URL;
}

/**
 * 浏览器提交用的 API 根（默认空=同源 /api，经 Next rewrite 到本机 backend）。
 */
export function getBrowserAssessmentApiBaseUrl() {
  return resolveBrowserApiBaseUrl();
}

export async function submitEnterpriseOnboardingReports(
  apiBaseUrl: string,
  slug: string,
  body: EnterpriseReportsSubmitPayload,
) {
  // 空字符串表示同源相对路径 /api/...（推荐）；勿再要求必须为绝对 URL
  const base = (apiBaseUrl || "").replace(/\/$/, "");
  const response = await fetch(
    `${base}/api/web/assessment-enterprises/${encodeURIComponent(slug)}/reports`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await enterpriseAuthHeader(slug)),
      },
      body: JSON.stringify(body),
    },
  );
  const raw = await response.json().catch(() => ({}));
  if (!response.ok) {
    const envelope = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const detail = envelope.msg || envelope.detail || envelope.message || `提交失败（${response.status}）`;
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return (unwrapPayload(raw) || raw) as EnterpriseReportsSubmitResult;
}
