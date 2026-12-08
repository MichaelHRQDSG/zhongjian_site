import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import CorpAdminApp from '@/components/corp-admin/AdminApp';
import {
  fetchEnterpriseAssessments,
  getBrowserAssessmentApiBaseUrl,
} from '@/lib/enterprise-assessments';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const payload = await fetchEnterpriseAssessments(slug);
  return payload
    ? {
        title: `企业管理后台 · ${payload.siteName}`,
        description: `${payload.companyName || payload.siteName} 员工心理档案建设企业管理后台`,
      }
    : { title: '企业管理后台' };
}

export default async function EnterpriseAdminPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const payload = await fetchEnterpriseAssessments(slug);
  if (!payload) notFound();
  if (!payload.loginRequired) {
    return null;
  }

  const canonicalSlug = payload.slug || slug.toLowerCase();

  return (
    <CorpAdminApp
      slug={canonicalSlug}
      apiBaseUrl={getBrowserAssessmentApiBaseUrl()}
      homeHref={`/${canonicalSlug}`}
      branding={{
        companyName: payload.companyName,
        siteName: payload.siteName,
        logoUrl: payload.logoUrl,
      }}
      sessionUser={payload.sessionUser?.role === 'admin' ? payload.sessionUser : null}
    />
  );
}
