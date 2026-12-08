import { connection, NextResponse } from "next/server";
import { getCustomerSession } from "@/lib/customer-session";
import { prisma } from "@/lib/db";

/**
 * 记录「本次客户已看过活动海报」。
 * 海报频次为 ONCE / INTERVAL 时，客户端真正弹出后才上报，避免
 * bootstrap 被重复调用（StrictMode 双跑、页面重挂）把次数吃掉。
 */
export async function POST() {
  await connection();

  const session = await getCustomerSession();
  if (!session) return NextResponse.json({ ok: true, skipped: "no-session" });

  try {
    await prisma.customer.update({
      where: { id: session.customerId },
      data: { posterShownAt: new Date() },
      select: { id: true },
    });
  } catch {
    // 客户已被清理等场景：不影响 H5 展示
    return NextResponse.json({ ok: true, skipped: "update-failed" });
  }

  return NextResponse.json({ ok: true });
}
