import { sendAliyunSms } from "./aliyun";
import { sendBaiduSms } from "./baidu";
import type { SmsProviderName } from "./types";

export function getSmsProvider(): SmsProviderName {
  const raw = (process.env.SMS_PROVIDER || "none").trim().toLowerCase();
  if (raw === "aliyun" || raw === "baidu") return raw;
  return "none";
}

export function isSmsRequired() {
  return getSmsProvider() !== "none";
}

export async function sendSmsCode(phone: string, code: string) {
  const provider = getSmsProvider();
  if (provider === "none") {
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
  PHONE_REGEX,
  SMS_CODE_TTL_MS,
  SMS_SEND_COOLDOWN_SEC,
} from "./types";
export type { SmsProviderName } from "./types";
