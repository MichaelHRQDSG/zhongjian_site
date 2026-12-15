// @ts-nocheck
'use client';

import React from 'react';
import {
  EAP_MODULES, STATS, ARTICLES, AUDIOS, NAV_ITEMS,
  Icon, CitySkyline,
} from '@/components/shared/data';
import type { Article } from '@/lib/articles';
import MobileNav from '@/components/layout/MobileNav';
import type { ThemeTweaks } from '@/lib/tokens';
import type { SiteBranding } from '@/lib/enterprise-assessments';
import { MOCK_COUNSELORS, type CounselorCard } from '@/lib/counselors';
import { counselorPublicSlug } from '@/lib/counselor-profiles';
import {
  enterpriseSlugFromHomeHref,
  withEnterpriseQuery,
} from '@/lib/enterprise-context';
import { trackEnterpriseLearning } from '@/lib/enterprise-learning';
import { SiteBeian } from '@/components/shared/SiteBeian';

// 方案一：稳重经典 —— 深蓝主导
// 特点：顶部深色导航、大幅数据展示、卡片式网格、庄重的排版

const DEFAULT_BRANDING_FALLBACK: SiteBranding = {
  siteName: '心安 EAP',
  companyName: '',
  logoUrl: '/static/uploads/eap-default-logo.png',
  slogan: '专业测评，贴心陪伴',
  onboardingEntryLabel: '员工心理测评',
  heroSlides: [
    { imageUrl: '/assets/hero-site.jpg', title: '心理测评', desc: '专业量表，帮助你更好认识自己' },
    { imageUrl: '/assets/hero-office.jpg', title: '职场支持', desc: '关注工作压力与情绪健康' },
    { imageUrl: '/assets/hero-family.jpg', title: '生活与家庭', desc: '陪伴你与家人共同成长' },
  ],
};

const DesignV1 = ({
  tweaks,
  branding,
  homeHref = '/',
  onboardingHref = '/onboarding',
  counselors,
  articles,
  contentLocked = false,
}: {
  tweaks?: ThemeTweaks;
  branding?: SiteBranding | null;
  homeHref?: string;
  onboardingHref?: string;
  counselors?: CounselorCard[];
  articles?: Article[];
  /** 企业站未登录：首页照常展示，企业专属图文改为“登录后查看” */
  contentLocked?: boolean;
}) => {
  const [heroSlide, setHeroSlide] = React.useState(0);
  const [heroDragX, setHeroDragX] = React.useState(0);
  const [heroDragging, setHeroDragging] = React.useState(false);
  const heroBoxRef = React.useRef<HTMLDivElement | null>(null);
  const heroDragRef = React.useRef<{
    id: number; x: number; y: number; t: number; locked: boolean; dx: number;
  } | null>(null);
  const primary = tweaks?.primary || '#1E4C9A';
  const primaryDark = tweaks?.primaryDark || '#0F2E5F';
  const accent = tweaks?.accent || '#C8161D';
  const warm = tweaks?.warm || '#F5EFE6';
  const brand = branding || DEFAULT_BRANDING_FALLBACK;
  // 传入空数组时不回退 mock（真实模式拉取失败应显示空，而不是模拟咨询师）
  const counselorList = counselors != null ? counselors : MOCK_COUNSELORS;
  const companyName = (brand.companyName || '').trim();
  const onboardingEntryLabel = (brand.onboardingEntryLabel || '').trim() || '员工心理测评';
  const hideConsultation = Boolean(brand.hideConsultation);
  const hideLibrary = Boolean(brand.hideLibrary);
  const enterpriseSlug = enterpriseSlugFromHomeHref(homeHref);
  const siteLink = React.useCallback(
    (href: string) => withEnterpriseQuery(href, enterpriseSlug),
    [enterpriseSlug],
  );
  const navItems = NAV_ITEMS
    .filter((item) => !(hideConsultation && item.href === '#consultation'))
    .filter((item) => !(hideLibrary && item.href === '#library'))
    .map((item) => (
      item.href === '/onboarding' ? { ...item, label: onboardingEntryLabel } : item
    ));
  const serviceModules = EAP_MODULES.filter((item) => {
    if (hideConsultation && item.id === 'consultation') return false;
    if (hideLibrary && item.id === 'library') return false;
    return true;
  });
  const serviceCount = serviceModules.length;
  const servicesDesc = !hideLibrary && !hideConsultation
    ? '从心理建档、日常陪伴到专业咨询 —— 三个入口，陪你走过每一段路'
    : !hideLibrary && hideConsultation
      ? '从心理建档到日常陪伴 —— 陪你走过每一段路'
      : hideLibrary && !hideConsultation
        ? '从心理建档到专业咨询 —— 陪你走过每一段路'
        : '完成心理建档与心理测评 —— 陪你走过这一段路';
  const heroServicesHint = !hideLibrary && !hideConsultation
    ? '心理测评 · 心理知识库 · 预约咨询 —— 三个入口陪你走过每一段路'
    : !hideLibrary && hideConsultation
      ? '心理测评 · 心理知识库 —— 陪你走过每一段路'
      : hideLibrary && !hideConsultation
        ? '心理测评 · 预约咨询 —— 陪你走过每一段路'
        : '心理测评 —— 陪你走过每一段路';
  const serviceGridStyle = serviceCount <= 1
    ? { display: 'grid', gridTemplateColumns: '1fr', gap: 20, marginTop: 64, maxWidth: 880, marginLeft: 'auto', marginRight: 'auto' }
    : serviceCount === 2
      ? { display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 20, marginTop: 64 }
      : { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 20, marginTop: 64 };
  const homeArticles = (articles ?? ARTICLES).slice(0, 3);
  const heroScenes = (brand.heroSlides?.length ? brand.heroSlides : DEFAULT_BRANDING_FALLBACK.heroSlides)
    .map((slide) => ({
      img: slide.imageUrl,
      title: slide.title,
      desc: slide.desc,
    }));

  React.useEffect(() => {
    // 拖动中暂停；松手或手动切换后重新计时
    if (heroScenes.length <= 1 || heroDragging) return undefined;
    const t = setTimeout(() => setHeroSlide((s) => (s + 1) % heroScenes.length), 5000);
    return () => clearTimeout(t);
  }, [heroScenes.length, heroSlide, heroDragging]);

  const heroCount = heroScenes.length;
  const onHeroPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (heroCount <= 1) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    heroDragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(), locked: false, dx: 0 };
  };
  const onHeroPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = heroDragRef.current;
    if (!d || d.id !== e.pointerId) return;
    let dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.locked) {
      // 横向位移明显大于纵向时才进入“滑动”，不影响页面上下滚动
      if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      d.locked = true;
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
      setHeroDragging(true);
    }
    // 首张向右拉 / 末张向左拉：加阻尼，给出“到头了”的手感
    if ((heroSlide === 0 && dx > 0) || (heroSlide === heroCount - 1 && dx < 0)) dx *= 0.35;
    d.dx = dx;
    setHeroDragX(dx);
  };
  const finishHeroDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = heroDragRef.current;
    if (!d || d.id !== e.pointerId) return;
    heroDragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
    setHeroDragging(false);
    setHeroDragX(0);
    if (!d.locked) return;
    const width = heroBoxRef.current?.clientWidth || 320;
    const elapsed = Math.max(1, Date.now() - d.t);
    const velocity = Math.abs(d.dx) / elapsed; // px/ms
    const passed = Math.abs(d.dx) > width * 0.2 || (velocity > 0.45 && Math.abs(d.dx) > 24);
    if (!passed) return;
    setHeroSlide((s) => Math.max(0, Math.min(heroCount - 1, s + (d.dx < 0 ? 1 : -1))));
  };

  React.useEffect(() => {
    try {
      if (enterpriseSlug) {
        sessionStorage.setItem('gxa-enterprise-slug', enterpriseSlug);
      }
    } catch {}
  }, [enterpriseSlug]);

  return (
    <div className="gxa-home" style={{ background: '#FFFFFF', color: '#1A2846', fontFamily: '"Noto Sans SC", "PingFang SC", system-ui, sans-serif', minHeight: '100vh', overflow: 'visible' }}>

      {/* ==================== 主导航 ==================== */}
      <header className="zj-sticky-header" style={{ background: '#fff', borderBottom: '1px solid #E8ECF3', position: 'sticky', top: 'var(--zj-session-bar-offset, 0px)', zIndex: 50 }}>
        <div className="gxa-home-header-inner" style={{ maxWidth: 1360, margin: '0 auto', padding: '18px 40px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <a href={homeHref} className="gxa-onb-brand-link" style={{ display: 'flex', alignItems: 'center', gap: 14, textDecoration: 'none', color: 'inherit', minWidth: 0 }}>
            <img src={brand.logoUrl} alt={brand.siteName} className="gxa-onb-brand-logo" style={{ height: 48, width: 48, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }}/>
            <div style={{ minWidth: 0 }}>
              <div className="gxa-onb-brand-title" style={{ fontSize: 20, fontWeight: 700, letterSpacing: 2, color: primary, fontFamily: '"Noto Serif SC", serif' }}>{brand.siteName}</div>
              {companyName ? (
                <div className="gxa-onb-brand-sub" style={{ fontSize: 11, color: '#4A5A78', letterSpacing: 1, marginTop: 2 }}>{companyName}</div>
              ) : null}
            </div>
          </a>

          <nav className="gxa-nav-desktop" style={{ display: 'flex', alignItems: 'center', gap: 32, flexShrink: 0 }}>
            {navItems.map(item => (
              <a key={item.label} href={item.href === '/onboarding' ? onboardingHref : (item.href.startsWith('#') ? siteLink(item.href) : siteLink(item.href))} style={{
                color: '#1A2846', textDecoration: 'none',
                fontSize: 15, fontWeight: 500,
                display: 'inline-flex', alignItems: 'center', gap: 6,
              }}>
                {item.label}
                {item.badge && (
                  <span style={{
                    fontSize: 9, fontWeight: 700, letterSpacing: 1,
                    background: accent, color: '#fff',
                    padding: '2px 5px', borderRadius: 2,
                  }}>{item.badge}</span>
                )}
              </a>
            ))}
          </nav>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
            <div className="gxa-nav-cta" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <a href={onboardingHref} style={{ background: 'transparent', border: '1px solid #D0D6E0', color: '#1A2846', padding: '10px 18px', borderRadius: 4, fontSize: 14, cursor: 'pointer', textDecoration: 'none' }}>
                心理测评
              </a>
              {!hideConsultation && (
                <a href={siteLink('#consultation')} style={{ background: primary, border: 'none', color: '#fff', padding: '10px 22px', borderRadius: 4, fontSize: 14, cursor: 'pointer', fontWeight: 500, textDecoration: 'none' }}>
                  预约咨询
                </a>
              )}
            </div>
            <MobileNav
              siteName={brand.siteName}
              homeHref={homeHref}
              onboardingHref={onboardingHref}
              onboardingEntryLabel={onboardingEntryLabel}
              hideConsultation={hideConsultation}
              hideLibrary={hideLibrary}
            />
          </div>
        </div>
      </header>

      {/* ==================== HERO 分屏 ==================== */}
      <section style={{ background: `linear-gradient(180deg, ${warm} 0%, #FBF7F0 100%)`, position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, color: primary }}>
          <CitySkyline color={primary} opacity={0.08} height={120} />
        </div>
        <div className="gxa-hero" style={{ maxWidth: 1360, margin: '0 auto', padding: '90px 40px 110px', display: 'grid', gridTemplateColumns: '1.05fr 1fr', gap: 80, alignItems: 'center', position: 'relative' }}>
          {/* 左：文案 */}
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, background: '#fff', border: `1px solid ${primary}20`, padding: '8px 16px', borderRadius: 40, fontSize: 13, color: primary, marginBottom: 32 }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: accent }}/>
              {companyName ? `${companyName} · EAP 员工帮助计划` : 'EAP 员工帮助计划 · 心理测评与咨询'}
            </div>

            <h1 className="gxa-hero-title" style={{ fontFamily: '"Noto Serif SC", serif', fontSize: 62, fontWeight: 700, lineHeight: 1.15, letterSpacing: 2, margin: 0, color: '#0F2E5F' }}>
              {brand.slogan}
            </h1>

            <p style={{ fontSize: 17, lineHeight: 1.9, color: '#4A5A78', marginTop: 32, maxWidth: 520 }}>
              无论你正经历职场压力、情绪困扰，还是希望更好地认识自己，
              我们都在这里，以专业与尊重陪伴你走过每一程。
            </p>

            <div className="gxa-hero-actions" style={{ display: 'flex', gap: 16, marginTop: 44, flexWrap: 'wrap' }}>
              <a href={onboardingHref} style={{ background: '#fff', color: primary, border: `1.5px solid ${primary}`, padding: '16px 32px', fontSize: 15, borderRadius: 4, cursor: 'pointer', fontWeight: 500, textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
                {onboardingEntryLabel}
              </a>
              {!hideConsultation && (
                <a href={siteLink('#consultation')} style={{ background: primary, color: '#fff', border: 'none', padding: '16px 32px', fontSize: 15, borderRadius: 4, cursor: 'pointer', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}>
                  预约心理咨询 <Icon name="arrow" size={16} />
                </a>
              )}
            </div>

            {/* 了解 EAP 服务横幅 → 二级介绍页 */}
            <a href={siteLink('/eap-services')} style={{
              display: 'flex', alignItems: 'center', gap: 20,
              marginTop: 40, padding: '20px 24px',
              background: '#fff',
              border: `1px solid ${primary}20`,
              borderLeft: `4px solid ${primary}`,
              borderRadius: 6,
              textDecoration: 'none',
              boxShadow: '0 8px 24px -12px rgba(15,46,95,.15)',
              position: 'relative',
              overflow: 'hidden',
              transition: 'all .3s',
            }} className="onboarding-banner gxa-onboarding-banner">
              <div style={{
                position: 'absolute', top: -30, right: -30,
                width: 120, height: 120, borderRadius: '50%',
                background: `${primary}08`,
              }}/>
              <div style={{
                width: 52, height: 52, borderRadius: 8,
                background: `linear-gradient(135deg, ${primary}, ${primaryDark})`,
                color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0, position: 'relative',
              }}>
                <Icon name="book" size={22}/>
              </div>
              <div style={{ flex: 1, position: 'relative' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <span style={{ fontSize: 12, color: primary, letterSpacing: 1, fontWeight: 500 }}>核心服务</span>
                </div>
                <div style={{ fontSize: 17, fontWeight: 600, color: '#0F2E5F', fontFamily: '"Noto Serif SC", serif', letterSpacing: 1 }}>
                  了解 EAP 服务
                </div>
                <div style={{ fontSize: 13, color: '#4A5A78', marginTop: 4 }}>
                  {heroServicesHint}
                </div>
              </div>
              <div style={{ color: primary, display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 500, position: 'relative', flexShrink: 0 }}>
                查看服务 <Icon name="arrow" size={16}/>
              </div>
            </a>

            {/* 信任标记 */}
            <div className="gxa-hero-trust" style={{ marginTop: 32, paddingTop: 28, borderTop: '1px solid #E0D5C4', display: 'flex', gap: 40, flexWrap: 'wrap' }}>
              {[
                { icon: 'shield', text: '严格保密' },
                { icon: 'check', text: '专业资质' },
                { icon: 'clock', text: '专业陪伴' },
              ].map(item => (
                <div key={item.text} style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#4A5A78', fontSize: 14 }}>
                  <div style={{ width: 36, height: 36, borderRadius: '50%', background: `${primary}12`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: primary, flexShrink: 0 }}>
                    <Icon name={item.icon} size={18}/>
                  </div>
                  {item.text}
                </div>
              ))}
            </div>
          </div>

          {/* 右：轮播 */}
          <div style={{ position: 'relative' }}>
            <div
              ref={heroBoxRef}
              className="gxa-hero-carousel"
              onPointerDown={onHeroPointerDown}
              onPointerMove={onHeroPointerMove}
              onPointerUp={finishHeroDrag}
              onPointerCancel={finishHeroDrag}
              style={{ position: 'relative', aspectRatio: '4/5', borderRadius: 8, overflow: 'hidden', boxShadow: '0 30px 60px -20px rgba(15,46,95,.25)', cursor: heroCount > 1 ? (heroDragging ? 'grabbing' : 'grab') : 'default' }}
            >
              {/* 横向滑轨：手指拖动时跟手，松手后吸附到最近一张 */}
              <div
                style={{
                  display: 'flex',
                  height: '100%',
                  width: '100%',
                  transform: `translate3d(calc(${-heroSlide * 100}% + ${heroDragX}px), 0, 0)`,
                  transition: heroDragging ? 'none' : 'transform .45s cubic-bezier(.22,.8,.3,1)',
                  willChange: 'transform',
                }}
              >
                {heroScenes.map((scene, i) => (
                  <div key={i} style={{ position: 'relative', flex: '0 0 100%', width: '100%', height: '100%' }}>
                    <img
                      src={scene.img}
                      alt={scene.title}
                      draggable={false}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }}
                    />
                    {/* 底部说明卡 */}
                    <div style={{
                      position: 'absolute', bottom: 24, left: 24, right: 24,
                      background: 'rgba(255,255,255,.96)', backdropFilter: 'blur(20px)',
                      padding: '18px 22px', borderRadius: 6,
                      borderLeft: `3px solid ${primary}`,
                    }}>
                      <div style={{ fontSize: 13, color: primary, fontWeight: 600, letterSpacing: 1 }}>{scene.title}</div>
                      <div style={{ fontSize: 14, color: '#4A5A78', marginTop: 4 }}>{scene.desc}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 指示器 */}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 24 }}>
              {heroScenes.map((_, i) => (
                <button key={i} onClick={() => setHeroSlide(i)} aria-label={`切换到第 ${i + 1} 张`} style={{
                  width: heroSlide === i ? 32 : 8, height: 8, borderRadius: 4,
                  background: heroSlide === i ? primary : '#D0D6E0',
                  border: 'none', cursor: 'pointer', transition: 'all .4s',
                }}/>
              ))}
            </div>

          </div>
        </div>
      </section>

      {/* ==================== 数据条 ==================== */}
      <section className="gxa-stats-section" style={{ background: primaryDark, color: '#fff', padding: '48px 0' }}>
        <div className="gxa-stats" style={{ maxWidth: 1360, margin: '0 auto', padding: '0 40px', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 40 }}>
          {STATS.map((s, i) => (
            <div key={i} style={{ textAlign: 'center', position: 'relative', paddingLeft: i > 0 ? 40 : 0, borderLeft: i > 0 ? '1px solid rgba(255,255,255,.15)' : 'none' }}>
              <div style={{ fontSize: 48, fontWeight: 700, fontFamily: '"Noto Serif SC", serif', letterSpacing: 1 }}>{s.num}</div>
              <div style={{ fontSize: 14, opacity: .75, marginTop: 6, letterSpacing: 1 }}>{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ==================== 核心服务 · 四大模块 ==================== */}
      <section id="services" style={{ padding: '110px 0', background: '#FBFAF7' }}>
        <div style={{ maxWidth: 1360, margin: '0 auto', padding: '0 40px' }}>
          <SectionTitle
            eyebrow="核心服务"
            title="陪你走过每一段路"
            desc={servicesDesc}
            primary={primary}
          />

          <div
            className={`gxa-services gxa-services--${serviceCount <= 1 ? '1' : serviceCount === 2 ? '2' : '3'}`}
            style={serviceGridStyle}
          >
            {serviceModules.map(m => {
              const isNew = m.badge === 'NEW';
              const href = m.id === 'onboarding' ? onboardingHref : `#${m.id}`;
              const featuredSpan = serviceCount >= 3 && isNew;
              return (
                <a key={m.id} href={href} style={{
                  background: isNew
                    ? `linear-gradient(135deg, ${primary} 0%, ${primaryDark} 100%)`
                    : '#fff',
                  color: isNew ? '#fff' : 'inherit',
                  padding: isNew ? '40px 36px' : '32px 24px', borderRadius: 6,
                  border: isNew ? 'none' : '1px solid #E8ECF3',
                  textDecoration: 'none',
                  display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
                  transition: 'all .3s',
                  position: 'relative', overflow: 'hidden',
                  gridColumn: featuredSpan ? 'span 2' : 'auto',
                  boxShadow: isNew ? `0 20px 40px -20px ${primary}66` : 'none',
                }}
                  className="module-card"
                >
                  {isNew && (
                    <>
                      <div style={{ position: 'absolute', top: -40, right: -40, width: 180, height: 180, borderRadius: '50%', background: 'rgba(255,255,255,.06)' }}/>
                      <div style={{ position: 'absolute', bottom: -60, right: -60, width: 200, height: 200, borderRadius: '50%', border: '1px solid rgba(255,255,255,.08)' }}/>
                      <span style={{
                        position: 'absolute', top: 20, right: 20,
                        fontSize: 10, fontWeight: 700, letterSpacing: 1,
                        background: accent, color: '#fff',
                        padding: '3px 10px', borderRadius: 3,
                      }}>NEW</span>
                    </>
                  )}
                  <div style={{ position: 'relative' }}>
                    <div style={{
                      width: isNew ? 56 : 48, height: isNew ? 56 : 48, borderRadius: 6,
                      background: isNew ? 'rgba(255,255,255,.15)' : (m.urgent ? `${accent}12` : `${primary}0C`),
                      color: isNew ? '#fff' : (m.urgent ? accent : primary),
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      marginBottom: isNew ? 24 : 16,
                    }}>
                      <Icon name={m.icon} size={isNew ? 28 : 22} stroke={1.5}/>
                    </div>
                    <h3 style={{
                      fontSize: isNew ? 24 : 17, fontWeight: 600, margin: 0,
                      color: isNew ? '#fff' : '#0F2E5F',
                      fontFamily: '"Noto Serif SC", serif', letterSpacing: 1,
                      lineHeight: 1.3,
                    }}>
                      {m.id === 'onboarding' ? onboardingEntryLabel : m.title}
                      {m.urgent && !isNew && <span style={{ fontSize: 11, color: accent, marginLeft: 8, padding: '2px 8px', background: `${accent}12`, borderRadius: 3, fontFamily: 'sans-serif', letterSpacing: 0 }}>紧急</span>}
                    </h3>
                    <p style={{
                      fontSize: isNew ? 14 : 13,
                      color: isNew ? 'rgba(255,255,255,.85)' : '#4A5A78',
                      lineHeight: 1.75, margin: isNew ? '14px 0 0' : '8px 0 0',
                      maxWidth: isNew ? 320 : 'auto',
                    }}>{m.desc}</p>
                  </div>
                  <div style={{
                    marginTop: isNew ? 28 : 16,
                    display: 'flex', alignItems: 'center', gap: 6,
                    color: isNew ? '#fff' : primary,
                    fontSize: isNew ? 14 : 12, fontWeight: 500,
                    position: 'relative',
                  }}>
                    {isNew ? '立即开始测评' : '进入了解'} <Icon name="arrow" size={isNew ? 16 : 13}/>
                  </div>
                </a>
              );
            })}
          </div>
        </div>
      </section>

      {/* ==================== 心理知识库（合并：故事 + 图文 + 音频） ==================== */}
      {!hideLibrary && (
      <section id="library" style={{ padding: '110px 0', background: warm }}>
        <div style={{ maxWidth: 1360, margin: '0 auto', padding: '0 40px' }}>
          <SectionTitle
            eyebrow="心理知识库"
            title="图文与音频  疑惑时先来看看"
            desc="心理图文的专业解读、伴你入眠的疗愈音频 —— 求助之前，你并不孤单"
            primary={primary}
          />

          {/* 心理图文 + 音频 —— 双栏紧凑呈现 */}
          <div className="gxa-library" style={{ marginTop: 64, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 40 }}>
            {/* 图文 */}
            <div style={{ background: '#fff', padding: 32, borderRadius: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
                <h3 style={{ fontSize: 18, fontWeight: 600, margin: 0, color: '#0F2E5F', fontFamily: '"Noto Serif SC", serif', letterSpacing: 1 }}>
                  <span style={{ display: 'inline-block', width: 4, height: 18, background: primary, verticalAlign: 'middle', marginRight: 12, transform: 'translateY(-1px)' }}/>
                  心理图文
                </h3>
                <a href={siteLink('/articles')} style={{ fontSize: 12, color: primary, textDecoration: 'none' }}>更多 →</a>
              </div>
              {contentLocked ? (
                <LockedArticles primary={primary} href={siteLink('/articles')}/>
              ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {homeArticles.map((a, i) => (
                  <a key={a.slug || i} href={siteLink(`/articles/${a.slug}`)} style={{ display: 'flex', gap: 16, textDecoration: 'none', color: 'inherit', padding: '14px 8px', borderRadius: 4, transition: 'background .2s', borderBottom: i < ARTICLES.length - 1 ? '1px solid #F0EBE0' : 'none' }} className="article-row">
                    <div style={{ width: 100, height: 70, flexShrink: 0, borderRadius: 4, overflow: 'hidden' }}>
                      <img src={a.img} alt={a.title} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}/>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                        {a.tags.slice(0, 2).map(t => (<span key={t} style={{ fontSize: 11, color: primary, background: `${primary}0C`, padding: '2px 8px', borderRadius: 3 }}>{t}</span>))}
                      </div>
                      <h4 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: '#0F2E5F', fontFamily: '"Noto Serif SC", serif', lineHeight: 1.4 }}>{a.title}</h4>
                      <div style={{ fontSize: 12, color: '#8B96A8', marginTop: 6 }}>{a.duration}</div>
                    </div>
                  </a>
                ))}
              </div>
              )}
            </div>

            {/* 音频 */}
            <div style={{ background: `linear-gradient(135deg, ${primary} 0%, ${primaryDark} 100%)`, padding: 32, borderRadius: 6, color: '#fff', position: 'relative', overflow: 'hidden' }}>
              <div style={{ position: 'absolute', top: -40, right: -40, width: 200, height: 200, borderRadius: '50%', background: 'rgba(255,255,255,.04)' }}/>
              <div style={{ position: 'absolute', top: -80, right: -80, width: 280, height: 280, borderRadius: '50%', border: '1px solid rgba(255,255,255,.08)' }}/>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24, position: 'relative' }}>
                <h3 style={{ fontSize: 18, fontWeight: 600, margin: 0, color: '#fff', fontFamily: '"Noto Serif SC", serif', letterSpacing: 1 }}>
                  <span style={{ display: 'inline-block', width: 4, height: 18, background: '#fff', verticalAlign: 'middle', marginRight: 12, transform: 'translateY(-1px)', opacity: .5 }}/>
                  心理音画
                </h3>
                <a href={siteLink('/audios')} style={{ fontSize: 12, color: '#fff', textDecoration: 'none', opacity: .8 }}>更多 →</a>
              </div>
              <AudioPlayerList audios={AUDIOS} primary={primary} enterpriseSlug={enterpriseSlug}/>
            </div>
          </div>
        </div>
      </section>
      )}

      {/* ==================== 预约咨询 · 咨询师团队 ==================== */}
      {!hideConsultation && (
      <section id="consultation" style={{ padding: '110px 0', background: '#fff' }}>
        <div style={{ maxWidth: 1360, margin: '0 auto', padding: '0 40px' }}>
          <SectionTitle
            eyebrow="预约咨询"
            title="你可以选择你信任的咨询师"
            desc="提供持证咨询师，涵盖情绪疏导、职场压力、婚姻家庭、创伤修复等方向"
            primary={primary}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20 }}>
            <a href={siteLink('/counselors')} style={{ fontSize: 14, color: primary, textDecoration: 'none', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              了解更多 <Icon name="arrow" size={14} />
            </a>
          </div>

          {/* 咨询师团队 —— 卡片横排（模拟数据或 production 真实数据） */}
          <div className="gxa-counselors" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 20, marginTop: 24 }}>
            {counselorList.length === 0 && (
              <p style={{ gridColumn: '1 / -1', margin: 0, fontSize: 14, color: '#8B96A8' }}>暂无咨询师</p>
            )}
            {counselorList.map((c, i) => (
              <a key={c.slug || c.accountId || `${c.name}-${i}`} href={siteLink(`/counselors/${counselorPublicSlug(c)}`)} style={{
                background: '#fff', border: '1px solid #E8ECF3', padding: 28, borderRadius: 6,
                textAlign: 'center', transition: 'all .3s', textDecoration: 'none', color: 'inherit', display: 'block',
              }} className="counselor-card">
                {c.avatarUrl ? (
                  <img
                    src={c.avatarUrl}
                    alt={c.name}
                    style={{
                      width: 88, height: 88, borderRadius: '50%', objectFit: 'cover',
                      margin: '0 auto 18px', display: 'block',
                      boxShadow: `0 8px 20px -8px ${primary}80`,
                    }}
                  />
                ) : (
                  <div style={{
                    width: 88, height: 88, borderRadius: '50%',
                    background: `linear-gradient(135deg, ${primary} 0%, ${primaryDark} 100%)`,
                    color: '#fff',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 32, fontWeight: 600, fontFamily: '"Noto Serif SC", serif',
                    letterSpacing: 1, margin: '0 auto 18px',
                    boxShadow: `0 8px 20px -8px ${primary}80`,
                  }}>{c.name.charAt(0)}</div>
                )}
                <h4 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: '#0F2E5F', fontFamily: '"Noto Serif SC", serif' }}>{c.name}</h4>
                <div style={{ fontSize: 12, color: '#4A5A78', marginTop: 4 }}>{c.title}</div>
                <div style={{ display: 'flex', gap: 6, marginTop: 14, flexWrap: 'wrap', justifyContent: 'center' }}>
                  {c.tags.map(t => (
                    <span key={t} style={{ fontSize: 11, color: '#4A5A78', border: '1px solid #E0E4EC', padding: '2px 8px', borderRadius: 3 }}>{t}</span>
                  ))}
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', gap: 20, marginTop: 14, fontSize: 12, color: '#8B96A8', paddingTop: 14, borderTop: '1px solid #F0EBE0' }}>
                  <span>执业 {c.years}</span>
                  <span>{c.cases} {c.casesUnit || '案例'}</span>
                </div>
              </a>
            ))}
          </div>
          {counselorList.length > 1 && (
            <div className="gxa-swipe-hint" aria-hidden="true" style={{ alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 2, fontSize: 12, color: '#8B96A8' }}>
              <span>←</span><span>左右滑动查看更多咨询师</span><span>→</span>
            </div>
          )}

          {/* 预约流程简说 + CTA */}
          <div style={{ marginTop: 56, background: warm, borderRadius: 8, padding: '40px 48px', display: 'grid', gridTemplateColumns: '1fr auto', gap: 40, alignItems: 'center' }} className="gxa-book-cta">
            <div>
              <div style={{ fontSize: 13, color: primary, letterSpacing: 2, marginBottom: 12, fontWeight: 500 }}>3 步完成预约</div>
              <div style={{ display: 'flex', gap: 32, marginTop: 8 }}>
                {[
                  { n: 1, title: '选择方向', desc: '按困扰或咨询师筛选' },
                  { n: 2, title: '联系咨询助理', desc: '了解咨询过程 / 填写预约表单 / 助理推送预约订单' },
                  { n: 3, title: '完成预约', desc: '首次咨询免费' },
                ].map(s => (
                  <div key={s.n} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ width: 36, height: 36, borderRadius: '50%', background: '#fff', color: primary, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 600, fontFamily: '"Noto Serif SC", serif', flexShrink: 0, border: `1.5px solid ${primary}30` }}>{s.n}</div>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 600, color: '#0F2E5F' }}>{s.title}</div>
                      <div style={{ fontSize: 12, color: '#4A5A78', maxWidth: 180, lineHeight: 1.5 }}>{s.desc}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <a href={siteLink('/contact')} style={{ background: primary, color: '#fff', border: 'none', padding: '16px 32px', borderRadius: 4, fontSize: 15, fontWeight: 500, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, boxShadow: `0 10px 24px -10px ${primary}66`, textDecoration: 'none' }}>
              联系助理 <Icon name="arrow" size={16}/>
            </a>
          </div>
        </div>
      </section>
      )}

      {/* ==================== 我们的理念 ==================== */}
      <section style={{ padding: '120px 0', background: '#fff', textAlign: 'center' }}>
        <div style={{ maxWidth: 900, margin: '0 auto', padding: '0 40px' }}>
          <h2 className="gxa-philosophy-title" style={{ fontFamily: '"Noto Serif SC", serif', fontSize: 34, fontWeight: 500, lineHeight: 1.7, color: '#0F2E5F', letterSpacing: 2, margin: 0 }}>
            倾听内心，守护成长。<br/>
            专业测评与心理咨询，陪你走过<span style={{ color: primary }}>情绪的每一程</span>。
          </h2>
          <p style={{ fontSize: 15, color: '#4A5A78', lineHeight: 2, marginTop: 24, maxWidth: 640, margin: '24px auto 0' }}>
            我们相信，每一位员工都值得被温柔以待。
            这里提供专业的心理测评量表与咨询服务，帮助你认识自己、疏导压力、重建力量。
            这里没有病人和医生，只有求助者与陪伴者。
          </p>
          <div style={{ marginTop: 40, fontSize: 14, color: primary, letterSpacing: 4 }}>—— EAP 服务团队 ——</div>
        </div>
      </section>

      {/* ==================== 页脚 ==================== */}
      <Footer
        branding={brand}
        onboardingEntryLabel={onboardingEntryLabel}
        onboardingHref={onboardingHref}
        homeHref={homeHref}
        hideConsultation={hideConsultation}
        hideLibrary={hideLibrary}
        primary={primary}
        primaryDark={primaryDark}
        accent={accent}
      />

      <style>{`
        .module-card:hover {
          border-color: ${primary}60 !important;
          box-shadow: 0 10px 30px -10px ${primary}25;
          transform: translateY(-2px);
        }
        .article-row:hover {
          background: ${warm};
        }
        .onboarding-banner:hover {
          border-color: ${primary}50 !important;
          box-shadow: 0 14px 32px -14px ${primary}30 !important;
          transform: translateY(-2px);
        }
        .counselor-card:hover {
          border-color: ${primary}40 !important;
          box-shadow: 0 10px 30px -12px ${primary}25;
          transform: translateY(-2px);
        }
      `}</style>
    </div>
  );
};

// 通用 section 标题
const SectionTitle = ({ eyebrow, title, desc, primary, align = 'center' }) => (
  <div style={{ textAlign: align, maxWidth: align === 'center' ? 720 : undefined, margin: align === 'center' ? '0 auto' : 0 }}>
    <div style={{ fontSize: 13, color: primary, letterSpacing: 3, marginBottom: 12, fontWeight: 500 }}>{eyebrow.toUpperCase()}</div>
    <h2 className="gxa-section-title" style={{ fontFamily: '"Noto Serif SC", serif', fontSize: 40, fontWeight: 700, margin: 0, color: '#0F2E5F', letterSpacing: 2, lineHeight: 1.3 }}>
      {title}
    </h2>
    {desc && <p style={{ fontSize: 15, color: '#4A5A78', lineHeight: 1.9, marginTop: 20 }}>{desc}</p>}
  </div>
);

// 未登录时的心理图文占位：模糊的列表骨架 + “登录查看”（点击即走二级页面登录流程）
const LockedArticles = ({ primary, href }) => (
  <div style={{ position: 'relative', borderRadius: 6, overflow: 'hidden' }}>
    {[0, 1, 2].map((i) => (
      <div key={i} aria-hidden="true" style={{ display: 'flex', gap: 16, padding: '14px 8px', borderBottom: i < 2 ? '1px solid #F0EBE0' : 'none', filter: 'blur(1.5px)', opacity: 0.6 }}>
        <div style={{ width: 100, height: 70, flexShrink: 0, borderRadius: 4, background: 'linear-gradient(135deg, #E3E9F3 0%, #F3EDE3 100%)' }}/>
        <div style={{ flex: 1, minWidth: 0, paddingTop: 2 }}>
          <div style={{ width: 56, height: 16, borderRadius: 3, background: `${primary}14`, marginBottom: 10 }}/>
          <div style={{ width: `${82 - i * 12}%`, height: 14, borderRadius: 3, background: '#E6EAF1', marginBottom: 8 }}/>
          <div style={{ width: '38%', height: 11, borderRadius: 3, background: '#EEF1F6' }}/>
        </div>
      </div>
    ))}
    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 20, textAlign: 'center', background: 'linear-gradient(180deg, rgba(255,255,255,.5) 0%, rgba(255,255,255,.9) 55%)' }}>
      <span style={{ width: 44, height: 44, borderRadius: '50%', background: `${primary}12`, color: primary, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/>
          <path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7"/>
        </svg>
      </span>
      <div style={{ fontSize: 15, fontWeight: 600, color: '#0F2E5F', fontFamily: '"Noto Serif SC", serif', letterSpacing: 1 }}>企业专属心理图文</div>
      <div style={{ fontSize: 12, color: '#4A5A78' }}>登录后即可阅读全部文章</div>
      <a href={href} style={{ marginTop: 6, background: primary, color: '#fff', padding: '9px 22px', borderRadius: 4, fontSize: 13, fontWeight: 500, textDecoration: 'none', boxShadow: `0 10px 20px -12px ${primary}` }}>
        登录查看
      </a>
    </div>
  </div>
);

// 页脚组件
const Footer = ({ branding, onboardingEntryLabel, onboardingHref = '/onboarding', homeHref = '/', hideConsultation = false, hideLibrary = false, primary, primaryDark, accent }) => {
  const companyName = (branding.companyName || '').trim();
  const entryLabel = (onboardingEntryLabel || '').trim() || '员工心理测评';
  const enterpriseSlug = enterpriseSlugFromHomeHref(homeHref);
  const hashHref = (hash) => (homeHref === '/' ? `#${hash}` : `${homeHref}#${hash}`);
  const serviceItems = [
    { label: entryLabel, href: onboardingHref },
    ...(!hideLibrary ? [{ label: '心理知识库', href: hashHref('library') }] : []),
  ];
  const columns = [
    {
      title: '心理服务',
      items: serviceItems,
    },
    ...(!hideConsultation ? [{
      title: '专业支持',
      items: [
        { label: '预约咨询', href: hashHref('consultation') },
      ],
    }] : []),
    {
      title: '关于我们',
      items: [
        { label: '品牌介绍', href: withEnterpriseQuery('/about', enterpriseSlug) },
        { label: '联系我们', href: withEnterpriseQuery('/contact', enterpriseSlug) },
      ],
    },
  ];
  return (
  <footer className="gxa-site-footer" style={{ background: '#0A1E42', color: 'rgba(255,255,255,.7)', padding: '70px 0 30px' }}>
    <div className="gxa-footer-inner" style={{ maxWidth: 1360, margin: '0 auto', padding: '0 40px' }}>
      <div className="gxa-footer-grid" style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 1fr 1fr', gap: 60, paddingBottom: 50, borderBottom: '1px solid rgba(255,255,255,.1)' }}>
        <div className="gxa-footer-brand">
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 20 }}>
            <img src={branding.logoUrl} alt="" style={{ height: 44, width: 44, borderRadius: 4, flexShrink: 0, objectFit: 'cover' }}/>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 18, color: '#fff', fontWeight: 600, fontFamily: '"Noto Serif SC", serif', letterSpacing: 2 }}>{branding.siteName}</div>
              {companyName ? (
                <div style={{ fontSize: 11, opacity: .6, marginTop: 3 }}>{companyName}</div>
              ) : null}
            </div>
          </div>
          <p style={{ fontSize: 13, lineHeight: 2, opacity: .7, margin: 0 }}>
            专业心理测评<br/>
            为每一位员工提供专业、保密的心理支持
          </p>
        </div>
        {columns.map(col => (
          <div key={col.title} className="gxa-footer-col">
            <h4 style={{ color: '#fff', fontSize: 14, margin: '0 0 20px', fontWeight: 600 }}>{col.title}</h4>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {col.items.map(item => (
                <li key={item.label}>
                  <a
                    href={item.href}
                    className="gxa-footer-link"
                    style={{ color: 'rgba(255,255,255,.65)', textDecoration: 'none', fontSize: 13, display: 'inline-block', lineHeight: 1.5 }}
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="gxa-footer-bottom" style={{ paddingTop: 30 }}>
        <div className="gxa-footer-note" style={{ textAlign: 'center', fontSize: 12, opacity: .55, lineHeight: 1.7, marginBottom: 10 }}>
          本平台由专业心理服务机构运营 · 严格遵守心理咨询行业伦理守则
        </div>
        <SiteBeian />
      </div>
    </div>
  </footer>
  );
};

// ==================== 音频播放器组件 ====================
const AudioPlayerList = ({ audios, primary, enterpriseSlug = '' }) => {
  const [currentIdx, setCurrentIdx] = React.useState(-1); // -1 = 无
  const [playing, setPlaying] = React.useState(false);
  const [progress, setProgress] = React.useState(0); // 0-1
  const audioRef = React.useRef(null);
  const seekingRef = React.useRef(false);

  React.useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const track = audios[currentIdx];
    const onTime = () => {
      if (seekingRef.current) return;
      if (el.duration) setProgress(el.currentTime / el.duration);
    };
    // 企业专属首页：播放 / 听完回传到企业定制数据管理（普通首页 enterpriseSlug 为空，不上报）
    const onPlay = () => {
      if (enterpriseSlug && track?.id) {
        trackEnterpriseLearning(enterpriseSlug, { contentType: 'audio', contentId: track.id, contentTitle: track.title, action: 'play' });
      }
    };
    const onEnd = () => {
      setPlaying(false);
      setProgress(0);
      if (enterpriseSlug && track?.id) {
        trackEnterpriseLearning(enterpriseSlug, {
          contentType: 'audio',
          contentId: track.id,
          contentTitle: track.title,
          action: 'complete',
          durationSec: Number.isFinite(el.duration) ? el.duration : undefined,
        });
      }
    };
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('play', onPlay);
    el.addEventListener('ended', onEnd);
    return () => {
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('ended', onEnd);
    };
  }, [audios, currentIdx, enterpriseSlug]);

  const safePlay = (el) => {
    // 包裹一层 catch，避免"play() interrupted by load"污染控制台
    const p = el.play();
    if (p && p.catch) p.catch(() => {});
  };

  const togglePlay = (i) => {
    const el = audioRef.current;
    if (currentIdx === i && el) {
      // 当前项 —— 切换播放/暂停
      if (playing) { el.pause(); setPlaying(false); }
      else { safePlay(el); setPlaying(true); }
    } else {
      // 切换到新项（或首次点击）—— 先暂停当前，切换 currentIdx，等新的 audio 元素挂载后自动播
      if (el) { try { el.pause(); } catch {} }
      setCurrentIdx(i);
      setProgress(0);
      setPlaying(true); // 触发下方 effect 自动播放
    }
  };

  // 当 currentIdx 变化 & audio 元素挂载后，自动播放
  React.useEffect(() => {
    const el = audioRef.current;
    if (!el || currentIdx < 0 || !playing) return;
    // 用 canplay 事件确保音频可播
    if (el.readyState >= 2) {
      safePlay(el);
    } else {
      const onCanPlay = () => { safePlay(el); };
      el.addEventListener('canplay', onCanPlay, { once: true });
      return () => el.removeEventListener('canplay', onCanPlay);
    }
  }, [currentIdx]);

  const seekPercent = `${Math.max(0, Math.min(100, (Number.isFinite(progress) ? progress : 0) * 100))}%`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, position: 'relative' }}>
      <style>{`
        .gxa-home-audio-seek {
          width: 100%;
          height: 14px;
          margin: 0;
          padding: 0;
          cursor: pointer;
          appearance: none;
          -webkit-appearance: none;
          background: transparent;
          accent-color: #fff;
        }
        .gxa-home-audio-seek::-webkit-slider-runnable-track {
          height: 2px;
          border-radius: 1px;
          background: linear-gradient(to right, #fff 0%, #fff var(--seek, 0%), rgba(255,255,255,.15) var(--seek, 0%), rgba(255,255,255,.15) 100%);
        }
        .gxa-home-audio-seek::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 10px;
          height: 10px;
          margin-top: -4px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 0 0 2px rgba(15,46,95,.18);
        }
        .gxa-home-audio-seek::-moz-range-track {
          height: 2px;
          border-radius: 1px;
          background: rgba(255,255,255,.15);
        }
        .gxa-home-audio-seek::-moz-range-progress {
          height: 2px;
          border-radius: 1px;
          background: #fff;
        }
        .gxa-home-audio-seek::-moz-range-thumb {
          width: 10px;
          height: 10px;
          border: none;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 0 0 2px rgba(15,46,95,.18);
        }
      `}</style>
      {/* 只在选中时渲染 audio 元素，避免空 src 触发资源加载错误 */}
      {currentIdx >= 0 && (
        <audio ref={audioRef} src={audios[currentIdx].src} preload="auto"/>
      )}
      {audios.map((a, i) => {
        const active = currentIdx === i;
        const isPlaying = active && playing;
        return (
          <div key={i} onClick={() => togglePlay(i)} style={{
            display: 'flex', alignItems: 'center', gap: 14,
            padding: '14px 12px', margin: '0 -12px',
            borderRadius: active ? 6 : 0,
            background: active ? 'rgba(255,255,255,.08)' : 'transparent',
            borderBottom: !active && i < audios.length - 1 ? '1px solid rgba(255,255,255,.1)' : 'none',
            cursor: 'pointer', transition: 'background .2s',
            position: 'relative',
          }}>
            <button style={{
              width: 40, height: 40, borderRadius: '50%',
              background: isPlaying ? '#fff' : 'rgba(255,255,255,.15)',
              color: isPlaying ? primary : '#fff',
              border: 'none',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexShrink: 0, cursor: 'pointer',
              transition: 'all .2s',
            }}>
              {isPlaying ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill={primary}><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>
              ) : (
                <Icon name="play" size={12} color={isPlaying ? primary : '#fff'}/>
              )}
            </button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 500, fontFamily: '"Noto Serif SC", serif', display: 'flex', alignItems: 'center', gap: 8 }}>
                {a.title}
                {isPlaying && <PlayingBars/>}
              </div>
              <div style={{ fontSize: 11, opacity: .7, marginTop: 3 }}>{a.series} · {a.dur}</div>
            </div>
            {/* 可调节进度条：拖动/点击跳转，不触发整行播放切换 */}
            {active && (
              <div
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                style={{ position: 'absolute', bottom: 0, left: 12, right: 12, height: 14, alignItems: 'end', display: 'grid' }}
              >
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.001}
                  value={Number.isFinite(progress) ? progress : 0}
                  aria-label="调节播放进度"
                  onPointerDown={() => { seekingRef.current = true; }}
                  onPointerUp={() => { seekingRef.current = false; }}
                  onPointerCancel={() => { seekingRef.current = false; }}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setProgress(next);
                    const media = audioRef.current;
                    if (media && Number.isFinite(media.duration) && media.duration > 0) {
                      media.currentTime = next * media.duration;
                    }
                  }}
                  className="gxa-home-audio-seek"
                  style={{ ['--seek']: seekPercent }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

// 播放中的动态音波条
const PlayingBars = () => (
  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 4 }}>
    {[0, 1, 2].map(i => (
      <span key={i} style={{
        display: 'inline-block', width: 2, height: 10, background: '#fff', borderRadius: 1,
        animation: `audiobar 1s ease-in-out ${i * 0.15}s infinite`,
        transformOrigin: 'bottom',
      }}/>
    ))}
    <style>{`@keyframes audiobar { 0%, 100% { transform: scaleY(.4); } 50% { transform: scaleY(1); } }`}</style>
  </div>
);

export default DesignV1;
export { DesignV1, SectionTitle, Footer, AudioPlayerList };
