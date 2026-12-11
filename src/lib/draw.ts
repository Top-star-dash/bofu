import { activityStatusMessage } from "@/lib/activity-status";
import { prisma } from "@/lib/db";
import { generateRedeemCode } from "@/lib/redeem-code";

function toNumber(value: { toString(): string } | number) {
  return typeof value === "number" ? value : Number(value.toString());
}

/** 以北京时间零点为界计算当日起点 */
function shanghaiDayStart(now: Date) {
  const offsetMs = 8 * 60 * 60 * 1000;
  const local = now.getTime() + offsetMs;
  const dayStartLocal = Math.floor(local / 86_400_000) * 86_400_000;
  return new Date(dayStartLocal - offsetMs);
}

export async function drawPrize(activityId: string, customerId: string) {
  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findUnique({ where: { id: customerId } });
    if (!customer || customer.activityId !== activityId) {
      throw new Error("客户不存在");
    }
    if (customer.drawChance <= 0) {
      throw new Error("抽奖次数不足");
    }

    const activity = await tx.activity.findUnique({ where: { id: activityId } });
    if (!activity) throw new Error("活动不存在");

    if (
      activity.status === "DRAFT" ||
      activity.status === "MAINTENANCE" ||
      activity.status === "ENDED"
    ) {
      throw new Error(activityStatusMessage(activity.status));
    }

    const now = Date.now();
    if (now < activity.startAt.getTime() || now > activity.endAt.getTime()) {
      throw new Error("活动未开始或已结束");
    }

    // C.6.5：每日 / 活动期总次数上限（0 表示不限）
    if (activity.totalDrawLimit > 0) {
      const total = await tx.drawRecord.count({ where: { customerId } });
      if (total >= activity.totalDrawLimit) {
        throw new Error(`本次活动最多抽奖 ${activity.totalDrawLimit} 次`);
      }
    }
    if (activity.dailyDrawLimit > 0) {
      const today = await tx.drawRecord.count({
        where: { customerId, createdAt: { gte: shanghaiDayStart(new Date(now)) } },
      });
      if (today >= activity.dailyDrawLimit) {
        throw new Error(`今日抽奖次数已用完，明天再来试试`);
      }
    }

    const prizes = await tx.prize.findMany({
      where: { activityId, enabled: true, deletedAt: null },
      orderBy: { sortOrder: "asc" },
    });

    // 兜底奖是「100% 中奖」的机制保障：必须始终存在，且承接抽空奖让出的权重
    const fallback = prizes.find((prize) => prize.isFallback);
    if (!fallback) {
      throw new Error("当前暂无奖品，请联系活动举办方");
    }

    // 概率为 0 的实物奖不进池（否则 random===0 时 <=cursor 会误中）
    const stocked = prizes.filter(
      (prize) =>
        !prize.isFallback &&
        prize.remainStock > 0 &&
        toNumber(prize.probability) > 0,
    );
    // 抽空即剔除会让权重蒸发；改为并入兜底，任意库存状态下总权重守恒
    const recirculated = prizes
      .filter((prize) => !prize.isFallback && prize.remainStock <= 0)
      .reduce((sum, prize) => sum + toNumber(prize.probability), 0);

    const pool = [
      ...stocked.map((prize) => ({
        prize,
        weight: toNumber(prize.probability),
      })),
      {
        prize: fallback,
        weight: toNumber(fallback.probability) + recirculated,
      },
    ];

    const total = pool.reduce((sum, item) => sum + item.weight, 0);
    let selected = fallback;
    if (total > 0) {
      const random = Math.random() * total;
      let cursor = 0;
      for (const item of pool) {
        cursor += item.weight;
        if (random <= cursor) {
          selected = item.prize;
          break;
        }
      }
    }

    if (!selected.isFallback) {
      const updated = await tx.prize.updateMany({
        where: { id: selected.id, remainStock: { gt: 0 } },
        data: { remainStock: { decrement: 1 } },
      });
      // 并发抢最后一件：只回落到兜底，禁止退回其它实物奖（会超发）
      if (!updated.count) {
        selected = fallback;
      }
    }

    await tx.customer.update({
      where: { id: customerId },
      data: {
        drawChance: { decrement: 1 },
        lastActiveAt: new Date(),
      },
    });

    await tx.activity.update({
      where: { id: activityId },
      data: { participateCount: { increment: 1 } },
    });

    const isWin = !selected.isFallback;

    // 核销码改为 4~8 位数字（这里生成 6 位），冲突时重试
    let redeemCode = generateRedeemCode();
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const exists = await tx.drawRecord.findUnique({
        where: { redeemCode },
        select: { id: true },
      });
      if (!exists) break;
      redeemCode = generateRedeemCode();
    }

    const record = await tx.drawRecord.create({
      data: {
        activityId,
        customerId,
        prizeId: selected.id,
        prizeName: selected.name,
        prizeLevel: selected.level,
        isWin,
        redeemStatus: isWin ? "PENDING" : "EXPIRED",
        redeemCode,
      },
    });

    return { record, prize: selected };
  });
}
