export type SmsProviderName = "none" | "aliyun" | "baidu" | "miniprogram";

/** 手机号校验模式（由 SMS_PROVIDER 映射） */
export type PhoneVerifyMode = "none" | "sms" | "miniprogram";

export const SMS_CODE_TTL_MS = 5 * 60 * 1000;
export const SMS_SEND_COOLDOWN_SEC = 60;
export const MP_PHONE_TICKET_TTL_MS = 10 * 60 * 1000;
export const PHONE_REGEX = /^1\d{10}$/;
