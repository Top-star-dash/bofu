import { prisma } from "@/lib/db";
import type { ActivityStatus } from "@/generated/prisma/enums";
import { clampPosterSeconds, normalizePosterFrequency } from "@/lib/poster";
import { normalizeMediaUrl, resolveMapLinks } from "@/lib/urls";

export function resolveActivityStatus(
  startAt: Date,
  endAt: Date,
  stored: ActivityStatus,
): ActivityStatus {
  // 草稿 / 维护中 / 已结束：强制按库内状态，不按时间自动切回进行中
  if (stored === "DRAFT" || stored === "MAINTENANCE" || stored === "ENDED") {
    return stored;
  }
  const now = Date.now();
  if (now < startAt.getTime()) return "NOT_STARTED";
  if (now > endAt.getTime()) return "ENDED";
  return "RUNNING";
}

export { activityStatusLabel, activityStatusMessage } from "@/lib/activity-status";

export async function getCurrentActivity() {
  const activity = await prisma.activity.findFirst({
    orderBy: { createdAt: "asc" },
    include: {
      notices: {
        where: { enabled: true },
        orderBy: { sortOrder: "asc" },
      },
      prizes: {
        where: { enabled: true, deletedAt: null },
        orderBy: { sortOrder: "asc" },
      },
      assets: {
        where: { enabled: true },
        orderBy: { sortOrder: "asc" },
      },
      consultants: {
        where: { enabled: true },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      },
    },
  });

  if (!activity) return null;

  return {
    ...activity,
    runtimeStatus: resolveActivityStatus(
      activity.startAt,
      activity.endAt,
      activity.status,
    ),
  };
}

export async function findConsultantByCode(activityId: string, code?: string | null) {
  if (code) {
    const matched = await prisma.consultant.findFirst({
      where: { activityId, shareCode: code, enabled: true },
    });
    if (matched) return matched;
  }

  return prisma.consultant.findFirst({
    where: { activityId, isDefault: true, enabled: true },
  });
}

/** 只按分享码精确匹配，不回落默认顾问：用于区分「销售链接」与「自然访问」 */
export async function findConsultantByShareCode(
  activityId: string,
  code?: string | null,
) {
  if (!code) return null;
  return prisma.consultant.findFirst({
    where: { activityId, shareCode: code, enabled: true },
  });
}

/** 按分享码查找（含已停用），用于识别「链接对应顾问已停用」 */
export async function findConsultantByShareCodeAny(
  activityId: string,
  code?: string | null,
) {
  if (!code) return null;
  return prisma.consultant.findFirst({
    where: { activityId, shareCode: code },
  });
}

export async function findConsultantById(
  activityId: string,
  id?: string | null,
) {
  if (!id) return null;
  return prisma.consultant.findFirst({
    where: { id, activityId, enabled: true },
  });
}

export function findDefaultConsultant(activityId: string) {
  return prisma.consultant.findFirst({
    where: { activityId, isDefault: true, enabled: true },
  });
}

export function serializeActivityForClient(
  activity: NonNullable<Awaited<ReturnType<typeof getCurrentActivity>>>,
  consultant: Awaited<ReturnType<typeof findConsultantByCode>>,
) {
  const displayPrizes = activity.prizes.filter((prize) => !prize.isFallback);
  const propertyAssets = activity.assets.filter((asset) => asset.type === "property");
  const highlightAssets = activity.assets.filter((asset) => asset.type === "highlight");

  return {
    id: activity.id,
    title: activity.title,
    subtitle: activity.subtitle,
    status: activity.runtimeStatus,
    startAt: activity.startAt.toISOString(),
    endAt: activity.endAt.toISOString(),
    timeDisplaySource: activity.timeDisplaySource,
    timeDisplayText: activity.timeDisplayText,
    timeDisplayImageUrl:
      normalizeMediaUrl(activity.timeDisplayImageUrl) ??
      activity.timeDisplayImageUrl,
    redeemDeadline: activity.redeemDeadline.toISOString(),
    phone: activity.phone,
    address: activity.address,
    mapUrl: activity.mapUrl,
    mapLinks: resolveMapLinks(activity.mapLinks, activity.mapUrl),
    externalUrl: activity.externalUrl,
    shareTitle: activity.shareTitle,
    shareDesc: activity.shareDesc,
    shareCoverUrl:
      normalizeMediaUrl(activity.shareCoverUrl) ?? activity.shareCoverUrl,
    posterUrl: normalizeMediaUrl(activity.posterUrl) ?? activity.posterUrl,
    posterSuppressHours: activity.posterSuppressHours,
    posterAutoCloseSec: clampPosterSeconds(activity.posterAutoCloseSec),
    posterFrequency: normalizePosterFrequency(activity.posterFrequency),
    backgroundUrl:
      normalizeMediaUrl(activity.backgroundUrl) ?? activity.backgroundUrl,
    wheelImageUrl:
      normalizeMediaUrl(activity.wheelImageUrl) ?? activity.wheelImageUrl,
    logoUrl: normalizeMediaUrl(activity.logoUrl) ?? activity.logoUrl,
    logoSubUrl: normalizeMediaUrl(activity.logoSubUrl) ?? activity.logoSubUrl,
    rulesHtml: activity.rulesHtml,
    rulesDetailHtml: activity.rulesDetailHtml,
    rulesColor: activity.rulesColor,
    firstDrawChance: activity.firstDrawChance,
    assistChance: activity.assistChance,
    assistMaxExtra: activity.assistMaxExtra,
    dailyDrawLimit: activity.dailyDrawLimit,
    totalDrawLimit: activity.totalDrawLimit,
    exposureCount: activity.exposureCount,
    participateCount: activity.participateCount,
    notices: activity.notices
      .filter((item) =>
        item.source === "IMAGE"
          ? Boolean(item.imageUrl?.trim())
          : Boolean(item.content.trim()),
      )
      .map((item) => ({
        id: item.id,
        source: item.source,
        content: item.content,
        imageUrl: normalizeMediaUrl(item.imageUrl) ?? item.imageUrl,
      })),
    prizes: displayPrizes.map((prize) => ({
      id: prize.id,
      level: prize.level,
      name: prize.name,
      imageUrl: normalizeMediaUrl(prize.imageUrl) ?? prize.imageUrl,
      stock: prize.stock,
      remainStock: prize.remainStock,
      description: prize.description,
    })),
    propertyAssets: propertyAssets.map((asset) => ({
      id: asset.id,
      title: asset.title,
      subtitle: asset.subtitle,
      imageUrl: normalizeMediaUrl(asset.imageUrl) ?? asset.imageUrl,
    })),
    highlightAssets: highlightAssets.map((asset) => ({
      id: asset.id,
      title: asset.title,
      subtitle: asset.subtitle,
      imageUrl: normalizeMediaUrl(asset.imageUrl) ?? asset.imageUrl,
    })),
    consultant: consultant
      ? {
          id: consultant.id,
          name: consultant.name,
          phone: consultant.phone,
          title: consultant.title,
          avatarUrl: consultant.avatarUrl,
          qrcodeUrl: consultant.qrcodeUrl,
          intro: consultant.intro,
          message: consultant.message,
          shareCode: consultant.shareCode,
        }
      : null,
  };
}
