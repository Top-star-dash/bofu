"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useTransition, useState } from "react";

const INTERVAL_MS = 30_000;

/** 数据概览看板的定时刷新：30 秒一次，页面不可见时暂停 */
export default function DashboardAutoRefresh() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [lastUpdated, setLastUpdated] = useState<Date>(() => new Date());
  const [paused, setPaused] = useState(false);

  const refresh = useCallback(() => {
    startTransition(() => router.refresh());
    setLastUpdated(new Date());
  }, [router, startTransition]);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      refresh();
    }, INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [paused, refresh]);

  return (
    <div className="flex items-center gap-2 text-[12px] text-[#8a6c5b]">
      <span suppressHydrationWarning>
        自动刷新 · {lastUpdated.toLocaleTimeString("zh-CN", { hour12: false })}
      </span>
      <button
        type="button"
        className="underline underline-offset-2 disabled:opacity-50"
        onClick={refresh}
        disabled={isPending}
      >
        {isPending ? "刷新中…" : "刷新"}
      </button>
      <button
        type="button"
        className="underline underline-offset-2"
        onClick={() => setPaused((value) => !value)}
      >
        {paused ? "继续" : "暂停"}
      </button>
    </div>
  );
}
