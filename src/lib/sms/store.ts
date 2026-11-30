import { createHash, randomInt } from "crypto";
import { prisma } from "@/lib/db";
import { getSmsProvider } from "./index";
import { SMS_CODE_TTL_MS, SMS_SEND_COOLDOWN_SEC } from "./types";

function hashCode(phone: string, code: string) {
  const secret = process.env.SESSION_SECRET || "sms";
  return createHash("sha256")
    .update(`${secret}:${phone}:${code}`)
    .digest("hex");
}

export function generateSmsCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export async function assertSendAllowed(phone: string) {
  const latest = await prisma.smsCode.findFirst({
    where: { phone },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (!latest) return;
  const elapsedMs = Date.now() - latest.createdAt.getTime();
  const cooldownMs = SMS_SEND_COOLDOWN_SEC * 1000;
  if (elapsedMs < cooldownMs) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((cooldownMs - elapsedMs) / 1000),
    );
    throw new Error(`发送过于频繁，请 ${retryAfterSec} 秒后再试`);
  }
}

export async function saveSmsCode(phone: string, code: string, provider: string) {
  const expiresAt = new Date(Date.now() + SMS_CODE_TTL_MS);
  await prisma.smsCode.create({
    data: {
      phone,
      codeHash: hashCode(phone, code),
      provider,
      expiresAt,
    },
  });
}

export async function verifySmsCode(phone: string, code: string) {
  const provider = getSmsProvider();
  if (provider === "none") return;

  const trimmed = code.trim();
  if (!/^\d{4,8}$/.test(trimmed)) {
    throw new Error("请输入正确的短信验证码");
  }

  const latest = await prisma.smsCode.findFirst({
    where: { phone, usedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!latest) {
    throw new Error("请先获取短信验证码");
  }
  if (latest.expiresAt.getTime() < Date.now()) {
    throw new Error("验证码已过期，请重新获取");
  }
  if (latest.codeHash !== hashCode(phone, trimmed)) {
    throw new Error("验证码不正确");
  }

  await prisma.smsCode.update({
    where: { id: latest.id },
    data: { usedAt: new Date() },
  });
}
