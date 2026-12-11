import { activityStatusMessage } from "@/lib/activity-status";
import { prisma } from "@/lib/db";
import { generateRedeemCode } from "@/lib/redeem-code";

/** 业务拒绝（次数不足、活动未开始等）：可安全回显给用户，HTTP 400 */
export class DrawError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "DrawError";
    this.code = code;
  }
}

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
      throw new DrawError("客户不存在");
    }

    const activity = await tx.activity.findUnique({ where: { id: activityId } });
    if (!activity) throw new DrawError("活动不存在");

    // 活动状态 / 时间窗优先于次数：已结束时不应先报「抽奖次数不足」
    if (
      activity.status === "DRAFT" ||
      activity.status === "MAINTENANCE" ||
      activity.status === "ENDED"
    ) {
      throw new DrawError(activityStatusMessage(activity.status));
    }

    const now = Date.now();
    if (now < activity.startAt.getTime() || now > activity.endAt.getTime()) {
      throw new DrawError("活动未开始或已结束");
    }

    if (customer.drawChance <= 0) {
      throw new DrawError("抽奖次数不足", "NO_CHANCE");
    }

    // C.6.5：每日 / 活动期总次数上限（0 表示不限）
    if (activity.totalDrawLimit > 0) {
      const total = await tx.drawRecord.count({ where: { customerId } });
      if (total >= activity.totalDrawLimit) {
        throw new DrawError(`本次活动最多抽奖 ${activity.totalDrawLimit} 次`);
      }
    }
    if (activity.dailyDrawLimit > 0) {
      const today = await tx.drawRecord.count({
        where: { customerId, createdAt: { gte: shanghaiDayStart(new Date(now)) } },
      });
      if (today >= activity.dailyDrawLimit) {
        throw new DrawError(`今日抽奖次数已用完，明天再来试试`);
      }
    }

    const prizes = await tx.prize.findMany({
      where: { activityId, enabled: true, deletedAt: null },
      orderBy: { sortOrder: "asc" },
    });

    // 兜底奖是「100% 中奖」的机制保障：必须始终存在，且承接抽空奖让出的权重
    const fallback = prizes.find((prize) => prize.isFallback);
    if (!fallback) {
      throw new DrawError(
          "当前暂无奖品，请联系活动举办方"
      );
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

    // 次数扣减带下限：并发双击 / 多标签下不会扣成负数，也不会多出一份奖
    const consumed = await tx.customer.updateMany({
      where: { id: customerId, drawChance: { gt: 0 } },
      data: {
        drawChance: { decrement: 1 },
        lastActiveAt: new Date(),
      },
    });
    if (!consumed.count) {
      throw new DrawError("抽奖次数不足", "NO_CHANCE");
    }

    await tx.activity.update({
      where: { id: activityId },
      data: { participateCount: { increment: 1 } },
    });

    const isWin = !selected.isFallback;

    // 券码：中奖为 6 位纯数字；未中奖加 NW 前缀，后台与现场一眼区分，避免出现「假码」
    // 唯一冲突时换码重试（MySQL 重复键不会中断事务），4 次仍冲突则整单回滚
    type CreatedRecord = Awaited<ReturnType<typeof tx.drawRecord.create>>;
    let record: CreatedRecord | undefined;
    for (let attempt = 0; attempt < 4 && !record; attempt += 1) {
      const redeemCode = isWin
        ? generateRedeemCode()
        : `NW${generateRedeemCode()}`;
      try {
        record = await tx.drawRecord.create({
          data: {
            activityId,
            customerId,
            prizeId: selected.id,
            prizeName: selected.name,
            prizeLevel: selected.level,
            isWin,
            redeemStatus: isWin ? ("PENDING" as const) : ("EXPIRED" as const),
            redeemCode,
          },
        });
      } catch (error) {
        const code =
          error && typeof error === "object" && "code" in error
            ? String((error as { code?: string }).code)
            : "";
        if (code !== "P2002") throw error;
      }
    }
    if (!record) {
      throw new DrawError("券码生成失败，请稍后重试");
    }

    return { record, prize: selected };
  });
}
