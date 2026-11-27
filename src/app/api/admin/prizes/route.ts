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
  const total = probabilityTotal(snapshot);
  if (Math.abs(total - 100) > 0.01) {
    return NextResponse.json(
      {
        message: `启用奖品的概率合计为 ${total.toFixed(2)}%，需要等于 100% 后再保存`,
      },
      { status: 400 },
    );
  }

  const stockLocked = activity.runtimeStatus === "RUNNING";

  try {
    const savedId = await prisma.$transaction(async (tx) => {
      const { id, stock, remainStock, ...rest } = prize;
      let prizeId = id;

      if (id) {
        if (stockLocked) {
          const current = await tx.prize.findUnique({
            where: { id },
            select: { stock: true, remainStock: true, activityId: true },
          });
          if (!current || current.activityId !== activity.id) {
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
      for (const peer of snapshot) {
        if (!peer.id || peer.id === prizeId) continue;
        await tx.prize.update({
          where: { id: peer.id },
          data: {
            probability: peer.probability,
            enabled: peer.enabled,
          },
        });
      }

      return prizeId!;
    });

    await writeOperationLog(
      guard.session.sub,
      "prize.save",
      `${prize.name}，概率合计 ${total}%${stockLocked ? "（进行中未改库存）" : ""}`,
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
  if (!id) {
    return NextResponse.json({ message: "缺少奖品 id" }, { status: 400 });
  }

  const activity = await getCurrentActivity();
  if (activity?.runtimeStatus === "RUNNING") {
    return NextResponse.json(
      {
        message:
          "活动进行中不可删除奖品，请先到「活动配置」将状态改为「维护中」后再操作",
      },
      { status: 409 },
    );
  }

  const used = await prisma.drawRecord.count({ where: { prizeId: id } });
  if (used > 0) {
    return NextResponse.json(
      { message: `该奖品已有 ${used} 条中奖记录，不能删除，请改为停用` },
      { status: 409 },
    );
  }

  await prisma.prize.delete({ where: { id } });
  await writeOperationLog(guard.session.sub, "prize.delete", id);
  return NextResponse.json({ ok: true });
}
