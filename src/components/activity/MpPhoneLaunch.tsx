"use client";

import { useEffect, useId, useRef, useState } from "react";

type TicketPayload = {
  ticket: string;
  username: string;
  path: string;
};

/**
 * 微信开放标签：跳转小程序取手机号。
 * 真正跳转点的是标签内「微信授权手机号」按钮，不是「刷新入口」。
 */
export default function MpPhoneLaunch({
  enabled,
  inWechat = false,
  onNeedAuth,
  onError,
}: {
  enabled: boolean;
  inWechat?: boolean;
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
  const [tagReady, setTagReady] = useState(false);

  async function ensureTicket() {
    if (loading) return;
    setLoading(true);
    setTagReady(false);
    try {
      const response = await fetch("/api/mp/phone/ticket", { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (data.code === "NEED_AUTH") {
          onNeedAuthRef.current?.();
          return;
        }
        onErrorRef.current?.(data.message || "无法发起微信授权");
        setPayload(null);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !payload) return;

    if (!inWechat) {
      host.innerHTML = "";
      return;
    }

    host.innerHTML = "";
    setTagReady(false);

    const launch = document.createElement("wx-open-launch-weapp");
    launch.setAttribute("username", payload.username);
    launch.setAttribute("path", payload.path);
    launch.setAttribute("id", `mp-launch-tag-${hostId}`);
    launch.style.display = "block";
    launch.style.width = "100%";
    launch.style.minHeight = "44px";

    const script = document.createElement("script");
    script.type = "text/wxtag-template";
    script.text = `
<style>
.mp-phone-btn {
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: 12px;
  border: 0;
  border-radius: 20px;
  background: #c45c26;
  color: #fff;
  font-size: 14px;
  font-weight: 800;
  text-align: center;
}
</style>
<button class="mp-phone-btn">微信授权手机号</button>
`.trim();
    launch.appendChild(script);

    const onReady = () => setTagReady(true);
    const onLaunchError = (event: Event) => {
      const detail = (event as CustomEvent<{ errMsg?: string }>).detail;
      onErrorRef.current?.(
        detail?.errMsg ||
          "无法打开小程序：请确认公众号已关联该小程序，且 WX_MP_USERNAME 为 gh_ 原始 ID",
      );
    };
    launch.addEventListener("ready", onReady);
    launch.addEventListener("error", onLaunchError);
    host.appendChild(launch);

    const timer = window.setTimeout(() => {
      // 开放标签未升级成功时，内部按钮不会显示
      if (!host.querySelector("wx-open-launch-weapp")) return;
      setTagReady((ready) => {
        if (!ready) {
          onErrorRef.current?.(
            "小程序跳转按钮未就绪：请用微信打开本页，并确认 JS-SDK 签名与开放标签配置成功（可加 ?wxdebug=1）",
          );
        }
        return ready;
      });
    }, 2500);

    return () => {
      window.clearTimeout(timer);
      launch.removeEventListener("ready", onReady);
      launch.removeEventListener("error", onLaunchError);
      host.innerHTML = "";
    };
  }, [payload, inWechat, hostId]);

  if (!enabled) return null;

  return (
    <div className="mp-phone-launch">
      {!inWechat && (
        <p className="assist-hint">
          跳转小程序仅支持微信内打开。请用微信打开本活动页后再授权手机号。
        </p>
      )}
      <div
        id={`mp-launch-${hostId}`}
        ref={hostRef}
        className="mp-phone-launch-host"
        aria-label="微信授权手机号"
      />
      {inWechat && payload && !tagReady && (
        <p className="assist-hint">正在准备跳转按钮…</p>
      )}
      {inWechat && tagReady && (
        <p className="assist-hint">
          请点击上方橙色按钮「微信授权手机号」进入小程序（「刷新入口」不会跳转）。
        </p>
      )}
      <button
        className="ghost-button mp-phone-refresh"
        type="button"
        disabled={loading}
        onClick={() => void ensureTicket()}
      >
        {loading ? "准备中…" : "刷新入口（仅重新生成，不会跳转）"}
      </button>
    </div>
  );
}
