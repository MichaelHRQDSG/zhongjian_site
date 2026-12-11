import { authHeaders } from "@/lib/enterprise-auth";
import type { ReportPdfOptions, ReportPdfSection } from "@/lib/download-report-pdf";

/** 报告下载页地址里携带一次性票据的查询参数 */
export const REPORT_DOWNLOAD_TICKET_QUERY_KEY = "ticket";

export interface RedeemedReportItem {
  publicId: string;
  assessmentId: string;
  assessmentTitle?: string;
  assessmentSubtitle?: string;
  reportIntro?: string;
  completedAt?: string;
  resultSummary?: string;
  result?: Record<string, unknown> | null;
  reportStructure?: ReportPdfSection["structure"];
  disclaimer?: string;
}

export interface RedeemedReportPayload {
  siteName: string;
  companyName: string;
  reports: RedeemedReportItem[];
}

export class ReportDownloadRequestError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function normalizeSlug(slug: string): string {
  return String(slug || "").trim().toLowerCase();
}

function apiRoot(apiBaseUrl: string, slug: string): string {
  return `${(apiBaseUrl || "").replace(/\/$/, "")}/api/web/assessment-enterprises/${encodeURIComponent(normalizeSlug(slug))}`;
}

function unwrap(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  if (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) {
    return obj.data as Record<string, unknown>;
  }
  return obj;
}

async function readFailure(response: Response, fallback: string): Promise<ReportDownloadRequestError> {
  const raw = await response.json().catch(() => ({}));
  const envelope = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const detail = envelope.msg || envelope.detail || envelope.message;
  const message = typeof detail === "string" && detail.trim() ? detail.trim() : fallback;
  return new ReportDownloadRequestError(message, response.status);
}

export function isLocalHostname(hostname: string): boolean {
  const host = String(hostname || "").toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
}

/** 下载页必须走 HTTPS；本机调试地址除外。 */
export function secureCurrentOrigin(): string {
  const { protocol, host, hostname } = window.location;
  if (protocol === "https:" || isLocalHostname(hostname)) return `${protocol}//${host}`;
  return `https://${host}`;
}

export function reportDownloadPageUrl(slug: string, ticket: string): string {
  const url = new URL(`/${encodeURIComponent(normalizeSlug(slug))}/report-download`, secureCurrentOrigin());
  url.searchParams.set(REPORT_DOWNLOAD_TICKET_QUERY_KEY, ticket);
  return url.toString();
}

/** 已登录状态下为本人报告签发一次性短时票据，返回系统浏览器可直接打开的下载页地址。 */
export async function createReportDownloadUrl(
  apiBaseUrl: string,
  slug: string,
  publicIds: string[],
): Promise<string> {
  const normalized = normalizeSlug(slug);
  const ids = Array.from(new Set(publicIds.map((id) => String(id || "").trim()).filter(Boolean)));
  if (!normalized || !ids.length) throw new ReportDownloadRequestError("暂无可下载的报告", 422);
  const response = await fetch(`${apiRoot(apiBaseUrl, normalized)}/reports/download-ticket`, {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    referrerPolicy: "no-referrer",
    headers: authHeaders(normalized, { "Content-Type": "application/json" }),
    body: JSON.stringify({ publicIds: ids }),
  });
  if (!response.ok) throw await readFailure(response, "下载链接生成失败，请稍后重试");
  const ticket = String(unwrap(await response.json().catch(() => ({}))).ticket || "").trim();
  if (!ticket) throw new ReportDownloadRequestError("下载链接生成失败，请稍后重试", 500);
  return reportDownloadPageUrl(normalized, ticket);
}

/** 兑换票据（一次性，不携带登录凭证），返回生成 PDF 所需的报告内容。 */
export async function redeemReportDownloadTicket(
  apiBaseUrl: string,
  slug: string,
  ticket: string,
): Promise<RedeemedReportPayload> {
  const response = await fetch(`${apiRoot(apiBaseUrl, slug)}/reports/download-ticket/redeem`, {
    method: "POST",
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticket }),
  });
  if (!response.ok) throw await readFailure(response, "下载链接已失效，请回到原页面重新点击下载报告");
  const payload = unwrap(await response.json().catch(() => ({})));
  const reports = Array.isArray(payload.reports) ? (payload.reports as RedeemedReportItem[]) : [];
  return {
    siteName: String(payload.siteName || ""),
    companyName: String(payload.companyName || ""),
    reports,
  };
}

/** 与测评结果页下载按钮生成同样的 PDF 入参。 */
export function toReportPdfOptions(payload: RedeemedReportPayload): ReportPdfOptions {
  return {
    siteName: payload.siteName,
    companyName: payload.companyName,
    sections: payload.reports.map((report) => ({
      title: report.assessmentTitle || "测评量表",
      subtitle: report.assessmentSubtitle || "",
      publicId: report.publicId,
      reportIntro: report.reportIntro || "",
      completedAt: report.completedAt || "",
      structure: report.reportStructure || null,
      result:
        report.result && typeof report.result === "object"
          ? (report.result as ReportPdfSection["result"])
          : null,
      resultSummary: report.resultSummary || "",
      disclaimer: report.disclaimer || "",
    })),
  };
}

export function readReportDownloadTicketFromLocation(): string {
  if (typeof window === "undefined") return "";
  try {
    return new URL(window.location.href).searchParams.get(REPORT_DOWNLOAD_TICKET_QUERY_KEY) || "";
  } catch {
    return "";
  }
}

/** 兑票前先从地址栏去掉票据，避免刷新、分享或历史记录里留存。 */
export function stripReportDownloadTicketFromUrl() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has(REPORT_DOWNLOAD_TICKET_QUERY_KEY)) return;
  url.searchParams.delete(REPORT_DOWNLOAD_TICKET_QUERY_KEY);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

export function isEnterpriseReportDownloadPath(pathname: string, slug: string): boolean {
  if (!slug) return false;
  const path = (pathname || "/").split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  return path.toLowerCase() === `/${slug.toLowerCase()}/report-download`;
}
