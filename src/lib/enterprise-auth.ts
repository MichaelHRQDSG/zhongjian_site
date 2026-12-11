const TOKEN_PREFIX = "eap_ent_token_";
const COOKIE_PREFIX = "eap_ent_";
const ACCOUNT_PREFIX = "eap_ent_account_";

/** 「在浏览器打开」跨容器交接：短时一次性票据查询参数 */
export const ENTERPRISE_HANDOFF_QUERY_KEY = "eap_handoff";

export interface EnterpriseSiteProfile {
  /** 企业站点人员表主键，用于测评进度按账号隔离 */
  id?: number;
  username: string;
  role: "employee" | "admin" | string;
  realName?: string;
  empNo?: string;
  hasPhone?: boolean;
}

export interface EnterpriseAuthStatus {
  loginRequired: boolean;
  authenticated: boolean;
  siteName: string;
  companyName: string;
  logoUrl: string;
  slogan: string;
  profile: EnterpriseSiteProfile | null;
}

function canUseWindow() {
  return typeof window !== "undefined";
}

function normalizeAuthSlug(slug: string): string {
  return String(slug || "").trim().toLowerCase();
}

export function enterpriseTokenStorageKey(slug: string) {
  return `${TOKEN_PREFIX}${normalizeAuthSlug(slug)}`;
}

export function readEnterpriseToken(slug: string): string {
  const normalized = normalizeAuthSlug(slug);
  if (!normalized) return "";
  if (canUseWindow()) {
    return window.localStorage.getItem(enterpriseTokenStorageKey(normalized)) || "";
  }
  return "";
}

/** 读取当前浏览器 cookie 中的企业登录凭证，用于判断 SSR 首屏是否已拿到同一份 token。 */
export function readEnterpriseCookieToken(slug: string): string {
  const normalized = normalizeAuthSlug(slug);
  if (!normalized || typeof document === "undefined") return "";
  const target = `${COOKIE_PREFIX}${normalized}=`;
  const parts = (document.cookie || "").split(";");
  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part.startsWith(target)) continue;
    const rawValue = part.slice(target.length);
    if (!rawValue) return "";
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return "";
}

export function writeEnterpriseToken(slug: string, token: string) {
  const normalized = normalizeAuthSlug(slug);
  if (!normalized || !canUseWindow()) return;
  window.localStorage.setItem(enterpriseTokenStorageKey(normalized), token);
  const maxAge = 60 * 60 * 24 * 7;
  document.cookie = `${COOKIE_PREFIX}${normalized}=${encodeURIComponent(token)}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

export function enterpriseAccountStorageKey(slug: string) {
  return `${ACCOUNT_PREFIX}${normalizeAuthSlug(slug)}`;
}

/** 缓存当前登录人员 Id，供 visitorKey / 进度按账号隔离。 */
export function writeEnterpriseAccountId(slug: string, accountId?: number | string | null) {
  const normalized = normalizeAuthSlug(slug);
  if (!normalized || !canUseWindow()) return;
  if (accountId == null || accountId === "") {
    window.localStorage.removeItem(enterpriseAccountStorageKey(normalized));
    return;
  }
  window.localStorage.setItem(enterpriseAccountStorageKey(normalized), String(accountId));
}

export function readEnterpriseAccountId(slug: string): number | null {
  const normalized = normalizeAuthSlug(slug);
  if (!normalized || !canUseWindow()) return null;
  const raw = window.localStorage.getItem(enterpriseAccountStorageKey(normalized)) || "";
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function clearEnterpriseAccountId(slug: string) {
  const normalized = normalizeAuthSlug(slug);
  if (!normalized || !canUseWindow()) return;
  window.localStorage.removeItem(enterpriseAccountStorageKey(normalized));
}

export function clearEnterpriseToken(slug: string) {
  const normalized = normalizeAuthSlug(slug);
  if (!normalized || !canUseWindow()) return;
  window.localStorage.removeItem(enterpriseTokenStorageKey(normalized));
  clearEnterpriseAccountId(normalized);
  document.cookie = `${COOKIE_PREFIX}${normalized}=; path=/; max-age=0; SameSite=Lax`;
}

export function authHeaders(slug: string, extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  const token = readEnterpriseToken(slug);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

export async function fetchEnterpriseAuthStatus(apiBaseUrl: string, slug: string) {
  const response = await fetch(
    `${apiBaseUrl.replace(/\/$/, "")}/api/web/assessment-enterprises/${encodeURIComponent(slug)}/auth/status`,
    {
      cache: "no-store",
      headers: authHeaders(slug),
    },
  );
  const raw = await response.json().catch(() => ({}));
  const payload = unwrap(raw);
  const profile =
    payload.profile && typeof payload.profile === "object"
      ? (payload.profile as EnterpriseSiteProfile)
      : null;
  if (profile?.id) writeEnterpriseAccountId(slug, profile.id);
  else if (payload.loginRequired && payload.authenticated === false) {
    clearEnterpriseAccountId(slug);
  }
  return {
    loginRequired: Boolean(payload.loginRequired),
    authenticated: payload.authenticated !== false,
    siteName: String(payload.siteName || ""),
    companyName: String(payload.companyName || ""),
    logoUrl: String(payload.logoUrl || ""),
    slogan: String(payload.slogan || ""),
    profile,
  } as EnterpriseAuthStatus;
}

async function postEnterpriseAuth(
  apiBaseUrl: string,
  slug: string,
  action: 'login' | 'send-code' | 'sms-login' | 'reset-password',
  body: Record<string, string>,
  fallback: string,
) {
  const response = await fetch(
    `${apiBaseUrl.replace(/\/$/, "")}/api/web/assessment-enterprises/${encodeURIComponent(slug)}/auth/${action}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  const raw = await response.json().catch(() => ({}));
  const envelope = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (!response.ok) {
    throw new Error(loginFailureText(envelope.msg || envelope.detail || envelope.message, response.status, fallback));
  }
  return unwrap(raw);
}

function storeEnterpriseLogin(slug: string, payload: Record<string, unknown>) {
  const token = String(payload.token || "");
  if (!token) throw new Error("登录失败，请稍后重试");
  writeEnterpriseToken(slug, token);
  const profile =
    payload.profile && typeof payload.profile === "object"
      ? (payload.profile as EnterpriseSiteProfile)
      : null;
  if (profile?.id) writeEnterpriseAccountId(slug, profile.id);
  return { token, profile };
}

export async function loginEnterpriseSite(apiBaseUrl: string, slug: string, username: string, password: string) {
  const payload = await postEnterpriseAuth(apiBaseUrl, slug, 'login', { username, password }, '请输入账号和密码');
  return storeEnterpriseLogin(slug, payload);
}

export async function loginEnterpriseSiteBySms(apiBaseUrl: string, slug: string, phone: string, code: string) {
  const payload = await postEnterpriseAuth(apiBaseUrl, slug, 'sms-login', { phone, code }, '请检查手机号和验证码');
  return storeEnterpriseLogin(slug, payload);
}

export async function sendEnterpriseSmsCode(
  apiBaseUrl: string, slug: string, phone: string, purpose: 'login' | 'reset_password',
) {
  const payload = await postEnterpriseAuth(apiBaseUrl, slug, 'send-code', { phone, purpose }, '验证码发送失败，请重试');
  return {
    resendIn: Number(payload.resendIn) || 60,
    codeLength: Number(payload.codeLength) || 6,
  };
}

export async function resetEnterprisePassword(
  apiBaseUrl: string, slug: string, phone: string, code: string, newPassword: string,
) {
  await postEnterpriseAuth(apiBaseUrl, slug, 'reset-password', { phone, code, newPassword }, '请检查手机号、验证码和新密码');
}

/**
 * handoff 由本仓库 Next Route Handler 提供，必须同源调用，
 * 不能走 ASSESSMENT_API_BASE_URL（否则会打到 FastAPI 并 404）。
 */
function enterpriseHandoffUrl(slug: string, suffix: "" | "/redeem" = ""): string {
  return `/api/web/assessment-enterprises/${encodeURIComponent(normalizeAuthSlug(slug))}/auth/handoff${suffix}`;
}

/**
 * 在受限内置浏览器中签发一次性交接票据，写入当前 URL 后供「在浏览器打开」携带。
 * 走同源 Next 路由（不转发到 FastAPI）。
 */
export async function createEnterpriseHandoff(_apiBaseUrl: string, slug: string): Promise<string> {
  const normalized = normalizeAuthSlug(slug);
  const token = readEnterpriseToken(normalized);
  if (!normalized || !token) throw new Error("未登录，无法生成交接链接");

  const response = await fetch(enterpriseHandoffUrl(normalized), {
    method: "POST",
    cache: "no-store",
    headers: authHeaders(normalized, { "Content-Type": "application/json" }),
  });
  const raw = await response.json().catch(() => ({}));
  const envelope = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (!response.ok) {
    throw new Error(
      loginFailureText(envelope.msg || envelope.detail || envelope.message, response.status) ||
        "交接票据签发失败",
    );
  }
  const payload = unwrap(raw);
  const handoff = String(payload.handoff || "").trim();
  if (!handoff) throw new Error("交接票据签发失败");
  return handoff;
}

/** 系统浏览器打开后兑换票据并写入本地登录态。 */
export async function redeemEnterpriseHandoff(
  _apiBaseUrl: string,
  slug: string,
  handoff: string,
): Promise<string> {
  const normalized = normalizeAuthSlug(slug);
  const code = String(handoff || "").trim();
  if (!normalized || !code) throw new Error("交接票据无效");

  const response = await fetch(enterpriseHandoffUrl(normalized, "/redeem"), {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ handoff: code }),
  });
  const raw = await response.json().catch(() => ({}));
  const envelope = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (!response.ok) {
    throw new Error(
      loginFailureText(envelope.msg || envelope.detail || envelope.message, response.status) ||
        "交接票据兑换失败",
    );
  }
  const payload = unwrap(raw);
  const token = String(payload.token || "").trim();
  if (!token) throw new Error("交接票据兑换失败");
  writeEnterpriseToken(normalized, token);
  return token;
}

/** 把一次性票据挂到当前地址（replaceState，不刷新），供微信等「在浏览器打开」带走。 */
export function attachEnterpriseHandoffToUrl(handoff: string) {
  if (!canUseWindow()) return;
  const code = String(handoff || "").trim();
  if (!code) return;
  const url = new URL(window.location.href);
  url.searchParams.set(ENTERPRISE_HANDOFF_QUERY_KEY, code);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

/** 兑票后从地址栏去掉 handoff，避免刷新重复兑换或泄露到分享。 */
export function stripEnterpriseHandoffFromUrl() {
  if (!canUseWindow()) return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has(ENTERPRISE_HANDOFF_QUERY_KEY)) return;
  url.searchParams.delete(ENTERPRISE_HANDOFF_QUERY_KEY);
  const next = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(window.history.state, "", next);
}

export function readEnterpriseHandoffFromLocation(): string {
  if (!canUseWindow()) return "";
  try {
    return new URL(window.location.href).searchParams.get(ENTERPRISE_HANDOFF_QUERY_KEY) || "";
  } catch {
    return "";
  }
}

function loginFailureText(detail: unknown, status: number, fallback = `登录失败（${status}）`): string {
  if (typeof detail === "string" && detail.trim()) return detail.trim();
  // FastAPI 参数校验失败时 detail 是数组，统一成用户能看懂的提示
  if (status >= 500) return "服务暂时不可用，请稍后重试";
  return fallback;
}

/** 网络断开等 fetch 本身失败时给出可读提示，其余沿用后端返回的原因。 */
export function loginErrorText(error: unknown): string {
  if (error instanceof TypeError) return "网络连接失败，请检查网络后重试";
  if (error instanceof Error && error.message) return error.message;
  return "登录失败，请稍后重试";
}

/**
 * 企业首页 `/{slug}` 对未登录访客开放，其余企业页面（测评、图文、咨询师等二级页面）都需要登录。
 */
export function isEnterpriseHomePath(pathname: string, slug: string): boolean {
  if (!slug) return false;
  const path = (pathname || "/").split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  return path.toLowerCase() === `/${slug.toLowerCase()}`;
}

export function isEnterpriseAdminPath(pathname: string, slug: string): boolean {
  if (!slug) return false;
  const path = (pathname || "/").split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  const base = `/${slug.toLowerCase()}/admin`;
  const lower = path.toLowerCase();
  return lower === base || lower.startsWith(`${base}/`);
}

const NON_PAGE_PREFIXES = ["/api/", "/_next/", "/static/", "/assets/"];
const FILE_PATH = /\.[a-z0-9]{2,5}$/i;

/**
 * 首页点击站内链接时判断是否要先登录：返回登录后要前往的站内地址（路径 + 查询 + 锚点）；
 * 首页自身（含页内锚点）、外链、静态文件都返回空串，照常跳转。
 */
export function protectedNavigationTarget(href: string, slug: string, origin: string): string {
  if (!slug || !href) return "";
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return "";
  }
  if (url.origin !== origin || (url.protocol !== "http:" && url.protocol !== "https:")) return "";
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path === "/" || isEnterpriseHomePath(path, slug)) return "";
  const lower = `${path.toLowerCase()}/`;
  if (NON_PAGE_PREFIXES.some((prefix) => lower.startsWith(prefix))) return "";
  if (FILE_PATH.test(path)) return "";
  return `${url.pathname}${url.search}${url.hash}`;
}

const TARGET_LABELS: Array<[RegExp, string]> = [
  [/^\/[^/]+\/admin(\/|$)/i, "企业管理后台"],
  [/^\/[^/]+\/onboarding$/i, "心理测评"],
  [/^\/articles(\/|$)/i, "心理图文"],
  [/^\/audios(\/|$)/i, "心理音画"],
  [/^\/counselors\/[^/]+$/i, "咨询师介绍"],
  [/^\/counselors$/i, "咨询师团队"],
  [/^\/eap-services(\/|$)/i, "EAP 服务"],
  [/^\/about(\/|$)/i, "品牌介绍"],
  [/^\/contact(\/|$)/i, "联系我们"],
  [/^\/privacy(\/|$)/i, "隐私保护政策"],
  [/^\/confidentiality(\/|$)/i, "保密协议"],
];

/** 登录提示里用的页面名称（“登录后将为你打开「心理测评」”）；认不出的页面返回空串。 */
export function describeEnterpriseTarget(target: string): string {
  const path = (target || "").split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  return TARGET_LABELS.find(([pattern]) => pattern.test(path))?.[1] || "";
}

/** 状态接口里的 logo 可能是后端回环地址，浏览器访问不到时改走同源 /static 转发。 */
export function browserLogoUrl(raw: string): string {
  const value = (raw || "").trim();
  if (!value) return "";
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(value)) {
    return value.replace(/^https?:\/\/[^/]+/i, "");
  }
  return value;
}

function unwrap(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  if (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) {
    return obj.data as Record<string, unknown>;
  }
  return obj;
}
