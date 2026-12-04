import { authHeaders } from "@/lib/enterprise-auth";
import type { CorpAdminDataset, CorpAdminRespondentDetail } from "@/types/corp-admin";

export class CorpAdminApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function unwrap<T>(raw: unknown): T {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    if ("data" in obj && obj.data !== undefined && obj.data !== null) {
      return obj.data as T;
    }
  }
  return raw as T;
}

function extractError(raw: unknown, fallback: string): string {
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const detail = obj.msg ?? obj.detail ?? obj.message;
    if (typeof detail === "string" && detail.trim()) return detail.trim();
  }
  return fallback;
}

async function requestJson<T>(
  apiBaseUrl: string,
  slug: string,
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  const base = (apiBaseUrl || "").replace(/\/$/, "");
  const response = await fetch(
    `${base}/api/web/assessment-enterprises/${encodeURIComponent(slug)}/admin${path}`,
    {
      cache: "no-store",
      headers: authHeaders(slug),
      signal,
    },
  );
  const raw = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new CorpAdminApiError(
      extractError(raw, `请求失败（${response.status}）`),
      response.status,
    );
  }
  return unwrap<T>(raw);
}

export function fetchCorpAdminDataset(
  apiBaseUrl: string,
  slug: string,
  signal?: AbortSignal,
): Promise<CorpAdminDataset> {
  return requestJson<CorpAdminDataset>(apiBaseUrl, slug, "/dataset", signal);
}

export function fetchCorpAdminRespondentDetail(
  apiBaseUrl: string,
  slug: string,
  respondentKey: string,
  signal?: AbortSignal,
): Promise<CorpAdminRespondentDetail> {
  return requestJson<CorpAdminRespondentDetail>(
    apiBaseUrl,
    slug,
    `/respondents/${encodeURIComponent(respondentKey)}`,
    signal,
  );
}

function parseFilename(disposition: string | null): string {
  if (!disposition) return "";
  const utf8 = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      return utf8[1];
    }
  }
  const plain = disposition.match(/filename="?([^";]+)"?/i);
  return plain?.[1] || "";
}

export async function exportCorpAdminArchive(
  apiBaseUrl: string,
  slug: string,
): Promise<{ blob: Blob; filename: string }> {
  const base = (apiBaseUrl || "").replace(/\/$/, "");
  const response = await fetch(
    `${base}/api/web/assessment-enterprises/${encodeURIComponent(slug)}/admin/export`,
    {
      cache: "no-store",
      headers: authHeaders(slug),
    },
  );
  if (!response.ok) {
    const raw = await response.json().catch(() => ({}));
    throw new CorpAdminApiError(
      extractError(raw, `导出失败（${response.status}）`),
      response.status,
    );
  }
  return {
    blob: await response.blob(),
    filename: parseFilename(response.headers.get("content-disposition")),
  };
}
