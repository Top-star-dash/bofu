import { NextResponse } from "next/server";
import { getCustomerSession } from "@/lib/customer-session";
import { getBoundMpPhone } from "@/lib/mp-phone";
import { isMpPhoneRequired } from "@/lib/sms";

export async function GET() {
  const session = await getCustomerSession();
  if (!session) {
    return NextResponse.json(
      { message: "请先完成微信授权", code: "NEED_AUTH" },
      { status: 401 },
    );
  }

  if (!isMpPhoneRequired()) {
    return NextResponse.json({ verified: false, phone: null });
  }

  const bound = await getBoundMpPhone(session.customerId);
  return NextResponse.json({
    verified: Boolean(bound?.phone),
    phone: bound?.phone ?? null,
  });
}
