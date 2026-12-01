"use client";

import { useEffect, useId, useRef, useState } from "react";

type TicketPayload = {
  ticket: string;
  /** 开放标签必填：目标小程序 AppID（wx...） */
  appId?: string;
  /** 旧版本 fallback：目标小程序原始 ID（gh_...） */
  username: string;
  /** release / trial / develop，默认 release */
  envVersion?: string;
  path: string;
};

const BTN_LABEL = "去小程序授权获取手机号";

/**
 * 微信开放标签：跳转小程序取手机号。
 * 界面只保留一句可点文案；微信内由开放标签承接点击，非微信内提示用微信打开。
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

  useEffect(() => {
    onNeedAuthRef.current = onNeedAuth;
    onErrorRef.current = onError;
  }, [onNeedAuth, onError]);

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
        setPayload(null);
        return;
      }
      setPayload({
        ticket: data.ticket,
        appId: data.appId,
        username: data.username,
        envVersion: data.envVersion,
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
    queueMicrotask(() => void ensureTicket());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !payload || !inWechat) {
      if (host && (!payload || !inWechat)) host.innerHTML = "";
      return;
    }

    host.innerHTML = "";

    const launch = document.createElement("wx-open-launch-weapp");
    if (payload.appId) launch.setAttribute("appid", payload.appId);
    launch.setAttribute("username", payload.username);
    launch.setAttribute("env-version", payload.envVersion || "release");
    launch.setAttribute("path", payload.path);
    launch.setAttribute("id", `mp-launch-tag-${hostId}`);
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
  padding: 0;
  border: 0;
  background: transparent;
  color: #8a5a2b;
  font-size: 13px;
  font-weight: 700;
  text-align: left;
  text-decoration: underline;
}
</style>
<button class="mp-phone-btn">${BTN_LABEL}</button>
`.trim();
    launch.appendChild(script);

    const onLaunchError = (event: Event) => {
      const detail = (event as CustomEvent<{ errMsg?: string }>).detail;
      onErrorRef.current?.(
        detail?.errMsg ||
          "无法打开小程序：请确认公众号已关联该小程序，且 WX_MP_USERNAME 为 gh_ 原始 ID",
      );
    };
    const onOpenTagsError = (event: Event) => {
      const detail = (event as CustomEvent<{ errMsg?: string }>).detail;
      onErrorRef.current?.(
        detail?.errMsg
          ? `开放标签不可用：${detail.errMsg}`
          : "开放标签不可用：请检查公众号认证、JS 接口安全域名与微信版本",
      );
    };
    document.addEventListener("WeixinOpenTagsError", onOpenTagsError);
    launch.addEventListener("error", onLaunchError);
    host.appendChild(launch);

    const timer = window.setTimeout(() => {
      if (!host.querySelector("wx-open-launch-weapp")) return;
      // 开放标签未就绪时给一次提示（仍保留文案占位）
      onErrorRef.current?.(
        "小程序跳转未就绪：请确认在微信内打开，并检查 JS-SDK / 开放标签配置（可加 ?wxdebug=1）",
      );
    }, 2500);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("WeixinOpenTagsError", onOpenTagsError);
      launch.removeEventListener("error", onLaunchError);
      host.innerHTML = "";
    };
  }, [payload, inWechat, hostId]);

  if (!enabled) return null;

  // 非微信：可点提示；微信内：开放标签覆盖同一文案区域
  if (!inWechat) {
    return (
      <div className="mp-phone-launch">
        <button
          className="mp-phone-link"
          type="button"
          disabled={loading}
          onClick={() =>
            onErrorRef.current?.("请使用微信打开本活动页后再授权手机号")
          }
        >
          {loading ? "准备中…" : BTN_LABEL}
        </button>
      </div>
    );
  }

  return (
    <div className="mp-phone-launch">
      {!payload && (
        <button
          className="mp-phone-link"
          type="button"
          disabled={loading}
          onClick={() => void ensureTicket()}
        >
          {loading ? "准备中…" : BTN_LABEL}
        </button>
      )}
      <div
        id={`mp-launch-${hostId}`}
        ref={hostRef}
        className="mp-phone-launch-host"
        aria-label={BTN_LABEL}
      />
    </div>
  );
}
