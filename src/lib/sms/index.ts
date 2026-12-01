import { sendAliyunSms } from "./aliyun";
import { sendBaiduSms } from "./baidu";
import type { PhoneVerifyMode, SmsProviderName } from "./types";

export function getSmsProvider(): SmsProviderName {
  const raw = (process.env.SMS_PROVIDER || "none").trim().toLowerCase();
  if (raw === "aliyun" || raw === "baidu" || raw === "miniprogram") {
    return raw;
  }
  return "none";
}

export function getPhoneVerifyMode(): PhoneVerifyMode {
  const provider = getSmsProvider();
  if (provider === "aliyun" || provider === "baidu") return "sms";
  if (provider === "miniprogram") return "miniprogram";
  return "none";
}

/** 是否需要短信验证码（仅阿里云 / 百度云） */
export function isSmsRequired() {
  return getPhoneVerifyMode() === "sms";
}

/** 是否需要小程序授权手机号 */
export function isMpPhoneRequired() {
  return getPhoneVerifyMode() === "miniprogram";
}

export async function sendSmsCode(phone: string, code: string) {
  const provider = getSmsProvider();
  if (provider === "none" || provider === "miniprogram") {
    throw new Error("未启用短信验证");
  }
  if (provider === "aliyun") {
    await sendAliyunSms(phone, code);
    return provider;
  }
  await sendBaiduSms(phone, code);
  return provider;
}

export {
  MP_PHONE_TICKET_TTL_MS,
  PHONE_REGEX,
  SMS_CODE_TTL_MS,
  SMS_SEND_COOLDOWN_SEC,
} from "./types";
export type { PhoneVerifyMode, SmsProviderName } from "./types";
