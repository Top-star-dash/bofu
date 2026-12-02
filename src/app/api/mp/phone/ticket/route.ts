import { NextResponse } from "next/server";
import { getCustomerSession } from "@/lib/customer-session";
import { createMpPhoneTicket } from "@/lib/mp-phone";
import { isMpPhoneRequired } from "@/lib/sms";

function resolveApiBase(request: Request) {
  const fromEnv = process.env.PUBLIC_BASE_URL?.trim().replace(/\/$/, "");
  if (fromEnv) return fromEnv;

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim();
  if (!host) return null;

  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (host.includes("localhost") || host.startsWith("127.") || host.startsWith("192.168.")
      ? "http"
      : "https");
  return `${proto}://${host}`.replace(/\/$/, "");
}

export async function POST(request: Request) {
  const session = await getCustomerSession();
  if (!session) {
    return NextResponse.json(
      { message: "请先完成微信授权", code: "NEED_AUTH" },
      { status: 401 },
    );
  }

  if (!isMpPhoneRequired()) {
    return NextResponse.json(
      { message: "未启用小程序手机号授权" },
      { status: 400 },
    );
  }

  try {
    const result = await createMpPhoneTicket(session.customerId, {
      apiBase: resolveApiBase(request),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[mp/phone/ticket]", error);
    return NextResponse.json(
      {
        message:
          error instanceof Error ? error.message : "创建授权凭证失败",
      },
      { status: 500 },
    );
  }
}
