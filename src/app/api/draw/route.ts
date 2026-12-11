import { NextResponse } from "next/server";
import { z } from "zod";
import {
  findConsultantByShareCodeAny,
  getCurrentActivity,
} from "@/lib/activity";
import { activityStatusMessage } from "@/lib/activity-status";
import { getCustomerSession } from "@/lib/customer-session";
import { DrawError, drawPrize } from "@/lib/draw";
import { prisma } from "@/lib/db";
import { normalizeMediaUrl } from "@/lib/urls";

const bodySchema = z.object({
  shareCode: z.string().trim().max(64).optional(),
});

export async function POST(request: Request) {
  const session = await getCustomerSession();
  if (!session) {
    return NextResponse.json(
      { message: "请先完成微信授权", code: "NEED_AUTH" },
      { status: 401 },
    );
  }

  const activity = await getCurrentActivity();
  if (!activity || activity.id !== session.activityId) {
    return NextResponse.json({ message: "活动不存在" }, { status: 404 });
  }

  if (activity.runtimeStatus !== "RUNNING") {
    return NextResponse.json(
      { message: activityStatusMessage(activity.runtimeStatus) },
      { status: 400 },
    );
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  const shareCode = parsed.success ? parsed.data.shareCode : undefined;
  if (shareCode) {
    const linked = await findConsultantByShareCodeAny(activity.id, shareCode);
    if (linked && !linked.enabled) {
      return NextResponse.json(
        {
          message: "当前销售链接已停用，请访问新销售抽奖活动",
          code: "SHARE_LINK_DISABLED",
        },
        { status: 403 },
      );
    }
  }

  const customer = await prisma.customer.findUnique({
    where: { id: session.customerId },
    include: { lead: true },
  });

  if (!customer?.lead) {
    return NextResponse.json(
      { message: "请先完成留资", code: "NEED_LEAD" },
      { status: 400 },
    );
  }

  if (customer.drawChance <= 0) {
    return NextResponse.json(
      { message: "抽奖次数不足", code: "NO_CHANCE" },
      { status: 400 },
    );
  }

  try {
    const { record, prize } = await drawPrize(activity.id, customer.id);
    const updated = await prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
    });

    return NextResponse.json({
      ok: true,
      drawChance: updated.drawChance,
      result: {
        id: record.id,
        prizeName: record.prizeName,
        prizeLevel: record.prizeLevel,
        isWin: record.isWin,
        imageUrl: normalizeMediaUrl(prize.imageUrl) ?? prize.imageUrl,
        description: prize.description ?? null,
        redeemCode: record.redeemCode,
        redeemStatus: record.redeemStatus,
      },
    });
  } catch (error) {
    // 业务拒绝：可回显给用户，HTTP 400（name 兜底防多 bundle instanceof 失效）
    if (
      error instanceof DrawError ||
      (error instanceof Error && error.name === "DrawError")
    ) {
      const code = "code" in error ? (error as DrawError).code : undefined;
      console.warn(
        `[draw] reject | customerId=${customer.id} | activityId=${activity.id} | msg=${error.message}`,
      );
      return NextResponse.json(
        code ? { message: error.message, code } : { message: error.message },
        { status: 400 },
      );
    }

    // 未知异常（死锁 P2034、唯一冲突、连接失败等）：只给通用文案，细节进日志
    const detail =
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error);
    console.error(
      `[draw] fail | customerId=${customer.id} | activityId=${activity.id} | ${detail}`,
    );
    return NextResponse.json(
      { message: "抽奖繁忙，请稍后重试", code: "DRAW_FAILED" },
      { status: 500 },
    );
  }
}
