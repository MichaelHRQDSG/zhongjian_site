import { NextResponse } from "next/server";

import { redeemEnterpriseHandoff } from "@/lib/enterprise-handoff-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ slug: string }> };

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

/** 兑换一次性交接票据为正式 Bearer，供系统浏览器写入本地登录态。 */
export async function POST(request: Request, context: RouteContext) {
  const { slug: rawSlug } = await context.params;
  const slug = String(rawSlug || "")
    .trim()
    .toLowerCase();
  if (!slug) return json({ msg: "缺少企业标识" }, 400);

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const handoff = String(body.handoff || body.code || "").trim();
  if (!handoff) return json({ msg: "缺少交接票据" }, 400);

  const result = redeemEnterpriseHandoff(slug, handoff);
  if (!result.ok) return json({ msg: result.message }, result.status);

  return json({
    data: {
      token: result.token,
    },
  });
}
