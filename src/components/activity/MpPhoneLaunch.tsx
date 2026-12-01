"use client";

import { useEffect, useId, useRef, useState } from "react";

type TicketPayload = {
  ticket: string;
  username: string;
  path: string;
};

/**
 * 微信开放标签：跳转小程序取手机号。
 * 需公众号已关联小程序，且 JS-SDK 配置了 openTagList。
 */
export default function MpPhoneLaunch({
  enabled,
  onNeedAuth,
  onError,
}: {
  enabled: boolean;
  onNeedAuth?: () => void;
  onError?: (message: string) => void;
}) {
  const hostId = useId().replace(/:/g, "");
  const hostRef = useRef<HTMLDivElement>(null);
  const onNeedAuthRef = useRef(onNeedAuth);
  const onErrorRef = useRef(onError);
  onNeedAuthRef.current = onNeedAuth;
  onErrorRef.current = onError;
  const [payload, setPayload] = useState<TicketPayload | null>(null);
  const [loading, setLoading] = useState(false);

  async function ensureTicket() {
    if (loading) return;
    setLoading(true);
    try {
      const response = await fetch("/api/mp/phone/ticket", { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (data.code === "NEED_AUTH") {
          onNeedAuthRef.current?.();
          return;
        }
        onErrorRef.current?.(data.message || "无法发起微信授权");
        return;
      }
      setPayload({
        ticket: data.ticket,
        username: data.username,
        path: data.path,
      });
    } catch {
      onErrorRef.current?.("网络异常，请稍后重试");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!enabled) return;
    void ensureTicket();
    // 仅在打开留资且启用时拉一次；返回后再点可手动刷新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !payload) return;

    host.innerHTML = "";
    const launch = document.createElement("wx-open-launch-weapp");
    launch.setAttribute("username", payload.username);
    launch.setAttribute("path", payload.path);
    launch.style.display = "block";
    launch.style.width = "100%";

    const script = document.createElement("script");
    script.type = "text/wxtag-template";
    script.text = `
<style>
.mp-phone-btn {
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: 11px 12px;
  border: 1px solid #c9a06a;
  border-radius: 4px;
  background: #fff8ef;
  color: #8a5a2b;
  font-size: 13px;
  font-weight: 700;
  text-align: center;
}
</style>
<button class="mp-phone-btn">微信授权手机号</button>
`.trim();
    launch.appendChild(script);

    const onLaunchError = (event: Event) => {
      const detail = (event as CustomEvent<{ errMsg?: string }>).detail;
      onErrorRef.current?.(
        detail?.errMsg || "无法打开小程序，请确认公众号已关联小程序",
      );
    };
    launch.addEventListener("error", onLaunchError);
    host.appendChild(launch);

    return () => {
      launch.removeEventListener("error", onLaunchError);
      host.innerHTML = "";
    };
  }, [payload]);

  if (!enabled) return null;

  return (
    <div className="mp-phone-launch">
      <div id={`mp-launch-${hostId}`} ref={hostRef} />
      {!payload && (
        <button
          className="sms-send-button"
          type="button"
          style={{ width: "100%" }}
          disabled={loading}
          onClick={() => void ensureTicket()}
        >
          {loading ? "准备中…" : "重新获取授权入口"}
        </button>
      )}
      {payload && (
        <button
          className="ghost-button mp-phone-refresh"
          type="button"
          onClick={() => void ensureTicket()}
        >
          刷新授权入口
        </button>
      )}
    </div>
  );
}
