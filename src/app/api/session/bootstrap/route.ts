import { NextResponse } from "next/server";
import { z } from "zod";
import {
  findConsultantById,
  findConsultantByShareCode,
  findConsultantByShareCodeAny,
  findDefaultConsultant,
  getCurrentActivity,
  serializeActivityForClient,
} from "@/lib/activity";
import {
  createCustomerSession,
  ensureCustomer,
  getCustomerSession,
} from "@/lib/customer-session";
import { prisma } from "@/lib/db";
import { getPhoneVerifyMode, isSmsRequired } from "@/lib/sms";
import { normalizeMediaUrl } from "@/lib/urls";

const schema = z.object({
  shareCode: z.string().trim().max(64).optional(),
  inviterId: z.string().trim().max(64).optional(),
  /** 仅非生产环境用于联调，生产环境忽略 */
  openid: z.string().trim().max(64).optional(),
});

const EXPOSURE_DEDUPE_MS = 24 * 60 * 60 * 1000;

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ message: "参数错误" }, { status: 400 });
  }

  const activity = await getCurrentActivity();
  if (!activity) {
    return NextResponse.json({ message: "活动未配置" }, { status: 404 });
  }

  const isProduction = process.env.APP_ENV === "PRODUCTION";
  const session = await getCustomerSession();

  // B.1：生产环境不允许用请求体里的 openid 创建/切换身份
  const bodyOpenid = isProduction ? undefined : parsed.data.openid;
  const openid =
    bodyOpenid ||
    session?.openid ||
    (isProduction ? null : `dev_${Date.now()}`);

  const shareCode = parsed.data.shareCode;
  const linkConsultant = await findConsultantByShareCode(
    activity.id,
    shareCode,
  );
  // 有 ?c= 但匹配不到启用顾问：再查含停用的记录，用于前端提示「链接已停用」
  const shareLinkDisabled = Boolean(
    shareCode &&
      !linkConsultant &&
      (await findConsultantByShareCodeAny(activity.id, shareCode))?.enabled ===
        false,
  );

  const existing = openid
    ? await prisma.customer.findUnique({
        where: {
          activityId_openid: { activityId: activity.id, openid },
        },
        select: { id: true, consultantId: true, lastExposureAt: true },
      })
    : null;

  // C.3.2：无销售码但有邀请人时，继承邀请人已锁定的顾问（多层穿透）
  let inheritedConsultantId: string | null = null;
  let inviterValid = false;
  if (parsed.data.inviterId) {
    const inviter = await prisma.customer.findUnique({
      where: { id: parsed.data.inviterId },
      select: { id: true, activityId: true, consultantId: true, inviterId: true },
    });
    if (
      inviter &&
      inviter.activityId === activity.id &&
      inviter.id !== existing?.id &&
      (!existing || inviter.id !== existing.id) &&
      (!existing || inviter.inviterId !== existing.id)
    ) {
      inheritedConsultantId = inviter.consultantId;
      inviterValid = true;
    }
  }

  // 首触锁客：已锁定到具体销售后，再点其他销售链接不改绑（A.1）
  const lockedConsultant = await findConsultantById(
    activity.id,
    existing?.consultantId,
  );
  const lockedBySales = Boolean(lockedConsultant && !lockedConsultant.isDefault);

  // 可接管的顾问：销售链接优先，其次邀请人继承（多层穿透）
  const takeoverConsultant = lockedBySales
    ? null
    : linkConsultant ??
      (await findConsultantById(activity.id, inheritedConsultantId));

  const assignedConsultant =
    takeoverConsultant ??
    lockedConsultant ??
    (await findDefaultConsultant(activity.id));

  // 展示与归属拆开：打开哪个销售链接就展示谁；归属仍按首触锁客（assignedConsultant）
  // 优先级：本次 ?c= → 已锁定销售 → 邀请人继承 → 归属/默认顾问
  // 销售链接已停用时：不回落展示默认顾问，避免误以为「打开 A 却看到 B」；已锁非默认销售仍可展示
  const displayConsultant = shareLinkDisabled
    ? lockedBySales
      ? lockedConsultant
      : null
    : linkConsultant ??
      (lockedBySales ? lockedConsultant : null) ??
      (await findConsultantById(activity.id, inheritedConsultantId)) ??
      assignedConsultant;

  let customer = null;
  let exposureCounted = false;

  if (openid) {
    customer = await ensureCustomer({
      activityId: activity.id,
      openid,
      consultantId: assignedConsultant?.id,
      forceConsultantId: takeoverConsultant?.id,
      inviterId: inviterValid ? parsed.data.inviterId : undefined,
    });
    await createCustomerSession({
      customerId: customer.id,
      activityId: activity.id,
      openid,
    });

    // C.3.4：同一客户 24 小时内只计一次曝光；销售本人打开自己的链接不计
    const selfView = Boolean(
      linkConsultant?.openid && linkConsultant.openid === openid,
    );
    const recent =
      existing?.lastExposureAt &&
      Date.now() - existing.lastExposureAt.getTime() < EXPOSURE_DEDUPE_MS;

    if (!selfView && !recent) {
      exposureCounted = true;
      await prisma.customer.update({
        where: { id: customer.id },
        data: { lastExposureAt: new Date() },
      });
    }
  } else {
    // 未授权浏览也计入曝光，但每次访问都算（没有身份无法去重）
    exposureCounted = true;
  }

  if (exposureCounted) {
    await prisma.activity.update({
      where: { id: activity.id },
      data: { exposureCount: { increment: 1 } },
    });
  }

  return NextResponse.json({
    activity: serializeActivityForClient(
      {
        ...activity,
        exposureCount: activity.exposureCount + (exposureCounted ? 1 : 0),
      },
      displayConsultant,
    ),
    shareLinkDisabled,
    /** 该客户最近一次看海报的时间；null 表示从未展示，供前端按频次判定 */
    posterShownAt: customer?.posterShownAt?.toISOString() ?? null,
    phoneVerifyMode: getPhoneVerifyMode(),
    smsRequired: isSmsRequired(),
    /**
     * 有 openid 但客户档案没有昵称/头像：说明该身份从没走过网页授权
     * （cookie 里的 customerId 在库里已不存在时，bootstrap 会用 openid 兜底建一条裸客户）。
     * 前端在微信内看到该标记会补一次 snsapi_userinfo 授权，把资料补回来。
     * 仅生产环境下发，避免本地联调被拉去真实授权。
     */
    profileMissing: Boolean(
      isProduction && openid && customer && !customer.nickname?.trim(),
    ),
    customer: customer
      ? {
          id: customer.id,
          drawChance: customer.drawChance,
          assistGained: customer.assistGained,
          hasLead: Boolean(customer.lead),
          prizes: customer.drawRecords.map((record) => {
            // 奖品被删（软删除或物理删除）后，图片与说明不再展示，前端改为提示联系主办方
            const prizeDeleted = !record.prize || Boolean(record.prize.deletedAt);
            return {
              id: record.id,
              prizeName: record.prizeName,
              prizeLevel: record.prizeLevel,
              imageUrl: prizeDeleted
                ? null
                : (normalizeMediaUrl(record.prize?.imageUrl) ?? null),
              description: prizeDeleted
                ? null
                : (record.prize?.description ?? null),
              prizeDeleted,
              isWin: record.isWin,
              redeemStatus: record.redeemStatus,
              createdAt: record.createdAt,
              redeemCode: record.redeemCode,
            };
          }),
        }
      : null,
  });
}
