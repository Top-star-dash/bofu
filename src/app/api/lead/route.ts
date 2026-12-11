import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentActivity } from "@/lib/activity";
import { getCustomerSession } from "@/lib/customer-session";
import { prisma } from "@/lib/db";
import { computeLeadTier } from "@/lib/lead-tier";
import { assertMpPhoneVerified } from "@/lib/mp-phone";
import { getPhoneVerifyMode, isSmsRequired } from "@/lib/sms";
import { verifySmsCode } from "@/lib/sms/store";

const schema = z.object({
  name: z.string().min(1).max(32),
  phone: z.string().regex(/^1\d{10}$/, "手机号格式不正确"),
  smsCode: z.string().trim().max(8).optional(),
  intentLayout: z.enum(["是", "否"], {
    message: "请选择是否有购房需求",
  }),
  intentArea: z.string().optional(),
  focusFactors: z.string().optional(),
  visitDate: z
    .string()
    .trim()
    .min(1, "请选择预计到访看房日期")
    .regex(/^\d{4}-\d{2}-\d{2}$/, "到访日期格式不正确"),
});

export async function POST(request: Request) {
  const session = await getCustomerSession();
  if (!session) {
    return NextResponse.json(
      { message: "请先完成微信授权", code: "NEED_AUTH" },
      { status: 401 },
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

  const phoneVerifyMode = getPhoneVerifyMode();
  if (isSmsRequired()) {
    if (!parsed.data.smsCode) {
      return NextResponse.json(
        { message: "请输入短信验证码" },
        { status: 400 },
      );
    }
    try {
      await verifySmsCode(parsed.data.phone, parsed.data.smsCode);
    } catch (error) {
      return NextResponse.json(
        {
          message:
            error instanceof Error ? error.message : "短信验证码校验失败",
        },
        { status: 400 },
      );
    }
  }

  const activity = await getCurrentActivity();
  if (!activity || activity.id !== session.activityId) {
    return NextResponse.json({ message: "活动不存在" }, { status: 404 });
  }

  const customer = await prisma.customer.findUnique({
    where: { id: session.customerId },
    include: { lead: true },
  });
  if (!customer) {
    return NextResponse.json({ message: "客户不存在" }, { status: 404 });
  }

  if (phoneVerifyMode === "miniprogram") {
    try {
      await assertMpPhoneVerified(customer.id, parsed.data.phone);
    } catch (error) {
      return NextResponse.json(
        {
          message:
            error instanceof Error ? error.message : "微信手机号校验失败",
        },
        { status: 400 },
      );
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    let lead = customer.lead;
    if (!lead) {
      lead = await tx.lead.create({
        data: {
          activityId: activity.id,
          customerId: customer.id,
          consultantId: customer.consultantId,
          name: parsed.data.name,
          phone: parsed.data.phone,
          intentLayout: parsed.data.intentLayout,
          intentArea: parsed.data.intentArea,
          focusFactors: parsed.data.focusFactors,
          visitDate: parsed.data.visitDate
            ? new Date(parsed.data.visitDate)
            : null,
          tier: computeLeadTier(customer.propertyStaySec, activity),
        },
      });

      await tx.customer.update({
        where: { id: customer.id },
        data: {
          drawChance: { increment: activity.firstDrawChance },
          lastActiveAt: new Date(),
        },
      });

      if (customer.inviterId) {
        const inviter = await tx.customer.findUnique({
          where: { id: customer.inviterId },
        });
        if (inviter && inviter.id !== customer.id) {
          const existingAssist = await tx.assistRecord.findUnique({
            where: {
              inviterId_inviteeId: {
                inviterId: inviter.id,
                inviteeId: customer.id,
              },
            },
          });

          if (!existingAssist) {
            // 条件自增：并发留资下也不会突破 assistMaxExtra（先扣额度，成功才记助力）
            const granted = await tx.customer.updateMany({
              where: {
                id: inviter.id,
                assistGained: { lt: activity.assistMaxExtra },
              },
              data: {
                assistGained: { increment: 1 },
                drawChance: { increment: activity.assistChance },
              },
            });
            if (granted.count) {
              await tx.assistRecord.create({
                data: {
                  inviterId: inviter.id,
                  inviteeId: customer.id,
                  valid: true,
                },
              });
            }
          }
        }
      }
    } else {
      lead = await tx.lead.update({
        where: { id: lead.id },
        data: {
          name: parsed.data.name,
          phone: parsed.data.phone,
          intentLayout: parsed.data.intentLayout,
          intentArea: parsed.data.intentArea,
          focusFactors: parsed.data.focusFactors,
          visitDate: parsed.data.visitDate
            ? new Date(parsed.data.visitDate)
            : null,
        },
      });
    }

    const updatedCustomer = await tx.customer.findUniqueOrThrow({
      where: { id: customer.id },
    });

    return { lead, customer: updatedCustomer };
  });

  return NextResponse.json({
    ok: true,
    drawChance: result.customer.drawChance,
    hasLead: true,
  });
}
