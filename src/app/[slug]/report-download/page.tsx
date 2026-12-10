import type { Metadata } from "next";
import { notFound } from "next/navigation";

import ReportDownload from "@/components/onboarding/ReportDownload";
import { getBrowserAssessmentApiBaseUrl } from "@/lib/enterprise-assessments";
import { normalizeEnterpriseSlug } from "@/lib/enterprise-context";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "下载测评报告",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default async function EnterpriseReportDownloadPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const normalized = normalizeEnterpriseSlug(slug);
  if (!normalized) notFound();
  return <ReportDownload slug={normalized} apiBaseUrl={getBrowserAssessmentApiBaseUrl()} />;
}
