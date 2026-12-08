'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import { CorpAdminApiError, exportCorpAdminArchive, fetchCorpAdminDataset } from '@/lib/corp-admin-api';
import {
  PERIOD_OPTIONS,
  chinaDateTimeText,
  downloadBlob,
  isOpenAlert,
  scopeDataset,
  type PeriodKey,
} from '@/lib/corp-admin-metrics';
import { browserLogoUrl, clearEnterpriseToken, fetchEnterpriseAuthStatus } from '@/lib/enterprise-auth';
import { clearEnterpriseOnboardingLocal } from '@/lib/enterprise-onboarding-progress';
import type { CorpAdminDataset } from '@/types/corp-admin';
import AdmAlerts from './Alerts';
import { AdmArchive, AdmArchiveDrawer } from './Archive';
import AdmDashboard from './Dashboard';
import AdmReport from './Report';
import AdmTags from './Tags';
import { AdmEmpty, AdmIcon, admBtn, admCard } from './ui';
import './corp-admin.css';

type TabKey = 'dashboard' | 'report' | 'alerts' | 'archive' | 'tags';

const NAV: Array<{ k: TabKey; label: string; icon: string; title: string; sub: string }> = [
  {
    k: 'dashboard',
    label: '数据概览',
    icon: 'grid',
    title: '数据概览',
    sub: '员工心理档案建设进度、风险分布与群体画像',
  },
  {
    k: 'report',
    label: '总体分析报告',
    icon: 'report',
    title: '总体分析报告',
    sub: '各授权量表统计分布、分组热力对比与自动汇总发现',
  },
  {
    k: 'alerts',
    label: '异常风险提醒',
    icon: 'alert',
    title: '异常风险提醒',
    sub: '触发风险阈值的匿名个案 · 由连心心理同步跟进状态（只读）',
  },
  {
    k: 'archive',
    label: '员工心理档案',
    icon: 'folder',
    title: '员工心理档案',
    sub: '员工实名档案概览 · 测评进度、知识库学习与运营标注（只读）',
  },
  {
    k: 'tags',
    label: '标签与标注',
    icon: 'tag',
    title: '标签库与标注动态',
    sub: '企业专属标签分类、覆盖分布与近期运营标注记录（只读）',
  },
];

function isTabKey(v: string | null): v is TabKey {
  return NAV.some((item) => item.k === v);
}

export interface CorpAdminShellProps {
  slug: string;
  apiBaseUrl: string;
  homeHref: string;
  branding: {
    companyName: string;
    siteName: string;
    logoUrl: string;
  };
  sessionUser: {
    id?: number;
    username?: string;
    realName?: string;
  } | null;
}

export default function CorpAdminApp({
  slug,
  apiBaseUrl,
  homeHref,
  branding,
  sessionUser,
}: CorpAdminShellProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab');

  const [page, setPage] = useState<TabKey>(isTabKey(initialTab) ? initialTab : 'dashboard');
  const [period, setPeriod] = useState<PeriodKey>('all');
  const [dataset, setDataset] = useState<CorpAdminDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [alertId, setAlertId] = useState<string | null>(null);
  const [drawerKey, setDrawerKey] = useState<string | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [resolvedUser, setResolvedUser] = useState(sessionUser);

  useEffect(() => {
    setResolvedUser(sessionUser);
  }, [sessionUser]);

  useEffect(() => {
    if (resolvedUser) return undefined;
    let cancelled = false;
    fetchEnterpriseAuthStatus(apiBaseUrl, slug)
      .then((status) => {
        if (!cancelled && status.authenticated && status.profile?.role === 'admin') {
          setResolvedUser(status.profile);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, resolvedUser, slug]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const result = await fetchCorpAdminDataset(apiBaseUrl, slug);
      setDataset(result);
    } catch (error: unknown) {
      if (error instanceof CorpAdminApiError && error.status === 401) {
        clearEnterpriseToken(slug);
        window.location.reload();
        return;
      }
      setLoadError(error instanceof Error ? error.message : '加载企业后台数据失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl, slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const go = useCallback(
    (next: TabKey) => {
      setPage(next);
      setNavOpen(false);
      window.scrollTo(0, 0);
      const query = new URLSearchParams(searchParams.toString());
      query.set('tab', next);
      router.replace(`?${query.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );

  const scoped = useMemo(() => (dataset ? scopeDataset(dataset, period) : null), [dataset, period]);
  const openCount = useMemo(
    () => (scoped ? scoped.reports.filter((r) => isOpenAlert(r)).length : 0),
    [scoped],
  );
  const periodLabel = PERIOD_OPTIONS.find((o) => o.value === period)?.label || '全部时间';
  const cur = NAV.find((n) => n.k === page) || NAV[0];

  const handleExport = async () => {
    if (!dataset || exporting) return;
    setExporting(true);
    setExportError('');
    try {
      const file = await exportCorpAdminArchive(apiBaseUrl, slug);
      downloadBlob(
        file.blob,
        file.filename || `${dataset.enterprise.companyName || '企业'}-企业管理后台档案汇总.xlsx`,
      );
    } catch (error: unknown) {
      if (error instanceof CorpAdminApiError && error.status === 401) {
        clearEnterpriseToken(slug);
        window.location.reload();
        return;
      }
      setExportError(error instanceof Error ? error.message : '导出失败，请稍后重试');
    } finally {
      setExporting(false);
    }
  };

  const handleLogout = () => {
    clearEnterpriseOnboardingLocal(slug, resolvedUser?.id);
    clearEnterpriseToken(slug);
    window.location.assign(homeHref);
  };

  const displayUser = (resolvedUser?.realName || resolvedUser?.username || '企业管理员').trim();
  const logoUrl = browserLogoUrl(dataset?.enterprise.logoUrl || branding.logoUrl);
  const siteName = dataset?.enterprise.siteName || branding.siteName || '企业 EAP';
  const companyName = dataset?.enterprise.companyName || branding.companyName || '';

  return (
    <div className="adm-root">
      {navOpen && <div className="adm-mask" onClick={() => setNavOpen(false)} />}

      <aside className={`adm-aside${navOpen ? ' open' : ''}`}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '22px 20px',
            borderBottom: '1px solid rgba(255,255,255,.08)',
          }}
        >
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl}
              alt=""
              style={{ width: 38, height: 38, borderRadius: 6, objectFit: 'contain', background: '#fff', padding: 2 }}
            />
          ) : (
            <span
              style={{
                width: 38,
                height: 38,
                borderRadius: 6,
                background: '#1E4C9A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontFamily: 'var(--font-serif)',
              }}
            >
              {siteName.slice(0, 1)}
            </span>
          )}
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 16,
                fontWeight: 700,
                letterSpacing: 1.5,
                fontFamily: 'var(--font-serif)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {siteName}
            </div>
            <div style={{ fontSize: 11, opacity: 0.65, marginTop: 2 }}>企业管理后台 · 只读</div>
          </div>
        </div>

        <nav style={{ padding: '16px 12px', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {NAV.map((n) => {
            const on = n.k === page;
            return (
              <button
                key={n.k}
                type="button"
                className={on ? '' : 'adm-nav'}
                onClick={() => go(n.k)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '11px 14px',
                  borderRadius: 6,
                  border: 'none',
                  cursor: 'pointer',
                  background: on ? '#1E4C9A' : 'transparent',
                  color: on ? '#fff' : 'rgba(255,255,255,.72)',
                  fontSize: 14,
                  fontWeight: on ? 600 : 400,
                  textAlign: 'left',
                }}
              >
                <AdmIcon name={n.icon} size={17} />
                <span style={{ flex: 1 }}>{n.label}</span>
                {n.k === 'alerts' && openCount > 0 && (
                  <span
                    style={{
                      background: '#C8161D',
                      color: '#fff',
                      fontSize: 11,
                      fontWeight: 700,
                      borderRadius: 10,
                      padding: '1px 7px',
                    }}
                  >
                    {openCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div style={{ marginTop: 'auto', padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            style={{
              padding: 14,
              borderRadius: 6,
              background: 'rgba(255,255,255,.05)',
              fontSize: 12,
              lineHeight: 1.7,
              color: 'rgba(255,255,255,.72)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#fff', fontWeight: 600, marginBottom: 6 }}>
              <AdmIcon name="shield" size={14} /> 数据保密与只读说明
            </div>
            企业端仅提供只读查看，不含逐题作答内容；风险提醒采用匿名编号并同步连心心理跟进状态。
          </div>

          <a
            href={homeHref}
            className="adm-nav"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '9px 14px',
              borderRadius: 6,
              color: 'rgba(255,255,255,.8)',
              fontSize: 13,
              textDecoration: 'none',
            }}
          >
            <AdmIcon name="home" size={15} /> 返回企业首页
          </a>
          <button
            type="button"
            onClick={handleLogout}
            className="adm-nav"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '9px 14px',
              borderRadius: 6,
              border: 'none',
              background: 'transparent',
              color: 'rgba(255,255,255,.72)',
              fontSize: 13,
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <AdmIcon name="logout" size={15} /> 退出登录
          </button>
        </div>
      </aside>

      <main className="adm-main">
        <header className="adm-header">
          <button
            type="button"
            className="adm-menu-btn"
            onClick={() => setNavOpen(true)}
            aria-label="打开菜单"
            style={{
              width: 36,
              height: 36,
              borderRadius: 4,
              border: '1px solid #E6EAF0',
              background: '#fff',
              cursor: 'pointer',
              color: '#0F2E5F',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <AdmIcon name="menu" size={16} />
          </button>

          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: '#0F2E5F' }}>{cur.title}</h1>
            <div style={{ fontSize: 12, color: '#8B96A8', marginTop: 3 }}>
              {page === 'dashboard' && dataset
                ? `${companyName || siteName} · 数据更新于 ${chinaDateTimeText(dataset.generatedAt)}`
                : cur.sub}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#fff', border: '1px solid #E6EAF0', borderRadius: 4, padding: '0 10px', height: 36 }}>
              <AdmIcon name="calendar" size={14} color="#4A5A78" />
              <select
                aria-label="统计时间范围"
                value={period}
                onChange={(e) => setPeriod(e.target.value as PeriodKey)}
                style={{
                  border: 'none',
                  outline: 'none',
                  fontSize: 13,
                  color: '#0F2E5F',
                  background: 'transparent',
                  cursor: 'pointer',
                }}
              >
                {PERIOD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              title="刷新数据"
              style={{
                width: 36,
                height: 36,
                borderRadius: 4,
                border: '1px solid #E6EAF0',
                background: '#fff',
                cursor: loading ? 'not-allowed' : 'pointer',
                color: '#0F2E5F',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AdmIcon name="refresh" size={15} />
            </button>

            <button
              type="button"
              onClick={() => go('alerts')}
              title="异常风险提醒"
              style={{
                position: 'relative',
                width: 36,
                height: 36,
                borderRadius: 4,
                border: '1px solid #E6EAF0',
                background: '#fff',
                cursor: 'pointer',
                color: '#0F2E5F',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AdmIcon name="bell" size={16} />
              {openCount > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 7,
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: '#C8161D',
                  }}
                />
              )}
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingLeft: 6 }}>
              <span
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  background: '#1E4C9A',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 14,
                  fontWeight: 600,
                }}
              >
                {displayUser.slice(0, 1)}
              </span>
              <div className="adm-user-meta" style={{ lineHeight: 1.3 }}>
                <div style={{ fontSize: 13, color: '#0F2E5F', fontWeight: 600 }}>{displayUser}</div>
                <div style={{ fontSize: 11, color: '#8B96A8' }}>{companyName || siteName} · 企业管理员</div>
              </div>
            </div>
          </div>
        </header>

        <div className="adm-content">
          {exportError && (
            <div
              style={{
                marginBottom: 16,
                padding: '12px 16px',
                borderRadius: 6,
                background: '#FCEBEC',
                border: '1px solid #F3C4C7',
                color: '#C8161D',
                fontSize: 13,
              }}
            >
              {exportError}
            </div>
          )}

          {!dataset || !scoped ? (
            <div style={admCard}>
              {loading ? (
                <AdmEmpty text="正在加载企业管理后台数据..." />
              ) : (
                <div style={{ textAlign: 'center', padding: '12px 0' }}>
                  <AdmEmpty text={loadError || '企业后台数据暂不可用'} />
                  <div style={{ marginTop: 14, display: 'flex', justifyContent: 'center', gap: 10 }}>
                    <button type="button" onClick={() => void load()} style={{ ...admBtn, background: '#1E4C9A', color: '#fff', border: 'none' }}>
                      重新加载
                    </button>
                    <a href={homeHref} style={{ ...admBtn, textDecoration: 'none' }}>
                      返回企业首页
                    </a>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {page === 'dashboard' && (
                <AdmDashboard
                  dataset={dataset}
                  scoped={scoped}
                  goto={go}
                  openAlert={(id) => {
                    setAlertId(id);
                    go('alerts');
                  }}
                />
              )}
              {page === 'report' && (
                <AdmReport
                  dataset={dataset}
                  scoped={scoped}
                  periodLabel={periodLabel}
                  exporting={exporting}
                  onExport={() => void handleExport()}
                />
              )}
              {page === 'alerts' && (
                <AdmAlerts
                  dataset={dataset}
                  scoped={scoped}
                  selectedId={alertId}
                  setSelectedId={setAlertId}
                />
              )}
              {page === 'archive' && (
                <AdmArchive
                  dataset={dataset}
                  exporting={exporting}
                  onExport={() => void handleExport()}
                  openDrawer={setDrawerKey}
                />
              )}
              {page === 'tags' && <AdmTags dataset={dataset} openDrawer={setDrawerKey} />}
            </>
          )}
        </div>
      </main>

      {drawerKey && dataset && (
        <AdmArchiveDrawer
          apiBaseUrl={apiBaseUrl}
          slug={slug}
          dataset={dataset}
          respondentKey={drawerKey}
          onClose={() => setDrawerKey(null)}
        />
      )}
    </div>
  );
}
