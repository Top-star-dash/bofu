import { NextResponse } from "next/server";
import { z } from "zod";
import { bindMpPhoneTicket } from "@/lib/mp-phone";
import { isMpPhoneRequired } from "@/lib/sms";

const schema = z.object({
  ticket: z.string().trim().min(16).max(128),
  code: z.string().trim().min(1).max(256),
});

function withCors(response: NextResponse) {
  response.headers.set("Access-Control-Allow-Origin", "*");
  response.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type");
  return response;
}

/** 小程序预检 */
export async function OPTIONS() {
  return withCors(new NextResponse(null, { status: 204 }));
}

/** 小程序调用：不依赖 H5 cookie */
export async function POST(request: Request) {
  if (!isMpPhoneRequired()) {
    return withCors(
      NextResponse.json(
        { message: "未启用小程序手机号授权" },
        { status: 400 },
      ),
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return withCors(
      NextResponse.json(
        { message: parsed.error.issues[0]?.message || "参数不正确" },
        { status: 400 },
      ),
    );
  }

  try {
    const result = await bindMpPhoneTicket(
      parsed.data.ticket,
      parsed.data.code,
    );
    return withCors(
      NextResponse.json({
        ok: true,
        phone: result.phone.replace(/^(\d{3})\d{4}(\d{4})$/, "$1****$2"),
      }),
    );
  } catch (error) {
    console.error("[mp/phone/bind]", error);
    return withCors(
      NextResponse.json(
        {
          message:
            error instanceof Error ? error.message : "绑定手机号失败",
        },
        { status: 400 },
      ),
    );
  }
}
