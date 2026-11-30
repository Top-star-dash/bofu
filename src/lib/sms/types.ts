export type SmsProviderName = "none" | "aliyun" | "baidu";

export const SMS_CODE_TTL_MS = 5 * 60 * 1000;
export const SMS_SEND_COOLDOWN_SEC = 60;
export const PHONE_REGEX = /^1\d{10}$/;
