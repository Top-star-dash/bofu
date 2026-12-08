export const instant = false;

import Link from "next/link";
import { redirect } from "next/navigation";
import AdminShell, { firstAllowedHref } from "@/components/admin/AdminShell";
import PrizeManager, { type PrizeRow } from "@/components/admin/PrizeManager";
import PrizeHistoryTable, {
  type PrizeHistoryRow,
} from "@/components/admin/PrizeHistoryTable";
import { canUse } from "@/lib/admin-guard";
import { getCurrentActivity } from "@/lib/activity";
import { getAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { normalizeMediaUrl } from "@/lib/urls";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const REDEEM_LABELS: Record<string, string> = {
  PENDING: "待核销",
  REDEEMED: "已核销",
  EXPIRED: "已过期",
};

function maskPhone(phone: string | null | undefined) {
  if (!phone) return "-";
  return phone.replace(/^(\d{3})\d{4}(\d{4})$/, "$1****$2");
}

function formatTime(value: Date) {
  return value.toLocaleString("zh-CN");
}

export default async function AdminPrizesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (!canUse(session, "prizes")) {
    redirect(firstAllowedHref(session) || "/admin/login");
  }

  const params = await searchParams;
  const tab = params.tab === "history" ? "history" : "active";

  const activity = await getCurrentActivity();

  // 在售：全部未删除奖品（含停用，方便后台调整）
  // 历史：软删除的奖品，中奖记录靠 prizeId 关联回溯，删除奖品不会断链
  const [activePrizes, historyPrizes, activeCount, historyCount] = activity
    ? await Promise.all([
        prisma.prize.findMany({
          where: { activityId: activity.id, deletedAt: null },
          orderBy: { sortOrder: "asc" },
        }),
        tab === "history"
          ? prisma.prize.findMany({
              where: { activityId: activity.id, deletedAt: { not: null } },
              orderBy: { deletedAt: "desc" },
              include: {
                drawRecords: {
                  orderBy: { createdAt: "desc" },
                  select: {
                    id: true,
                    isWin: true,
                    redeemStatus: true,
                    redeemCode: true,
                    createdAt: true,
                    customer: {
                      select: {
                        nickname: true,
                        lead: { select: { name: true, phone: true } },
                      },
                    },
                  },
                },
              },
            })
          : Promise.resolve([]),
        prisma.prize.count({
          where: { activityId: activity.id, deletedAt: null },
        }),
        prisma.prize.count({
          where: { activityId: activity.id, deletedAt: { not: null } },
        }),
      ])
    : [[], [], 0, 0];

  const prizes: PrizeRow[] = activePrizes.map((prize) => ({
    key: prize.id,
    id: prize.id,
    level: prize.level,
    name: prize.name,
    imageUrl: normalizeMediaUrl(prize.imageUrl) ?? "",
    stock: prize.stock,
    remainStock: prize.remainStock,
    probability: Number(prize.probability.toString()),
    description: prize.description ?? "",
    sortOrder: prize.sortOrder,
    enabled: prize.enabled,
    isFallback: prize.isFallback,
  }));

  const historyRows: PrizeHistoryRow[] = historyPrizes.map((prize) => {
    const wins = prize.drawRecords.filter((record) => record.isWin);
    return {
      id: prize.id,
      level: prize.level,
      name: prize.name,
      imageUrl: normalizeMediaUrl(prize.imageUrl) ?? "",
      deletedAt: prize.deletedAt ? formatTime(prize.deletedAt) : "-",
      stock: prize.stock,
      total: prize.drawRecords.length,
      wins: wins.length,
      redeemed: wins.filter((record) => record.redeemStatus === "REDEEMED")
        .length,
      pending: wins.filter((record) => record.redeemStatus === "PENDING").length,
      records: prize.drawRecords.map((record) => ({
        id: record.id,
        createdAt: formatTime(record.createdAt),
        isWin: record.isWin,
        redeemLabel:
          REDEEM_LABELS[record.redeemStatus] || String(record.redeemStatus),
        redeemCode: record.redeemCode,
        customer:
          record.customer.lead?.name || record.customer.nickname || "-",
        phone: maskPhone(record.customer.lead?.phone),
      })),
    };
  });

  const historyTotals = historyRows.reduce(
    (sum, row) => ({
      total: sum.total + row.total,
      wins: sum.wins + row.wins,
    }),
    { total: 0, wins: 0 },
  );

  return (
    <AdminShell session={session} current="/admin/prizes">
      <h2 style={{ marginTop: 0, marginBottom: 8 }}>奖品管理</h2>

      <nav className="admin-tabs" aria-label="奖品管理栏目">
        <Link href="/admin/prizes" className={tab === "active" ? "is-active" : ""}>
          当前奖品 <small>{activeCount}</small>
        </Link>
        <Link
          href="/admin/prizes?tab=history"
          className={tab === "history" ? "is-active" : ""}
        >
          历史奖品 <small>{historyCount}</small>
        </Link>
      </nav>

      {tab === "active" ? (
        <PrizeManager
          initial={prizes}
          activityStatus={activity?.runtimeStatus ?? "DRAFT"}
        />
      ) : (
        <>
          <p className="redeem-hint">
            这里存放已删除的奖品。中奖记录与券码不会随奖品删除而消失，客户仍可正常核销；
            奖品本身不再参与抽奖，也不在前台展示。共{" "}
            <strong>{historyRows.length}</strong> 个已删除奖品，涉及{" "}
            <strong>{historyTotals.total}</strong> 条发放记录，其中{" "}
            <strong>{historyTotals.wins}</strong> 条中奖。
          </p>
          <PrizeHistoryTable rows={historyRows} />
        </>
      )}
    </AdminShell>
  );
}
