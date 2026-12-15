'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Icon, NAV_ITEMS } from '@/components/shared/data';
import { tokens } from '@/lib/tokens';
import {
  enterpriseSlugFromHomeHref,
  withEnterpriseQuery,
} from '@/lib/enterprise-context';

export default function MobileNav({
  siteName = '心安 EAP',
  homeHref = '/',
  onboardingHref = '/onboarding',
  onboardingEntryLabel = '员工心理测评',
  hideConsultation = false,
  hideLibrary = false,
}: {
  siteName?: string;
  homeHref?: string;
  onboardingHref?: string;
  onboardingEntryLabel?: string;
  hideConsultation?: boolean;
  hideLibrary?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const primary = tokens.primary;
  const accent = tokens.accent;
  const entryLabel = (onboardingEntryLabel || '').trim() || '员工心理测评';
  const enterpriseSlug = enterpriseSlugFromHomeHref(homeHref);
  const navItems = NAV_ITEMS
    .filter((item) => !(hideConsultation && item.href === '#consultation'))
    .filter((item) => !(hideLibrary && item.href === '#library'))
    .map((item) => (
      item.href === '/onboarding' ? { ...item, label: entryLabel } : item
    ));
  const resolveHref = (href: string) => {
    if (href === '/onboarding') return onboardingHref;
    return withEnterpriseQuery(href, enterpriseSlug);
  };

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const root = document.documentElement;
    const previousRootOverflow = root.style.overflow;
    const previousOverflow = document.body.style.overflow;
    const previousPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - root.clientWidth;
    root.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      root.style.overflow = previousRootOverflow;
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPaddingRight;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const drawer = open ? (
    <div
      className="gxa-mobile-drawer"
      style={{
        position: 'fixed',
        inset: 0,
        top: 0,
        zIndex: 90,
        background: 'rgba(10,30,66,.45)',
      }}
      onClick={() => setOpen(false)}
    >
      <div
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          width: 'min(320px, 88vw)',
          height: '100%',
          overflowY: 'auto',
          background: '#fff',
          padding: 'calc(28px + env(safe-area-inset-top)) 24px calc(28px + env(safe-area-inset-bottom))',
          boxShadow: '-12px 0 40px rgba(15,46,95,.18)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 12 }}>
          <div style={{ fontFamily: '"Noto Serif SC", serif', fontSize: 18, fontWeight: 700, color: primary, letterSpacing: 2, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {siteName}
          </div>
          <button
            type="button"
            aria-label="关闭菜单"
            onClick={() => setOpen(false)}
            style={{ border: 'none', background: '#F0F2F6', width: 36, height: 36, borderRadius: 4, cursor: 'pointer', flexShrink: 0 }}
          >
            ✕
          </button>
        </div>

        {navItems.map((item) => (
          <Link
            key={item.label}
            href={resolveHref(item.href)}
            onClick={() => setOpen(false)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '14px 12px',
              textDecoration: 'none',
              color: '#1A2846',
              fontSize: 16,
              fontWeight: 500,
              borderRadius: 6,
              background: '#FBFAF7',
            }}
          >
            {item.label}
            {item.badge && (
              <span
                style={{
                  fontSize: 9,
                  fontWeight: 700,
                  letterSpacing: 1,
                  background: accent,
                  color: '#fff',
                  padding: '2px 6px',
                  borderRadius: 2,
                }}
              >
                {item.badge}
              </span>
            )}
          </Link>
        ))}

      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        type="button"
        aria-label={open ? '关闭菜单' : '打开菜单'}
        className="gxa-mobile-menu-btn"
        onClick={() => setOpen((v) => !v)}
        style={{
          display: 'none',
          background: 'transparent',
          border: '1px solid #D0D6E0',
          borderRadius: 4,
          width: 42,
          height: 42,
          alignItems: 'center',
          justifyContent: 'center',
          color: '#0F2E5F',
          cursor: 'pointer',
          flexShrink: 0,
        }}
      >
        <Icon name={open ? 'check' : 'menu'} size={18} />
      </button>

      {drawer && typeof document !== 'undefined' ? createPortal(drawer, document.body) : drawer}
    </>
  );
}
