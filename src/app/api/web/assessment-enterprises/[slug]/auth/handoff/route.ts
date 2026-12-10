import { NextResponse } from "next/server";

import {
  assertEnterpriseBearer,
  issueEnterpriseHandoff,
} from "@/lib/enterprise-handoff-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ slug: string }> };

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

/** 签发一次性跨浏览器交接票据（短 TTL，供「在浏览器打开」携带）。 */
export async function POST(request: Request, context: RouteContext) {
  const { slug: rawSlug } = await context.params;
  const slug = String(rawSlug || "")
    .trim()
    .toLowerCase();
  if (!slug) return json({ msg: "缺少企业标识" }, 400);

  const auth = request.headers.get("authorization") || "";
  const token = auth.toLowerCase().startsWith("bearer ")
    ? auth.slice(7).trim()
    : "";
  if (!token) return json({ msg: "未登录或登录已失效" }, 401);

  try {
    const verified = await assertEnterpriseBearer(slug, token);
    if (!verified.ok) return json({ msg: verified.message }, verified.status);

    const handoff = issueEnterpriseHandoff(slug, token);
    return json({
      data: {
        handoff,
        expiresInSec: 5 * 60,
      },
    });
  } catch {
    return json({ msg: "交接票据签发失败，请稍后重试" }, 502);
  }
}
