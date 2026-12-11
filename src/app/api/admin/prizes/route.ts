import { NextResponse } from "next/server";
import { z } from "zod";
import { guardApi } from "@/lib/admin-guard";
import { getCurrentActivity } from "@/lib/activity";
import { writeOperationLog } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { safeMediaUrl } from "@/lib/urls";

const prizeInput = z.object({
  id: z.string().optional(),
  level: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(64),
  imageUrl: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .transform((value) => (value ? safeMediaUrl(value) : null)),
  stock: z.number().int().min(0).max(1_000_000),
  remainStock: z.number().int().min(0).max(1_000_000),
  probability: z.number().min(0).max(100),
  description: z.string().trim().max(300).optional().nullable(),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  enabled: z.boolean().default(true),
  isFallback: z.boolean().default(false),
});

/** 表格当前概率快照：单条保存时用来校验合计，并同步其它行的概率/启用 */
const snapshotItem = z.object({
  id: z.string().optional(),
  probability: z.number().min(0).max(100),
  enabled: z.boolean(),
});

const saveSchema = z.object({
  prize: prizeInput,
  snapshot: z.array(snapshotItem).min(1).max(50),
});

function probabilityTotal(
  prizes: Array<{ probability: number; enabled: boolean }>,
) {
  return prizes
    .filter((prize) => prize.enabled)
    .reduce((sum, prize) => sum + Number(prize.probability), 0);
}

const STOCK_LOCKED_MESSAGE =
  "活动进行中不可修改库存/剩余库存，请先到「活动配置」将状态改为「维护中」后再改";

export async function PATCH(request: Request) {
  const guard = await guardApi("prizes");
  if (guard.error) return guard.error;

  const parsed = saveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues[0]?.message || "奖品参数不正确" },
      { status: 400 },
    );
  }

  const activity = await getCurrentActivity();
  if (!activity) {
    return NextResponse.json({ message: "活动未配置" }, { status: 404 });
  }

  const { prize, snapshot } = parsed.data;
  // 概率合计只记录、不拦截：抽奖按相对权重分配（概率 ÷ 启用奖品合计）
  const total = probabilityTotal(snapshot);

  const stockLocked = activity.runtimeStatus === "RUNNING";

  try {
    const savedId = await prisma.$transaction(async (tx) => {
      const { id, stock, remainStock, ...rest } = prize;
      let prizeId = id;

      // 保存前的「启用兜底」数量：用于判断本次操作是否新增了第二条
      const fallbackBefore = await tx.prize.count({
        where: {
          activityId: activity.id,
          enabled: true,
          isFallback: true,
          deletedAt: null,
        },
      });

      if (id) {
        if (stockLocked) {
          const current = await tx.prize.findUnique({
            where: { id },
            select: {
              stock: true,
              remainStock: true,
              activityId: true,
              deletedAt: true,
            },
          });
          if (
            !current ||
            current.activityId !== activity.id ||
            current.deletedAt
          ) {
            throw new Error("奖品不存在或不属于当前活动");
          }
          if (current.stock !== stock || current.remainStock !== remainStock) {
            throw new Error(STOCK_LOCKED_MESSAGE);
          }
          await tx.prize.update({ where: { id }, data: rest });
        } else {
          await tx.prize.update({
            where: { id },
            data: { ...rest, stock, remainStock },
          });
        }
      } else if (stockLocked) {
        throw new Error(
          "活动进行中不可新增奖品（含库存），请先到「活动配置」将状态改为「维护中」后再操作",
        );
      } else {
        const created = await tx.prize.create({
          data: { ...rest, stock, remainStock, activityId: activity.id },
        });
        prizeId = created.id;
      }

      // 同步其它已存在行的概率/启用，保证单条保存后合计仍与表格一致
      // 已软删除（历史）奖品不参与同步
      for (const peer of snapshot) {
        if (!peer.id || peer.id === prizeId) continue;
        await tx.prize.updateMany({
          where: { id: peer.id, deletedAt: null },
          data: {
            probability: peer.probability,
            enabled: peer.enabled,
          },
        });
      }

      // 至少保留一条启用兜底奖，否则抽奖无法保证 100% 中奖（权重无处回流）
      const fallbackAfter = await tx.prize.count({
        where: {
          activityId: activity.id,
          enabled: true,
          isFallback: true,
          deletedAt: null,
        },
      });
      if (fallbackAfter < 1) {
        throw new Error(
          "至少需要保留一条启用的兜底奖（如「感谢参与」），不可全部删除或停用",
        );
      }
      // 兜底奖唯一：多条启用时只有 sortOrder 最小的一条参与抽奖，其余权重会被丢弃。
      // 只拦「本次操作新增了第二条」，已有的历史脏数据仍可逐条修正
      if (fallbackAfter > 1 && fallbackAfter > fallbackBefore) {
        throw new Error("只能启用一条兜底奖，请先停用多余的兜底奖后再保存");
      }

      return prizeId!;
    });

    await writeOperationLog(
      guard.session.sub,
      "prize.save",
      `${prize.name}，概率合计 ${total.toFixed(2)}%${
        Math.abs(total - 100) > 0.01 ? "（非 100%，按相对权重抽奖）" : ""
      }${stockLocked ? "（进行中未改库存）" : ""}`,
    );

    return NextResponse.json({ ok: true, id: savedId, stockLocked });
  } catch (error) {
    const raw = error instanceof Error ? error.message : "保存失败";
    const locked = raw.includes("活动进行中");
    return NextResponse.json(
      { message: locked ? raw : `保存失败：${raw}` },
      { status: locked ? 409 : 400 },
    );
  }
}

export async function DELETE(request: Request) {
  const guard = await guardApi("prizes");
  if (guard.error) return guard.error;

  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  // 前端二次确认后带 confirm=true 重发，才允许在有中奖记录时删除
  const confirm = body?.confirm === true;
  if (!id) {
    return NextResponse.json({ message: "缺少奖品 id" }, { status: 400 });
  }

  const activity = await getCurrentActivity();
  if (!activity) {
    return NextResponse.json({ message: "活动未配置" }, { status: 404 });
  }
  if (activity.runtimeStatus === "RUNNING") {
    return NextResponse.json(
      {
        message:
          "活动进行中不可删除奖品，请先到「活动配置」将状态改为「维护中」后再操作",
      },
      { status: 409 },
    );
  }

  const prize = await prisma.prize.findFirst({
    where: { id, activityId: activity.id, deletedAt: null },
    select: { id: true, name: true, level: true, isFallback: true, enabled: true },
  });
  if (!prize) {
    return NextResponse.json({ message: "奖品不存在或已删除" }, { status: 404 });
  }

  if (prize.isFallback && prize.enabled) {
    const otherFallback = await prisma.prize.count({
      where: {
        activityId: activity.id,
        enabled: true,
        isFallback: true,
        deletedAt: null,
        id: { not: id },
      },
    });
    if (otherFallback < 1) {
      return NextResponse.json(
        {
          message:
            "至少需要保留一条启用的兜底奖（如「感谢参与」），不可删除最后一条",
        },
        { status: 400 },
      );
    }
  }

  // 中奖记录作为历史保留（prizeId 仍指向本行），所以删除只是软删除
  const used = await prisma.drawRecord.count({ where: { prizeId: id } });
  if (used > 0 && !confirm) {
    return NextResponse.json(
      {
        code: "PRIZE_HAS_RECORDS",
        used,
        message: `该奖品已有 ${used} 条中奖记录`,
      },
      { status: 409 },
    );
  }

  await prisma.prize.update({
    where: { id },
    data: { deletedAt: new Date(), enabled: false },
  });
  await writeOperationLog(
    guard.session.sub,
    "prize.delete",
    `${prize.level} · ${prize.name}（软删除，保留 ${used} 条中奖记录）`,
  );
  return NextResponse.json({ ok: true, used });
}
