import { NextResponse } from "next/server";
import { getCustomerSession } from "@/lib/customer-session";
import { createMpPhoneTicket } from "@/lib/mp-phone";
import { isMpPhoneRequired } from "@/lib/sms";

export async function POST() {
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
    const result = await createMpPhoneTicket(session.customerId);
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
