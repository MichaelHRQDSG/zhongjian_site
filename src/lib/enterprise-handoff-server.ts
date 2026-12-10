import { createHash, randomBytes } from "crypto";

import { resolveApiBaseUrl } from "@/lib/backend-env";

export const HANDOFF_TTL_MS = 5 * 60 * 1000;

type HandoffRecord = {
  slug: string;
  token: string;
  exp: number;
  used: boolean;
};

type HandoffStore = Map<string, HandoffRecord>;

const globalStore = globalThis as typeof globalThis & {
  __eapEnterpriseHandoffs?: HandoffStore;
};

function store(): HandoffStore {
  if (!globalStore.__eapEnterpriseHandoffs) {
    globalStore.__eapEnterpriseHandoffs = new Map();
  }
  return globalStore.__eapEnterpriseHandoffs;
}

function pruneExpired(now = Date.now()) {
  const map = store();
  for (const [code, record] of map) {
    if (record.used || record.exp <= now) map.delete(code);
  }
}

function normalizeSlug(slug: string): string {
  return String(slug || "")
    .trim()
    .toLowerCase();
}

function unwrap(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  if (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) {
    return obj.data as Record<string, unknown>;
  }
  return obj;
}

/** 用后端 status 校验 Bearer，确认属于该企业且已登录。 */
export async function assertEnterpriseBearer(
  slug: string,
  token: string,
): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const normalized = normalizeSlug(slug);
  const bearer = String(token || "").trim();
  if (!normalized || !bearer) {
    return { ok: false, status: 401, message: "未登录或登录已失效" };
  }

  const apiOrigin = resolveApiBaseUrl({ preferAssessment: true }).replace(/\/$/, "");
  const response = await fetch(
    `${apiOrigin}/api/web/assessment-enterprises/${encodeURIComponent(normalized)}/auth/status`,
    {
      cache: "no-store",
      headers: { Authorization: `Bearer ${bearer}` },
    },
  );
  const raw = await response.json().catch(() => ({}));
  const payload = unwrap(raw);

  if (!response.ok) {
    return {
      ok: false,
      status: response.status === 401 || response.status === 403 ? response.status : 502,
      message: "登录状态校验失败，请重新登录后再试",
    };
  }

  if (payload.loginRequired && payload.authenticated === false) {
    return { ok: false, status: 401, message: "未登录或登录已失效" };
  }

  return { ok: true };
}

export function issueEnterpriseHandoff(slug: string, token: string): string {
  pruneExpired();
  const normalized = normalizeSlug(slug);
  const bearer = String(token || "").trim();
  if (!normalized || !bearer) {
    throw new Error("missing slug or token");
  }

  const code = randomBytes(24).toString("hex");
  store().set(code, {
    slug: normalized,
    token: bearer,
    exp: Date.now() + HANDOFF_TTL_MS,
    used: false,
  });
  return code;
}

export function redeemEnterpriseHandoff(
  slug: string,
  code: string,
): { ok: true; token: string } | { ok: false; status: number; message: string } {
  pruneExpired();
  const normalized = normalizeSlug(slug);
  const handoff = String(code || "").trim();
  if (!normalized || !handoff) {
    return { ok: false, status: 400, message: "交接票据无效" };
  }

  const record = store().get(handoff);
  if (!record) {
    return { ok: false, status: 410, message: "交接票据无效或已过期，请返回原页面重新打开" };
  }
  if (record.slug !== normalized) {
    return { ok: false, status: 400, message: "交接票据与当前企业不匹配" };
  }
  if (record.used || record.exp <= Date.now()) {
    store().delete(handoff);
    return { ok: false, status: 410, message: "交接票据已使用或已过期，请返回原页面重新打开" };
  }

  record.used = true;
  store().delete(handoff);
  return { ok: true, token: record.token };
}

/** 可选：派生调试用指纹，避免把密钥写进日志。 */
export function handoffStoreFingerprint(): string {
  return createHash("sha256")
    .update(`handoffs:${store().size}`)
    .digest("hex")
    .slice(0, 8);
}
