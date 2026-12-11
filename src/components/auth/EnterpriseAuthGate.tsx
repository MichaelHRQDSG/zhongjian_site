'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import {
  EnterpriseGateLoading,
  EnterpriseLoginDialog,
  EnterpriseLoginScreen,
  EnterpriseSessionBar,
  brandFromStatus,
} from '@/components/auth/EnterpriseLogin';
import { EnterpriseProfileDialog } from '@/components/auth/EnterpriseProfileDialog';
import {
  ENTERPRISE_HANDOFF_QUERY_KEY,
  clearEnterpriseToken,
  describeEnterpriseTarget,
  fetchEnterpriseAuthStatus,
  isEnterpriseAdminPath,
  isEnterpriseHomePath,
  protectedNavigationTarget,
  readEnterpriseCookieToken,
  readEnterpriseHandoffFromLocation,
  readEnterpriseToken,
  redeemEnterpriseHandoff,
  stripEnterpriseHandoffFromUrl,
  writeEnterpriseToken,
  type EnterpriseAuthStatus,
  type EnterpriseSiteProfile,
} from '@/lib/enterprise-auth';
import {
  ENTERPRISE_QUERY_KEY,
  adminHrefFromEnterpriseSlug,
  normalizeEnterpriseSlug,
} from '@/lib/enterprise-context';
import { clearEnterpriseOnboardingLocal } from '@/lib/enterprise-onboarding-progress';
import { isEnterpriseReportDownloadPath } from '@/lib/enterprise-report-download';

/** 状态接口不可用时与原逻辑一致：放行页面，真正的数据仍由后端按登录态控制。 */
const UNREACHABLE_STATUS: EnterpriseAuthStatus = {
  loginRequired: false,
  authenticated: true,
  siteName: '',
  companyName: '',
  logoUrl: '',
  slogan: '',
  profile: null,
};

type LoadedAuth = { slug: string; status: EnterpriseAuthStatus; token: string };

/**
 * 企业定制站登录：
 * - 企业首页 `/{slug}` 不需要登录，直接展示；
 * - 在首页点击任何二级页面（测评、图文、咨询师、EAP 服务等）时弹出登录，登录后直达该页面；
 * - 直接打开二级页面链接（含刷新、分享链接）时显示整页登录。
 */
export function EnterpriseAuthGate({
  apiBaseUrl,
  children,
}: {
  apiBaseUrl: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const pathSlug = useMemo(
    () => normalizeEnterpriseSlug(pathname.replace(/^\//, '').split('/')[0]),
    [pathname],
  );
  const slug = pathSlug || normalizeEnterpriseSlug(searchParams.get(ENTERPRISE_QUERY_KEY));
  const isHome = Boolean(pathSlug) && isEnterpriseHomePath(pathname, pathSlug);
  const isAdminRoute = Boolean(pathSlug) && isEnterpriseAdminPath(pathname, pathSlug);
  // 报告下载页凭一次性票据鉴权，不走站点登录
  const isReportDownload = Boolean(pathSlug) && isEnterpriseReportDownloadPath(pathname, pathSlug);

  const [auth, setAuth] = useState<LoadedAuth | null>(null);
  // undefined = 未打开；null = 从顶部“登录”按钮打开（无目标页）；字符串 = 登录后要前往的地址
  const [loginTarget, setLoginTarget] = useState<string | null | undefined>(undefined);
  const [profileOpen, setProfileOpen] = useState(false);
  const [passwordResetOpen, setPasswordResetOpen] = useState(false);
  // StrictMode 下同一张一次性交接票据只发起一次兑换请求，避免二次挂载误触发 410
  const handoffPromiseRef = useRef<{ code: string; promise: Promise<string | null> } | null>(null);
  const refreshedKeyRef = useRef('');

  const handoffFromQuery = searchParams.get(ENTERPRISE_HANDOFF_QUERY_KEY) || '';

  useEffect(() => {
    if (!slug || isReportDownload) return undefined;
    let cancelled = false;

    (async () => {
      const initialCookieToken = readEnterpriseCookieToken(slug);
      let redeemedToken: string | null = null;
      // 系统浏览器经「在浏览器打开」带入的一次性交接票据：先兑票再拉登录态
      const handoff = handoffFromQuery || readEnterpriseHandoffFromLocation();
      if (handoff) {
        stripEnterpriseHandoffFromUrl();
        if (!handoffPromiseRef.current || handoffPromiseRef.current.code !== handoff) {
          handoffPromiseRef.current = {
            code: handoff,
            promise: redeemEnterpriseHandoff(apiBaseUrl, slug, handoff).catch(() => null),
          };
        }
        redeemedToken = await handoffPromiseRef.current.promise;
      }

      const token = readEnterpriseToken(slug);
      try {
        const status = await fetchEnterpriseAuthStatus(apiBaseUrl, slug);
        const latestToken = readEnterpriseToken(slug) || token;
        // localStorage 仍有有效登录态但 cookie 已过期/缺失时补写 cookie，保证后续 SSR 能读到凭证
        if (status.authenticated && latestToken && readEnterpriseCookieToken(slug) !== latestToken) {
          writeEnterpriseToken(slug, latestToken);
        }
        if (!cancelled) {
          setAuth({ slug, status, token: latestToken });
          // 首屏无有效 cookie（或刚通过 handoff 换入新凭证）时，服务端二级页可能已返回空内容，需触发 RSC 刷新
          const needsServerRefresh =
            Boolean(redeemedToken) ||
            Boolean(status.loginRequired && status.authenticated && latestToken && initialCookieToken !== latestToken);
          const refreshKey = `${slug}:${pathname}:${latestToken}`;
          if (needsServerRefresh && refreshedKeyRef.current !== refreshKey) {
            refreshedKeyRef.current = refreshKey;
            router.refresh();
          }
        }
      } catch {
        if (!cancelled) setAuth({ slug, status: UNREACHABLE_STATUS, token: readEnterpriseToken(slug) || token });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, handoffFromQuery, isReportDownload, pathname, router, slug]);

  const status = auth && auth.slug === slug ? auth.status : null;
  const needsLogin = Boolean(status?.loginRequired && !status.authenticated);
  const loadedToken = auth && auth.slug === slug ? auth.token : '';

  // 首页：拦截指向二级页面的站内链接，先弹登录（新标签页打开等带修饰键的点击照常放行，由目标页整页登录兜底）
  useEffect(() => {
    if (!slug || !isHome || !needsLogin) return undefined;
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute('download')) return;
      const target = (anchor.getAttribute('target') || '').toLowerCase();
      if (target && target !== '_self') return;
      const next = protectedNavigationTarget(anchor.href, slug, window.location.origin);
      if (!next) return;
      event.preventDefault();
      event.stopPropagation();
      setLoginTarget(next);
    };
    // 捕获阶段挂在 window 上，先于页面里的链接 / React 事件处理
    window.addEventListener('click', onClick, true);
    return () => window.removeEventListener('click', onClick, true);
  }, [isHome, needsLogin, slug]);

  // 浏览器“后退”从往返缓存恢复页面时，弹窗可能还开着；若期间登录 / 退出过就整页刷新
  useEffect(() => {
    if (!slug || isReportDownload) return undefined;
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setLoginTarget(undefined);
      if (readEnterpriseToken(slug) !== loadedToken) window.location.reload();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [isReportDownload, loadedToken, slug]);

  const closeLogin = useCallback(() => setLoginTarget(undefined), []);
  const closePasswordReset = useCallback(() => setPasswordResetOpen(false), []);

  if (!slug || isReportDownload) return <>{children}</>;

  const brand = brandFromStatus(status);
  const homeHref = `/${slug}`;
  const adminHref = adminHrefFromEnterpriseSlug(slug);
  const isAdminUser = status?.authenticated && status?.profile?.role === 'admin';
  const canResetPassword = status?.authenticated && status?.profile?.hasPhone;
  const passwordResetDialog = canResetPassword && passwordResetOpen ? (
    <EnterpriseLoginDialog
      apiBaseUrl={apiBaseUrl}
      brand={brand}
      slug={slug}
      targetLabel=""
      passwordReset
      onClose={closePasswordReset}
      onSuccess={() => undefined}
    />
  ) : null;
  const logout = () => {
    clearEnterpriseOnboardingLocal(slug, status?.profile?.id);
    clearEnterpriseToken(slug);
    // 二级页面都需要登录，退出后回到首页
    if (isHome) window.location.reload();
    else window.location.assign(homeHref);
  };

  if (isHome) {
    return (
      <>
        {status?.loginRequired ? (
          <EnterpriseSessionBar
            adminHref={isAdminUser ? adminHref : undefined}
            brand={brand}
            profile={status.authenticated ? status.profile : null}
            onLogin={() => setLoginTarget(null)}
            onLogout={logout}
            onResetPassword={canResetPassword ? () => setPasswordResetOpen(true) : undefined}
            onManageProfile={
              status.authenticated && status.profile && !isAdminUser
                ? () => setProfileOpen(true)
                : undefined
            }
          />
        ) : null}
        {children}
        {passwordResetDialog}
        {needsLogin && loginTarget !== undefined ? (
          <EnterpriseLoginDialog
            apiBaseUrl={apiBaseUrl}
            brand={brand}
            slug={slug}
            targetLabel={loginTarget ? describeEnterpriseTarget(loginTarget) : ''}
            onClose={closeLogin}
            onSuccess={(profile: EnterpriseSiteProfile | null) => {
              // 企业管理员从首页登录时直达企业管理后台；点击明确子页时尊重目标页
              if (loginTarget) window.location.assign(loginTarget);
              else if (profile?.role === 'admin') window.location.assign(adminHref);
              else window.location.reload();
            }}
          />
        ) : null}
        {status?.authenticated && status.profile && !isAdminUser ? (
          <EnterpriseProfileDialog
            apiBaseUrl={apiBaseUrl}
            slug={slug}
            open={profileOpen}
            onClose={() => setProfileOpen(false)}
          />
        ) : null}
      </>
    );
  }

  if (!status) return <EnterpriseGateLoading />;

  if (needsLogin) {
    return (
      <EnterpriseLoginScreen
        apiBaseUrl={apiBaseUrl}
        brand={brand}
        homeHref={homeHref}
        slug={slug}
        targetLabel={describeEnterpriseTarget(pathname)}
        onSuccess={(profile: EnterpriseSiteProfile | null) => {
          if (isAdminRoute && profile?.role !== 'admin') {
            window.location.assign(homeHref);
            return;
          }
          window.location.reload();
        }}
      />
    );
  }

  // 企业管理后台路由：仅允许 role === 'admin'，且隐藏员工侧顶部条，由管理后台侧栏/顶栏接管
  if (isAdminRoute) {
    if (!status.loginRequired || status.profile?.role !== 'admin') {
      return (
        <div className="grid min-h-screen place-items-center bg-[#F3F5F8] px-4 py-12">
          <div className="w-full max-w-md rounded-xl border border-[#E6EAF0] bg-white p-8 text-center shadow-sm">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#FCEBEC] text-lg font-bold text-[#C8161D]">
              !
            </div>
            <h1 className="mt-4 text-lg font-bold text-[#0F2E5F]">无权访问企业管理后台</h1>
            <p className="mt-2 text-sm leading-6 text-[#4A5A78]">
              {status.loginRequired
                ? '当前登录账号为员工账号，仅企业管理员账号可访问管理后台。'
                : '该企业站点尚未启用人员表登录，暂不支持企业管理后台。'}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <a
                className="rounded-lg bg-[#1E4C9A] px-4 py-2 text-sm font-medium text-white no-underline hover:bg-[#0F2E5F]"
                href={homeHref}
              >
                返回企业首页
              </a>
              {status.loginRequired ? (
                <button
                  className="rounded-lg border border-[#D0D6E0] bg-white px-4 py-2 text-sm font-medium text-[#0F2E5F] hover:bg-[#F7F9FC]"
                  type="button"
                  onClick={logout}
                >
                  切换管理员账号
                </button>
              ) : null}
            </div>
          </div>
        </div>
      );
    }
    return <>{children}</>;
  }

  return (
    <>
      {status.loginRequired && status.profile ? (
        <EnterpriseSessionBar
          adminHref={isAdminUser ? adminHref : undefined}
          brand={brand}
          profile={status.profile}
          onLogin={() => undefined}
          onLogout={logout}
          onResetPassword={canResetPassword ? () => setPasswordResetOpen(true) : undefined}
          onManageProfile={!isAdminUser ? () => setProfileOpen(true) : undefined}
        />
      ) : null}
      {children}
      {passwordResetDialog}
      {status.loginRequired && status.profile && !isAdminUser ? (
        <EnterpriseProfileDialog
          apiBaseUrl={apiBaseUrl}
          slug={slug}
          open={profileOpen}
          onClose={() => setProfileOpen(false)}
        />
      ) : null}
    </>
  );
}
