import { randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { MP_PHONE_TICKET_TTL_MS, PHONE_REGEX } from "@/lib/sms";
import { getMpWeixinConfig, getPhoneNumberByCode } from "@/lib/wechat-mp";

export function createTicketValue() {
  return randomBytes(24).toString("hex");
}

export async function createMpPhoneTicket(
  customerId: string,
  options?: { apiBase?: string | null },
) {
  const { username } = getMpWeixinConfig();
  if (!username) {
    throw new Error("未配置小程序原始 ID（WX_MP_USERNAME）");
  }
  // 开放标签 username 必须是 gh_ 开头的原始 ID，不能填 AppID（wx...）
  if (!/^gh_[a-zA-Z0-9]+$/.test(username)) {
    throw new Error(
      "WX_MP_USERNAME 须为小程序原始 ID（gh_ 开头），不能填 AppID（wx 开头）。请到微信公众平台 → 设置 → 基本设置 复制「原始 ID」",
    );
  }
  const appId = process.env.WX_APP_ID?.trim();
  if (!appId || !process.env.WX_APP_SECRET?.trim()) {
    throw new Error("未配置小程序 WX_APP_ID / WX_APP_SECRET");
  }

  // 微信开放标签默认跳正式版；联调未发布时可用 trial / develop
  const rawEnvVersion = process.env.WX_MP_ENV_VERSION?.trim().toLowerCase();
  const envVersion =
    rawEnvVersion === "trial" || rawEnvVersion === "develop"
      ? rawEnvVersion
      : "release";

  const ticket = createTicketValue();
  const expiresAt = new Date(Date.now() + MP_PHONE_TICKET_TTL_MS);
  await prisma.mpPhoneTicket.create({
    data: { ticket, customerId, expiresAt },
  });

  // 跳转页路径（不含 query）；ticket / apiBase 由服务端追加
  const pagePath = (
    process.env.WX_MP_PATH?.trim() || "pages/phone/index"
  )
    .replace(/^\//, "")
    .split("?")[0]
    .replace(/\/$/, "");
  if (!pagePath) {
    throw new Error("WX_MP_PATH 不能为空");
  }

  const params = new URLSearchParams({ ticket });
  const apiBase = (
    options?.apiBase?.trim() ||
    process.env.PUBLIC_BASE_URL?.trim() ||
    ""
  ).replace(/\/$/, "");
  if (apiBase) {
    params.set("apiBase", apiBase);
  }
  const path = `${pagePath}?${params.toString()}`;
  return {
    ticket,
    // 开放标签 appid 必填，username 仅作旧版本 fallback
    appId,
    username,
    envVersion,
    path,
    apiBase: apiBase || null,
    expiresIn: Math.floor(MP_PHONE_TICKET_TTL_MS / 1000),
  };
}

export async function bindMpPhoneTicket(ticket: string, code: string) {
  const row = await prisma.mpPhoneTicket.findUnique({ where: { ticket } });
  if (!row) {
    throw new Error("授权凭证无效，请返回活动页重新发起");
  }
  if (row.boundAt || row.phone) {
    throw new Error("该授权已完成，请关闭小程序返回活动页");
  }
  if (row.expiresAt.getTime() < Date.now()) {
    throw new Error("授权已过期，请返回活动页重新发起");
  }

  const phone = await getPhoneNumberByCode(code);
  await prisma.mpPhoneTicket.update({
    where: { id: row.id },
    data: { phone, boundAt: new Date() },
  });
  return { phone };
}

export async function getBoundMpPhone(customerId: string) {
  const row = await prisma.mpPhoneTicket.findFirst({
    where: {
      customerId,
      phone: { not: null },
      expiresAt: { gt: new Date() },
    },
    orderBy: { boundAt: "desc" },
    select: { phone: true, boundAt: true },
  });
  if (!row?.phone) return null;
  return { phone: row.phone, boundAt: row.boundAt };
}

/** 留资时校验：该客户近期已绑定且手机号一致 */
export async function assertMpPhoneVerified(
  customerId: string,
  phone: string,
) {
  if (!PHONE_REGEX.test(phone)) {
    throw new Error("手机号格式不正确");
  }
  const bound = await getBoundMpPhone(customerId);
  if (!bound) {
    throw new Error("请先通过微信授权手机号");
  }
  if (bound.phone !== phone) {
    throw new Error("提交手机号与微信授权不一致，请重新授权");
  }
}

/** 作废该客户全部小程序取号凭证（关留资弹窗未提交时调用） */
export async function discardMpPhoneAuth(customerId: string) {
  await prisma.mpPhoneTicket.deleteMany({ where: { customerId } });
}
