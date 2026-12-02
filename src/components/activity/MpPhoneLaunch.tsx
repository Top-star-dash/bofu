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

const BTN_LABEL = "去小程序授权手机号";

/**
 * 微信开放标签：点击按钮直接跳转小程序取手机号。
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
    // 避免在 effect 同步体内触发 setState：推迟到微任务
    queueMicrotask(() => void ensureTicket());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !payload || !inWechat) {
      if (host) host.innerHTML = "";
      return;
    }

    host.innerHTML = "";
    host.dataset.ready = "";

    const launch = document.createElement("wx-open-launch-weapp");
    if (payload.appId) launch.setAttribute("appid", payload.appId);
    launch.setAttribute("username", payload.username);
    launch.setAttribute("env-version", payload.envVersion || "release");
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
  height: 44px;
  padding: 0 12px;
  border: 0;
  border-radius: 22px;
  background: linear-gradient(135deg, #d93222, #f26d42);
  color: #ffffff;
  font-size: 14px;
  font-weight: 800;
  line-height: 44px;
  text-align: center;
  box-shadow: 0 6px 14px rgba(217, 50, 34, 0.28);
}
.mp-phone-btn__arrow {
  display: inline-block;
  margin-left: 6px;
  font-size: 16px;
  line-height: 1;
  vertical-align: -1px;
}
.mp-phone-btn:active { opacity: 0.88; }
</style>
<button class="mp-phone-btn">${BTN_LABEL}<span class="mp-phone-btn__arrow">→</span></button>
`.trim();
    launch.appendChild(script);

    const onReady = () => {
      host.dataset.ready = "1";
    };
    const onLaunchError = (event: Event) => {
      const detail = (event as CustomEvent<{ errMsg?: string }>).detail;
      onErrorRef.current?.(
        detail?.errMsg ||
          "无法打开小程序：请确认开放标签的 appid 与小程序原始 ID 配置正确",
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
    launch.addEventListener("ready", onReady);
    launch.addEventListener("error", onLaunchError);
    host.appendChild(launch);

    const timer = window.setTimeout(() => {
      if (!host.querySelector("wx-open-launch-weapp")) return;
      if (host.dataset.ready === "1") return;
      onErrorRef.current?.(
        "小程序跳转未就绪：请确认在微信内打开，并检查 JS-SDK / 开放标签配置（可加 ?wxdebug=1）",
      );
    }, 2500);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("WeixinOpenTagsError", onOpenTagsError);
      launch.removeEventListener("ready", onReady);
      launch.removeEventListener("error", onLaunchError);
      host.innerHTML = "";
    };
  }, [payload, inWechat, hostId]);

  if (!enabled) return null;

  if (!inWechat) {
    return (
      <div className="mp-phone-launch">
        <button
          className="mp-phone-launch__button is-muted"
          type="button"
          onClick={() =>
            onErrorRef.current?.("请使用微信打开本活动页后再授权手机号")
          }
        >
          请用微信打开本活动页
        </button>
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="mp-phone-launch">
        <button
          className="mp-phone-launch__button"
          type="button"
          disabled={loading}
          onClick={() => void ensureTicket()}
        >
          {loading ? "正在准备…" : BTN_LABEL}
        </button>
      </div>
    );
  }

  return (
    <div className="mp-phone-launch">
      <div
        id={`mp-launch-${hostId}`}
        ref={hostRef}
        className="mp-phone-launch-host"
        aria-label={BTN_LABEL}
      />
    </div>
  );
}
