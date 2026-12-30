import { notFound } from "next/navigation";

import OnboardingAssessment from "@/components/onboarding/OnboardingAssessment";
import {
  fetchEnterpriseAssessments,
  getBrowserAssessmentApiBaseUrl,
  toOnboardingScales,
} from "@/lib/enterprise-assessments";

export const dynamic = "force-dynamic";

export default async function EnterpriseOnboardingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const payload = await fetchEnterpriseAssessments(slug);
  if (!payload) notFound();
  if (payload.loginRequired && !payload.authenticated) {
    return null;
  }
  if (payload.assessments.length === 0) notFound();

  const accountId =
    payload.sessionUser && typeof payload.sessionUser.id === "number"
      ? payload.sessionUser.id
      : null;
  const sessionPrefill =
    payload.sessionUser && (payload.sessionUser.realName || payload.sessionUser.empNo)
      ? {
          name: String(payload.sessionUser.realName || "").trim(),
          empNo: String(payload.sessionUser.empNo || "").trim(),
        }
      : undefined;

  const canonicalSlug = payload.slug || slug.toLowerCase();

  return (
    <OnboardingAssessment
      companyName={payload.companyName}
      siteName={payload.siteName}
      logoUrl={payload.logoUrl}
      slogan={payload.slogan}
      homeHref={`/${canonicalSlug}`}
      slug={canonicalSlug}
      accountId={accountId}
      // 同源空串 → 浏览器打 /api/...，由 Next rewrite 到本机 backend（勿注 127.0.0.1）
      apiBaseUrl={getBrowserAssessmentApiBaseUrl()}
      scales={toOnboardingScales(payload)}
      employeeInfoFields={payload.employeeInfoFields}
      customEmployeeInfoFields={payload.customEmployeeInfoFields}
      employeeInfoFieldConfigs={payload.employeeInfoFieldConfigs}
      hideConsultation={Boolean(payload.hideConsultation)}
      hideLibrary={Boolean(payload.hideLibrary)}
      initialEmployeeInfo={sessionPrefill}
    />
  );
}
