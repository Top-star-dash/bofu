/**
 * 小程序专用接口（与公众号 WECHAT_APP_ID / JS-SDK token 缓存隔离）。
 */

const TOKEN_URL = "https://api.weixin.qq.com/cgi-bin/token";
const PHONE_URL =
  "https://api.weixin.qq.com/wxa/business/getuserphonenumber";

type Cached = { value: string; expiresAt: number };

let mpTokenCache: Cached | null = null;

async function fetchJson<T>(
  url: string,
  init?: RequestInit,
  timeoutMs = 8000,
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: controller.signal,
      ...init,
    });
    return JSON.parse(await response.text()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function getMpWeixinConfig() {
  const appId = process.env.WX_APP_ID?.trim();
  const appSecret = process.env.WX_APP_SECRET?.trim();
  const username = process.env.WX_MP_USERNAME?.trim();
  return { appId, appSecret, username };
}

async function getMpAccessToken(): Promise<string> {
  const { appId, appSecret } = getMpWeixinConfig();
  if (!appId || !appSecret) {
    throw new Error("未配置小程序 WX_APP_ID / WX_APP_SECRET");
  }

  if (mpTokenCache && mpTokenCache.expiresAt > Date.now()) {
    return mpTokenCache.value;
  }

  const query = new URLSearchParams({
    grant_type: "client_credential",
    appid: appId,
    secret: appSecret,
  });
  const data = await fetchJson<{
    access_token?: string;
    expires_in?: number;
    errcode?: number;
    errmsg?: string;
  }>(`${TOKEN_URL}?${query.toString()}`);

  if (!data?.access_token) {
    throw new Error(
      data?.errcode
        ? `小程序 token 失败 ${data.errcode}:${data.errmsg || ""}`
        : "小程序 access_token 请求失败",
    );
  }

  mpTokenCache = {
    value: data.access_token,
    expiresAt:
      Date.now() + Math.max(60, (data.expires_in ?? 7200) - 200) * 1000,
  };
  return mpTokenCache.value;
}

/** 用 getPhoneNumber 返回的 code 换手机号 */
export async function getPhoneNumberByCode(code: string) {
  const token = await getMpAccessToken();
  const data = await fetchJson<{
    errcode?: number;
    errmsg?: string;
    phone_info?: {
      phoneNumber?: string;
      purePhoneNumber?: string;
      countryCode?: string;
    };
  }>(`${PHONE_URL}?access_token=${token}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });

  if (!data || (data.errcode && data.errcode !== 0)) {
    throw new Error(
      data?.errmsg
        ? `获取手机号失败：${data.errmsg}`
        : "获取微信手机号失败",
    );
  }

  const phone =
    data.phone_info?.purePhoneNumber || data.phone_info?.phoneNumber || "";
  if (!/^1\d{10}$/.test(phone)) {
    throw new Error("微信返回的手机号格式不正确");
  }
  return phone;
}
