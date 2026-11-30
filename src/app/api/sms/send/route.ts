import { NextResponse } from "next/server";
import { z } from "zod";
import { getCustomerSession } from "@/lib/customer-session";
import { hitLimit } from "@/lib/rate-limit";
import {
  getSmsProvider,
  isSmsRequired,
  PHONE_REGEX,
  sendSmsCode,
  SMS_SEND_COOLDOWN_SEC,
} from "@/lib/sms";
import {
  assertSendAllowed,
  generateSmsCode,
  saveSmsCode,
} from "@/lib/sms/store";

const schema = z.object({
  phone: z.string().regex(PHONE_REGEX, "手机号格式不正确"),
});

export async function POST(request: Request) {
  const session = await getCustomerSession();
  if (!session) {
    return NextResponse.json(
      { message: "请先完成微信授权", code: "NEED_AUTH" },
      { status: 401 },
    );
  }

  if (!isSmsRequired()) {
    return NextResponse.json(
      { message: "未启用短信验证" },
      { status: 400 },
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues[0]?.message || "参数不正确" },
      { status: 400 },
    );
  }

  const { phone } = parsed.data;

  const ipLimit = hitLimit(
    `sms:ip:${request.headers.get("x-forwarded-for") || "local"}`,
    20,
    60 * 60 * 1000,
  );
  if (ipLimit.blocked) {
    return NextResponse.json(
      { message: `请求过于频繁，请 ${ipLimit.retryAfterSec} 秒后再试` },
      { status: 429 },
    );
  }

  const userLimit = hitLimit(
    `sms:user:${session.customerId}`,
    10,
    60 * 60 * 1000,
  );
  if (userLimit.blocked) {
    return NextResponse.json(
      { message: `发送次数过多，请 ${userLimit.retryAfterSec} 秒后再试` },
      { status: 429 },
    );
  }

  try {
    await assertSendAllowed(phone);
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "发送过于频繁" },
      { status: 429 },
    );
  }

  const code = generateSmsCode();
  try {
    const provider = await sendSmsCode(phone, code);
    await saveSmsCode(phone, code, provider);
  } catch (error) {
    console.error("[sms/send]", getSmsProvider(), error);
    return NextResponse.json(
      {
        message:
          error instanceof Error ? error.message : "短信发送失败，请稍后重试",
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    ok: true,
    cooldownSec: SMS_SEND_COOLDOWN_SEC,
  });
}
