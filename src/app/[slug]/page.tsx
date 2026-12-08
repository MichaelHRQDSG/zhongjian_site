import { notFound } from "next/navigation";
import type { Metadata } from "next";

import DesignV1 from "@/components/home/DesignV1";
import { fetchEnterpriseAssessments } from "@/lib/enterprise-assessments";
import { articlesFromApi, ARTICLES } from "@/lib/articles";
import { getCounselorsForEnterpriseHome } from "@/lib/counselors";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const branding = await fetchEnterpriseAssessments(slug);
  return branding
    ? { title: `${branding.siteName} · ${branding.companyName}`, description: branding.slogan }
    : {};
}

export default async function EnterpriseHomePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [branding, counselors] = await Promise.all([
    fetchEnterpriseAssessments(slug),
    getCounselorsForEnterpriseHome(slug),
  ]);
  if (!branding) notFound();

  const canonicalSlug = branding.slug || slug.toLowerCase();

  return (
    <DesignV1
      branding={branding}
      articles={articlesFromApi(branding.articles) ?? ARTICLES}
      counselors={counselors.items}
      homeHref={`/${canonicalSlug}`}
      onboardingHref={`/${canonicalSlug}/onboarding`}
      // 首页对未登录访客开放，但企业专属图文要登录后才下发，这里显示“登录后查看”
      contentLocked={Boolean(branding.loginRequired && !branding.authenticated)}
    />
  );
}
