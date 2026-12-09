"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import type {
  ActivityClient,
  CustomerClient,
  ModalKind,
  PrizeRecordClient,
} from "./types";
import WechatShare from "./WechatShare";
import MpPhoneLaunch from "./MpPhoneLaunch";
import GiftDrawAnimation from "./GiftDrawAnimation";
import RedeemQrCard from "./RedeemQrCard";
import { useStayTracking } from "./useStayTracking";
import { activityStatusMessage } from "@/lib/activity-status";
import { clampPosterSeconds, decidePosterShow } from "@/lib/poster";
import { safeHttpUrl, safeMediaUrl } from "@/lib/urls";

type Props = {
  shareCode?: string;
  inviterId?: string;
  /** 生产环境且无微信会话：可浏览，抽奖/留资前需授权 */
  authRequired?: boolean;
  /** 授权失败原因（unconfigured / browser / denied / state / exchange / activity） */
  authErrorReason?: string | null;
  inWechat?: boolean;
};

const REDEEM_LABELS: Record<string, string> = {
  PENDING: "待核销",
  REDEEMED: "已核销",
  EXPIRED: "已失效",
};

const AUTH_ERROR_TEXT: Record<string, string> = {
  unconfigured: "公众号授权未配置，请联系运营人员",
  browser: "请使用微信打开本活动页面",
  denied: "已取消微信授权",
  state: "授权状态已过期，请重新授权",
  exchange: "微信授权失败，请重新授权",
  activity: "活动未配置，暂时无法授权",
  unknown: "授权失败，请重新授权",
};

function formatDateTime(value: string) {
  const date = new Date(value);
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日 ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** Strict Mode 双跑时复用同一次判定，避免两次请求得出不同结论 */
let posterDecideCache: { id: string; at: number; show: boolean } | null = null;

const PROFILE_RETRY_KEY = "bofu_profile_retry_at";
const PROFILE_RETRY_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * 补授权：客户身份（openid）在，但档案里没有昵称/头像时，说明这个身份从没走过
 * snsapi_userinfo 授权（例如库重建后 cookie 仍有效，bootstrap 用 openid 兜底建了裸客户）。
 * 在微信内再走一次网页授权，回调会把昵称头像写回客户档案。
 * 12 小时内只尝试一次，避免与「微信返回空资料」互相拉扯成死循环。
 */
function refreshWechatProfileOnce(params: {
  shareCode?: string;
  inviterId?: string;
}) {
  let canRetry = true;
  try {
    const last = Number(window.localStorage.getItem(PROFILE_RETRY_KEY) || 0);
    canRetry = !last || Date.now() - last > PROFILE_RETRY_TTL_MS;
    if (canRetry) {
      window.localStorage.setItem(PROFILE_RETRY_KEY, String(Date.now()));
    }
  } catch {
    // 隐私模式禁用 localStorage：无法记录重试时间，宁可不跳，避免死循环
    canRetry = false;
  }
  if (!canRetry) return false;

  const query = new URLSearchParams({ r: "/" });
  if (params.shareCode) query.set("c", params.shareCode);
  if (params.inviterId) query.set("i", params.inviterId);
  window.location.replace(`/api/auth/wechat/start?${query.toString()}`);
  return true;
}

/**
 * 是否需要展示海报。
 * 频次判定以服务端下发的「该客户上次看海报时间」为准（跨设备一致）；
 * 未授权游客没有客户档案，ONCE 用 localStorage 兜底，避免每次刷新都弹。
 */
function shouldShowPoster(input: {
  activityId: string;
  frequency: ActivityClient["posterFrequency"];
  suppressHours: number;
  lastShownAt: string | null;
}) {
  if (input.frequency === "ALWAYS") return true;

  const now = Date.now();
  if (
    posterDecideCache &&
    posterDecideCache.id === input.activityId &&
    now - posterDecideCache.at < 500
  ) {
    return posterDecideCache.show;
  }

  let show = decidePosterShow({
    frequency: input.frequency,
    suppressHours: input.suppressHours,
    lastShownAt: input.lastShownAt ? Date.parse(input.lastShownAt) : null,
    now,
  });

  if (show && input.frequency === "ONCE") {
    try {
      const key = `poster_once:${input.activityId}`;
      if (localStorage.getItem(key)) show = false;
    } catch {
      // 隐私模式下 localStorage 不可用，按服务端结论走
    }
  }

  posterDecideCache = { id: input.activityId, at: now, show };
  return show;
}

/** 海报真正弹出后上报：写入客户 posterShownAt，ONCE 同时打本地标记 */
function markPosterSeen(activityId: string, frequency: ActivityClient["posterFrequency"]) {
  if (frequency === "ALWAYS") return;
  try {
    localStorage.setItem(`poster_once:${activityId}`, "1");
  } catch {
    // 忽略
  }
  void fetch("/api/poster/seen", { method: "POST" }).catch(() => {});
}

export default function ActivityPage({
  shareCode,
  inviterId,
  authRequired = false,
  authErrorReason = null,
  inWechat = false,
}: Props) {
  const [activity, setActivity] = useState<ActivityClient | null>(null);
  const [customer, setCustomer] = useState<CustomerClient | null>(null);
  const [notice, setNotice] = useState(0);
  const [modal, setModal] = useState<ModalKind>(null);
  const [poster, setPoster] = useState(false);
  const [posterSeconds, setPosterSeconds] = useState(5);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ text: string; type: "error" | "info" } | null>(
    () =>
      authErrorReason
        ? { text: AUTH_ERROR_TEXT[authErrorReason] || AUTH_ERROR_TEXT.unknown, type: "info" }
        : null,
  );
  const [drawing, setDrawing] = useState(false);
  /** 当前 URL ?c= 对应顾问已停用：禁止本页抽奖 */
  const [shareLinkDisabled, setShareLinkDisabled] = useState(false);
  /** none | sms | miniprogram（由 SMS_PROVIDER 决定） */
  const [phoneVerifyMode, setPhoneVerifyMode] = useState<
    "none" | "sms" | "miniprogram"
  >("none");
  const smsRequired = phoneVerifyMode === "sms";
  const mpPhoneRequired = phoneVerifyMode === "miniprogram";
  const [smsCooldown, setSmsCooldown] = useState(0);
  const [smsSending, setSmsSending] = useState(false);
  const [mpPhone, setMpPhone] = useState("");
  const leadFormRef = useRef<HTMLFormElement>(null);
  /** 留资提交成功后关弹窗不作废小程序取号；未提交关闭则作废 */
  const leadSubmitOkRef = useRef(false);
  const prevModalRef = useRef<ModalKind>(null);
  const [giftAnimating, setGiftAnimating] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [redeemTarget, setRedeemTarget] = useState<string | null>(null);
  const [redeemPassword, setRedeemPassword] = useState("");
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemError, setRedeemError] = useState("");
  /** 当前展开核销二维码的核销码；null 表示全部收起 */
  const [qrOpenCode, setQrOpenCode] = useState<string | null>(null);
  const [prizeTab, setPrizeTab] = useState<"PENDING" | "REDEEMED" | "EXPIRED" | "NO_WIN">("PENDING");
  const [lastDraw, setLastDraw] = useState<PrizeRecordClient | null>(null);
  const [imagePreview, setImagePreview] = useState<{
    src: string;
    title: string;
  } | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const posterRef = useRef<HTMLDialogElement>(null);
  const previewRef = useRef<HTMLDialogElement>(null);
  const toastRef = useRef<HTMLElement>(null);

  const prizeRecords = customer?.prizes ?? [];
  const prizeTabs = [
    { key: "PENDING", label: "待核销" },
    { key: "REDEEMED", label: "已核销" },
    { key: "EXPIRED", label: "已失效" },
    { key: "NO_WIN", label: "未中奖" },
  ] as const;
  function countPrizeTab(key: (typeof prizeTabs)[number]["key"]) {
    return prizeRecords.filter((item) =>
      key === "NO_WIN" ? !item.isWin : item.isWin && item.redeemStatus === key,
    ).length;
  }
  const visiblePrizes = prizeRecords.filter((item) =>
    prizeTab === "NO_WIN"
      ? !item.isWin
      : item.isWin && item.redeemStatus === prizeTab,
  );

  function showToast(text: string, type: "error" | "info" = "error") {
    setToast({ text, type });
  }

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      setLoading(true);
      try {
        const response = await fetch("/api/session/bootstrap", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ shareCode, inviterId }),
        });
        // 服务重启 / 反代 502 等场景会返回空 body，json() 会抛 "Unexpected end of JSON input"
        const data = await response.json().catch(() => ({}));
        if (cancelled) return;
        if (response.ok) {
          setActivity(data.activity);
          setCustomer(data.customer);
          const mode =
            data.phoneVerifyMode === "sms" ||
            data.phoneVerifyMode === "miniprogram"
              ? data.phoneVerifyMode
              : data.smsRequired
                ? "sms"
                : "none";
          setPhoneVerifyMode(mode);
          const linkDisabled = Boolean(data.shareLinkDisabled);
          setShareLinkDisabled(linkDisabled);
          // 客户档案缺昵称/头像：先补一次授权再谈海报，避免弹完海报又跳走
          if (
            data.profileMissing &&
            inWechat &&
            !authErrorReason &&
            refreshWechatProfileOnce({ shareCode, inviterId })
          ) {
            return;
          }
          // 销售链接对应顾问已停用：弹窗提示，本趟不再抢海报，且禁止抽奖
          if (linkDisabled) {
            setModal("shareDisabled");
          } else if (
            shouldShowPoster({
              activityId: data.activity.id,
              frequency: data.activity.posterFrequency ?? "INTERVAL",
              suppressHours: data.activity.posterSuppressHours ?? 1,
              lastShownAt: data.posterShownAt ?? null,
            })
          ) {
            // 与活动数据同批决定海报；避免在 effect 内同步 setState 引发级联渲染
            setPosterSeconds(clampPosterSeconds(data.activity.posterAutoCloseSec));
            setPoster(true);
            markPosterSeen(
              data.activity.id,
              data.activity.posterFrequency ?? "INTERVAL",
            );
          }
        } else {
          showToast(data.message || "活动加载失败");
        }
      } catch {
        if (!cancelled) showToast("网络异常，请稍后重试");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [shareCode, inviterId, inWechat, authErrorReason]);

  useEffect(() => {
    if (!activity?.notices.length) return;
    const timer = window.setInterval(() => {
      setNotice((value) => (value + 1) % activity.notices.length);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [activity]);

  useEffect(() => {
    if (!modal) return;
    const frame = window.requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (dialog && !dialog.open) dialog.showModal();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [modal]);

  useEffect(() => {
    if (!imagePreview) return;
    const frame = window.requestAnimationFrame(() => {
      const dialog = previewRef.current;
      if (dialog && !dialog.open) dialog.showModal();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [imagePreview]);

  useEffect(() => {
    if (!poster || !activity) return;
    const closeMs = clampPosterSeconds(activity.posterAutoCloseSec) * 1000;
    const frame = window.requestAnimationFrame(() => {
      const dialog = posterRef.current;
      if (dialog && !dialog.open) dialog.showModal();
    });
    const tick = window.setInterval(() => {
      setPosterSeconds((value) => Math.max(0, value - 1));
    }, 1000);
    const timer = window.setTimeout(() => {
      setPoster(false);
    }, closeMs);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(tick);
      window.clearTimeout(timer);
    };
  }, [poster, activity]);

  function wechatAuthHref() {
    const query = new URLSearchParams({ r: "/" });
    if (shareCode) query.set("c", shareCode);
    if (inviterId) query.set("i", inviterId);
    return `/api/auth/wechat/start?${query.toString()}`;
  }

  /** 未授权可浏览；抽奖/留资/看奖品需身份 */
  function openPrizes() {
    // 每次打开都回到「待核销」，避免停留在上次的状态 Tab
    setPrizeTab("PENDING");
    setModal("prizes");
  }

  function requireAuth(next?: Exclude<ModalKind, "auth" | null>) {
    if (customer) {
      if (next === "prizes") openPrizes();
      else if (next) setModal(next);
      return true;
    }
    setModal("auth");
    return false;
  }

  useEffect(() => {
    if (smsCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setSmsCooldown((sec) => Math.max(0, sec - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [smsCooldown]);

  async function refreshMpPhoneStatus(showSuccessToast = false) {
    if (!mpPhoneRequired || !customer) return;
    try {
      const response = await fetch("/api/mp/phone/status", {
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return;
      if (data.verified && data.phone) {
        const next = String(data.phone);
        setMpPhone((prev) => {
          if (showSuccessToast && prev !== next) {
            queueMicrotask(() => showToast("已获取微信手机号", "info"));
          }
          return next;
        });
      }
    } catch {
      // 回填失败静默，用户可再点授权
    }
  }

  useEffect(() => {
    if (!mpPhoneRequired || modal !== "lead" || !customer) return;
    void refreshMpPhoneStatus(false);

    /** 从系统序返回时可能略晚于 bind 落库，短轮询几次 */
    let pollTimer: number | null = null;
    function pollAfterReturn() {
      void refreshMpPhoneStatus(true);
      if (pollTimer != null) window.clearInterval(pollTimer);
      let n = 0;
      pollTimer = window.setInterval(() => {
        n += 1;
        void refreshMpPhoneStatus(true);
        if (n >= 5 && pollTimer != null) {
          window.clearInterval(pollTimer);
          pollTimer = null;
        }
      }, 800);
    }

    const onShow = () => {
      pollAfterReturn();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        pollAfterReturn();
      }
    };
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisibility);
      if (pollTimer != null) window.clearInterval(pollTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mpPhoneRequired, modal, customer?.id]);

  /** 未提交就离开留资弹窗：作废小程序取号，下次须重新授权 */
  useEffect(() => {
    const prev = prevModalRef.current;
    prevModalRef.current = modal;
    if (prev !== "lead" || modal === "lead" || !mpPhoneRequired) return;
    const submitted = leadSubmitOkRef.current;
    leadSubmitOkRef.current = false;
    if (submitted) return;
    setMpPhone("");
    void fetch("/api/mp/phone/discard", { method: "POST" }).catch(() => {});
  }, [modal, mpPhoneRequired]);

  async function sendSmsCode() {
    if (!customer) {
      setModal("auth");
      return;
    }
    if (smsSending || smsCooldown > 0) return;
    const phone = String(
      leadFormRef.current?.elements.namedItem("phone") instanceof HTMLInputElement
        ? (leadFormRef.current.elements.namedItem("phone") as HTMLInputElement)
            .value
        : "",
    ).trim();
    if (!/^1\d{10}$/.test(phone)) {
      showToast("请先填写正确的手机号码");
      return;
    }
    setSmsSending(true);
    try {
      const response = await fetch("/api/sms/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (data.code === "NEED_AUTH") {
          setModal("auth");
          return;
        }
        showToast(data.message || "验证码发送失败");
        return;
      }
      setSmsCooldown(
        typeof data.cooldownSec === "number" ? data.cooldownSec : 60,
      );
      showToast("验证码已发送", "info");
    } catch {
      showToast("网络异常，请稍后重试");
    } finally {
      setSmsSending(false);
    }
  }

  async function submitLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customer) {
      setModal("auth");
      return;
    }
    const form = new FormData(event.currentTarget);
    const smsCode = String(form.get("smsCode") || "").trim();
    const phone = String(form.get("phone") || "").trim();
    if (smsRequired && !smsCode) {
      showToast("请输入短信验证码");
      return;
    }
    if (mpPhoneRequired && !mpPhone) {
      showToast("请先通过微信授权手机号");
      return;
    }
    if (mpPhoneRequired && mpPhone && phone !== mpPhone) {
      showToast("请使用微信授权的手机号提交");
      return;
    }
    const response = await fetch("/api/lead", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.get("name"),
        phone,
        smsCode: smsRequired ? smsCode : undefined,
        intentLayout: String(form.get("intentLayout") || "").trim(),
        visitDate: String(form.get("visitDate") || "").trim(),
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      if (data.code === "NEED_AUTH") {
        setModal("auth");
        return;
      }
      showToast(data.message || "留资失败");
      return;
    }
    setCustomer((prev) =>
      prev
        ? { ...prev, hasLead: true, drawChance: data.drawChance }
        : prev,
    );
    leadSubmitOkRef.current = true;
    setMpPhone("");
    setModal(null);
    showToast("留资成功，已获得抽奖机会", "info");
  }

  async function draw() {
    if (!activity || drawing) return;
    if (shareLinkDisabled) {
      setModal("shareDisabled");
      return;
    }
    if (activity.status !== "RUNNING") {
      showToast(activityStatusMessage(activity.status));
      return;
    }
    if (!customer) {
      setModal("auth");
      return;
    }
    if (!customer.hasLead) {
      setModal("lead");
      return;
    }
    if (!customer.drawChance) {
      setModal("help");
      return;
    }

    setDrawing(true);

    let data: {
      message?: string;
      code?: string;
      drawChance?: number;
      result?: {
        id: string;
        prizeName: string;
        prizeLevel: string;
        imageUrl?: string | null;
        description?: string | null;
        isWin: boolean;
        redeemStatus: string;
        redeemCode: string;
      };
    } | null = null;
    let ok = false;

    try {
      const response = await fetch("/api/draw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareCode }),
      });
      data = await response.json();
      ok = response.ok;
    } catch {
      data = { message: "网络异常，请稍后重试" };
    }

    if (!ok || !data?.result) {
      setDrawing(false);
      if (data?.code === "NEED_AUTH") setModal("auth");
      else if (data?.code === "NEED_LEAD") setModal("lead");
      else if (data?.code === "NO_CHANCE") setModal("help");
      else if (data?.code === "SHARE_LINK_DISABLED") setModal("shareDisabled");
      else showToast(data?.message || "抽奖失败");
      return;
    }

    const result = data.result;
    const record: PrizeRecordClient = {
      id: result.id,
      prizeName: result.prizeName,
      prizeLevel: result.prizeLevel,
      imageUrl: result.imageUrl ?? null,
      description: result.description ?? null,
      isWin: result.isWin,
      redeemStatus: result.redeemStatus,
      createdAt: new Date().toISOString(),
      redeemCode: result.redeemCode,
    };
    setLastDraw(record);
    setCustomer((prev) =>
      prev
        ? {
            ...prev,
            drawChance: data.drawChance ?? prev.drawChance,
            prizes: [record, ...prev.prizes],
          }
        : prev,
    );
    // 抽奖成功后先播礼盒动画，动画结束再展示具体结果
    setGiftAnimating(true);
  }

  function handleGiftAnimationComplete() {
    setGiftAnimating(false);
    setDrawing(false);
    setModal("drawResult");
  }

  async function copyRedeemCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      showToast("核销码已复制", "info");
    } catch {
      showToast(`核销码：${code}`, "info");
    }
  }

  useEffect(() => {
    if (!toast) return;
    const el = toastRef.current;
    // dialog.showModal() 在浏览器顶层；Toast 用 Popover 进入顶层，避免被留资等弹窗挡住
    try {
      el?.showPopover?.();
    } catch {
      // 不支持 Popover 时仍依赖 CSS z-index 兜底
    }
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => {
      window.clearTimeout(timer);
      try {
        el?.hidePopover?.();
      } catch {
        // ignore
      }
    };
  }, [toast]);

  useEffect(() => {
    if (!shareCopied) return;
    const timer = window.setTimeout(() => setShareCopied(false), 2400);
    return () => window.clearTimeout(timer);
  }, [shareCopied]);

  // G.4：客户身份就绪后开始统计板块停留
  useStayTracking(Boolean(customer));

  // C.2.1：助力链接带邀请人 id 与顾问分享码
  const shareUrl = useMemo(() => {
    if (!customer || typeof window === "undefined") return "";
    const query = new URLSearchParams({ i: customer.id });
    const code = activity?.consultant?.shareCode;
    if (code) query.set("c", code);
    return `${window.location.origin}/?${query.toString()}`;
  }, [customer, activity?.consultant?.shareCode]);

  async function copyShareLink() {
    if (!customer) {
      setModal("auth");
      return;
    }
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      showToast("助力链接已复制，发给好友即可", "info");
    } catch {
      showToast(`复制失败，请长按选择：${shareUrl}`);
    }
  }

  /** C.6.1 客户手机现场核销：由工作人员输入核销密码 */
  async function submitRedeem(code: string) {
    if (!redeemPassword.trim()) {
      setRedeemError("请输入核销密码");
      return;
    }
    setRedeemBusy(true);
    setRedeemError("");
    try {
      const response = await fetch("/api/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ redeemCode: code, password: redeemPassword }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setRedeemError(data.message || "核销失败");
        return;
      }
      const nextStatus = data.redeemStatus || "REDEEMED";
      setCustomer((prev) =>
        prev
          ? {
              ...prev,
              prizes: prev.prizes.map((item) =>
                item.redeemCode === code
                  ? { ...item, redeemStatus: nextStatus }
                  : item,
              ),
            }
          : prev,
      );
      setLastDraw((prev) =>
        prev && prev.redeemCode === code
          ? { ...prev, redeemStatus: nextStatus }
          : prev,
      );
      setRedeemTarget(null);
      setRedeemPassword("");
      showToast("核销成功，请向工作人员领取礼品", "info");
    } catch {
      setRedeemError("网络异常，请稍后重试");
    } finally {
      setRedeemBusy(false);
    }
  }

  /** 统一奖品卡片：图片 + 名称 + 去核销；展开后显示二维码与核销码 */
  function renderPrizeItem(item: PrizeRecordClient, isResult = false) {
    const canRedeem = item.isWin && item.redeemStatus === "PENDING";
    const expanded = qrOpenCode === item.redeemCode;
    return (
      <li key={item.id} className={isResult ? "is-latest" : undefined}>
        <div className="prize-line">
          <div className="prize-brief">
            {item.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="prize-thumb"
                src={item.imageUrl}
                alt={item.prizeName}
              />
            ) : (
              <span className="prize-thumb prize-thumb-fallback">
                {item.prizeName.slice(0, 1)}
              </span>
            )}
            <div className="prize-brief-text">
              <strong>
                {isResult ? `${item.prizeLevel} · ${item.prizeName}` : item.prizeName}
              </strong>
              {isResult ? (
                <span className="prize-state">
                  {item.isWin
                    ? REDEEM_LABELS[item.redeemStatus] || item.redeemStatus
                    : "未中奖"}
                </span>
              ) : null}
              {item.prizeDeleted ? (
                <span className="prize-deleted-tip">
                  该奖品已删除，具体细节请联系活动举办方
                </span>
              ) : null}
            </div>
          </div>
          {canRedeem ? (
            <button
              type="button"
              className="prize-go"
              aria-expanded={expanded}
              onClick={() => {
                setQrOpenCode(expanded ? null : item.redeemCode);
                setRedeemTarget(null);
                setRedeemPassword("");
                setRedeemError("");
              }}
            >
              {expanded ? "收起" : "去核销"}
            </button>
          ) : null}
        </div>
        {canRedeem && expanded ? (
          <div className="redeem-detail">
            <RedeemQrCard code={item.redeemCode} open>
              <div className="redeem-code">
                <b>{item.redeemCode}</b>
                <button type="button" onClick={() => copyRedeemCode(item.redeemCode)}>
                  复制
                </button>
              </div>
            </RedeemQrCard>
            {redeemTarget === item.redeemCode ? (
              <form
                className="redeem-inline"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitRedeem(item.redeemCode);
                }}
              >
                <input
                  value={redeemPassword}
                  onChange={(event) => setRedeemPassword(event.target.value)}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={12}
                  placeholder="工作人员输入核销密码"
                  aria-label="核销密码"
                />
                <button type="submit" disabled={redeemBusy}>
                  {redeemBusy ? "核销中…" : "确认核销"}
                </button>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => {
                    setRedeemTarget(null);
                    setRedeemError("");
                  }}
                >
                  取消
                </button>
                {redeemError ? <em className="error-text">{redeemError}</em> : null}
              </form>
            ) : (
              <button
                type="button"
                className="redeem-staff-link"
                onClick={() => {
                  setRedeemTarget(item.redeemCode);
                  setRedeemPassword("");
                  setRedeemError("");
                }}
              >
                工作人员现场核销
              </button>
            )}
          </div>
        ) : null}
        {!item.isWin && isResult ? (
          <p className="redeem-tip">未中奖也可邀请好友助力，再得抽奖机会。</p>
        ) : null}
      </li>
    );
  }

  if (loading) {
    return <main className="activity-page loading-page">活动加载中…</main>;
  }

  if (!activity) {
    return (
      <main className="activity-page loading-page">
        {toast?.text || "活动未配置"}
      </main>
    );
  }

  const consultant = activity.consultant;
  const firstPrize = activity.prizes[0];
  const otherPrizes = activity.prizes.slice(1);
  const tel = `tel:${activity.phone.replace(/-/g, "")}`;
  const mapLinks = (activity.mapLinks || []).filter(
    (item) => item.name.trim() && safeHttpUrl(item.url),
  );
  const externalUrl = safeHttpUrl(activity.externalUrl);
  const logoUrl = safeMediaUrl(activity.logoUrl) || "/activity/logo-future.webp";
  const logoSubUrl =
    safeMediaUrl(activity.logoSubUrl) || "/activity/logo-fumei-big.webp";
  const wheelUrl =
    safeMediaUrl(activity.wheelImageUrl) || "/activity/大圆盘2.webp";
  const posterUrl = safeMediaUrl(activity.posterUrl) || "/activity/kv-popup.webp";
  const backgroundUrl = safeMediaUrl(activity.backgroundUrl);
  const shareTitle =
    activity.shareTitle ||
    activity.title.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  // 封面统一用 WebP（public 下已不保留 jpg/png 原图）
  const shareCover =
    safeMediaUrl(activity.shareCoverUrl) ||
    safeMediaUrl(activity.posterUrl) ||
    "/activity/kv-popup.webp";
  // 公告放大成主标题后，副标题若与文字公告文案重复就隐藏，避免同一句话出现两次
  const subtitleText = activity.subtitle
    ? activity.subtitle.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()
    : "";
  const showSubtitle =
    Boolean(subtitleText) &&
    !activity.notices.some(
      (item) =>
        item.source === "TEXT" &&
        item.content.replace(/\s+/g, " ").trim() === subtitleText,
    );

  return (
    // 内容区域
    <main className="activity-page">
      {inWechat && activity ? (
        <WechatShare
          enabled
          openTags={mpPhoneRequired}
          link={shareUrl}
          title={shareTitle}
          desc={activity.shareDesc || "参与线上抽奖，丰厚惊喜好礼等你来解锁"}
          cover={shareCover}
        />
      ) : null}
      {/* 背景图片 */}
      <div
        className="page-background"
        style={
          backgroundUrl
            ? { backgroundImage: `url('${backgroundUrl}')` }
            : undefined
        }
        aria-hidden="true"
      />
      {/* 顶部区域：存放 logo，功能按钮 */}
      <header className="page-top">
        <div className="brand-area">
          <div className="logo-line">
            <img src={logoUrl} alt="未来社区" />
            <img src={logoSubUrl} alt="博富·福美城" />
          </div>
          <div className="action-line">
            <button type="button" onClick={() => requireAuth("prizes")}>
              我的奖品
            </button>
            <button type="button" onClick={() => setModal("rules")}>
              规则详情
            </button>
          </div>
        </div>
      </header>
      {/* 内容滚动区域 */}
      <div className="page-scroll">
      <section className="main-content" aria-labelledby="activity-title">
        {/* 活动公告：主视觉大字/图片轮播 */}
        {activity.notices.length > 0 && (
          <div className="notice" aria-live="polite">
            {(() => {
              const current = activity.notices[notice];
              if (!current) return null;
              if (current.source === "IMAGE" && current.imageUrl) {
                return (
                  <img
                    key={current.id}
                    className="notice-image"
                    src={safeMediaUrl(current.imageUrl) || current.imageUrl}
                    alt={current.content || "活动公告"}
                  />
                );
              }
              return (
                <p className="notice-text" key={current.id}>
                  {current.content}
                </p>
              );
            })()}
            <div className="notice-dots">
              {activity.notices.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`公告 ${index + 1}`}
                  aria-current={index === notice ? "true" : undefined}
                  onClick={() => setNotice(index)}
                />
              ))}
            </div>
          </div>
        )}
        {/* 活动标题 */}
        <div className="activity-title">
          {/* 活动时间：文字或自定义图片 */}
          {activity.status !== "ENDED" &&
            (activity.timeDisplaySource === "IMAGE" &&
            activity.timeDisplayImageUrl ? (
              <img
                className="activity-time-image"
                src={
                  safeMediaUrl(activity.timeDisplayImageUrl) ||
                  activity.timeDisplayImageUrl
                }
                alt={activity.timeDisplayText?.trim() || "活动时间"}
              />
            ) : (
              <small className="activity-time">
                {activity.timeDisplayText?.trim() ? (
                  <span className="activity-time-custom">
                    {activity.timeDisplayText}
                  </span>
                ) : (
                  <>
                    <span>{formatDateTime(activity.startAt)}</span>
                    <span>至</span>
                    <span>{formatDateTime(activity.endAt)}</span>
                  </>
                )}
              </small>
            ))}
          {/* 活动状态 */}
          {activity.status !== "RUNNING" && (
            <em className="status-tip">
              {activityStatusMessage(activity.status)}
            </em>
          )}
        </div>
        {/* 抽奖区域 */}
        <div className="draw-area" id="draw-area" data-stay="draw">
          <button
            className="image-draw"
            type="button"
            onClick={draw}
            aria-label="点击转盘抽奖"
            aria-busy={drawing}
            disabled={
              drawing ||
              shareLinkDisabled ||
              activity.status !== "RUNNING"
            }
          >
            <span className="wheel-stage">
              <span className="wheel-pointer" aria-hidden="true" />
              <span className="wheel-plate">
                {/* 转盘图片 */}
                <img src={wheelUrl} alt="点击转盘抽奖" />
              </span>
              {/* 固定文案，叠在转盘约 25° 方位 */}
              <span className="draw-hint" aria-hidden="true">
                点击抽奖
              </span>
            </span>
          </button>
          {/* 抽奖信息 */}
          <div className="draw-info">
            {shareLinkDisabled ? (
              <strong>当前销售链接已停用，无法抽奖</strong>
            ) : activity.status === "RUNNING" ? (
              <strong>当前剩余抽奖次数：{customer?.drawChance ?? 0} 次</strong>
            ) : (
              <strong>{activityStatusMessage(activity.status)}</strong>
            )}
            <button
              type="button"
              onClick={() =>
                setModal(shareLinkDisabled ? "shareDisabled" : "help")
              }
            >
              {shareLinkDisabled
                ? "查看链接提示"
                : "邀请好友助力，再得抽奖机会"}
            </button>
          </div>
        </div>

      </section>

      <div className="card-stack">
        <section className="content-card rich-rule" data-stay="rules">
          <h2>活动规则</h2>
          <div
            style={activity.rulesColor ? { color: activity.rulesColor } : undefined}
            dangerouslySetInnerHTML={{
              __html:
                activity.rulesHtml ||
                "<p>完成留资即可获得首次抽奖机会，邀请好友完成有效留资可增加抽奖次数。</p>",
            }}
          />
          <button type="button" onClick={() => setModal("rules")}>
            查看详细规则 →
          </button>
        </section>

        {consultant && (
          <section className="content-card consultant-card" aria-label="销售顾问">
            <div className="consultant-avatar">
              {consultant.avatarUrl ? (
                <img
                  src={safeMediaUrl(consultant.avatarUrl) || ""}
                  alt={consultant.name}
                />
              ) : (
                consultant.name.slice(0, 1)
              )}
            </div>
            <div className="consultant-text">
              <strong>
                {consultant.title} · {consultant.name}
              </strong>
              <a href={`tel:${consultant.phone.replace(/-/g, "")}`}>
                {consultant.phone}
              </a>
              <p>{consultant.intro}</p>
            </div>
            <div className="qr-box">
              {consultant.qrcodeUrl ? (
                <img
                  src={safeMediaUrl(consultant.qrcodeUrl) || ""}
                  alt="顾问二维码"
                />
              ) : (
                <>
                  顾问
                  <br />
                  二维码
                </>
              )}
            </div>
          </section>
        )}

        <section className="content-card prize-section" aria-labelledby="prizes-title" data-stay="prizes">
          <div className="section-heading">
            <h2>奖品展示</h2>
            <h5
              style={{
                margin: "0 0 18px",
                color: "var(--muted)",
                fontSize: 13,
                fontWeight: 400,
                lineHeight: 1.4,
              }}
            >
              奖品示意，以实际为准
            </h5>
          </div>
          {!activity.prizes.length && (
            <p className="prize-empty">当前暂无奖品，请联系活动举办方</p>
          )}
          {firstPrize && (
            <article className="first-prize">
              <img
                src={safeMediaUrl(firstPrize.imageUrl) || "/activity/prize-1.webp"}
                alt={firstPrize.name}
              />
              <div>
                <h2 className="prize-level">{firstPrize.level}</h2>
                <h3>{firstPrize.name}</h3>
              </div>
            </article>
          )}
          <div className="other-prizes">
            {otherPrizes.map((prize) => (
              <article key={prize.id}>
                <img
                  src={safeMediaUrl(prize.imageUrl) || "/activity/prize-2.webp"}
                  alt={prize.name}
                />
                <h2 className="prize-level">{prize.level}</h2>
                <h3>{prize.name}</h3>
              </article>
            ))}
          </div>
        </section>

        <section className="content-card contact-row">
          <a href={tel}>
            <span>☎</span>
            <div>
              <small>咨询热线</small>
              <strong>{activity.phone}</strong>
              <em>点击拨打</em>
            </div>
          </a>
          {/* 0 条静态；1 条直跳；≥2 条弹窗选择 */}
          {mapLinks.length === 0 ? (
            <div className="contact-static">
              <span>⌖</span>
              <div>
                <small>领奖地址</small>
                <strong>{activity.address}</strong>
                <em>导航请咨询专属顾问</em>
              </div>
            </div>
          ) : mapLinks.length === 1 ? (
            <a href={mapLinks[0].url} target="_blank" rel="noreferrer">
              <span>⌖</span>
              <div>
                <small>领奖地址</small>
                <strong>{activity.address}</strong>
                <em>{mapLinks[0].name}</em>
              </div>
            </a>
          ) : (
            <button
              type="button"
              className="contact-map-trigger"
              onClick={() => setModal("maps")}
            >
              <span>⌖</span>
              <div>
                <small>领奖地址</small>
                <strong>{activity.address}</strong>
                <em>选择地图导航</em>
              </div>
            </button>
          )}
        </section>

        {/* C.6.2 线上售楼部：后台配置了合法外链才出现 */}
        {externalUrl && (
          <section className="content-card online-entry">
            <a href={externalUrl} target="_blank" rel="noreferrer">
              进入线上售楼部 →
            </a>
          </section>
        )}

        {/* C.6.4 亮点区：优惠 / 区位 / 户型 */}
        {activity.highlightAssets.length > 0 && (
          <section
            className="content-card highlight-section"
            aria-labelledby="highlight-title"
          >
            <div className="section-heading">
              <h2>项目亮点</h2>
              <h3 id="highlight-title">为什么选择福美城</h3>
            </div>
            <div className="highlight-list">
              {activity.highlightAssets.map((asset) => (
                <article key={asset.id}>
                  {asset.imageUrl ? (
                    <button
                      type="button"
                      className="media-thumb"
                      title="点击放大预览"
                      onClick={() =>
                        setImagePreview({
                          src: safeMediaUrl(asset.imageUrl) || "",
                          title: asset.title || "项目亮点",
                        })
                      }
                    >
                      <img
                        src={safeMediaUrl(asset.imageUrl) || ""}
                        alt={asset.title || "项目亮点"}
                        loading="lazy"
                      />
                    </button>
                  ) : null}
                  <div>
                    <strong>{asset.title}</strong>
                    <p>{asset.subtitle}</p>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        <section className="content-card property-section" aria-labelledby="property-title" data-stay="property">
          <div className="section-heading">
            <h2>楼盘社区</h2>
            <h3 id="property-title">城芯生活，住进福美</h3>
          </div>
          {activity.propertyAssets.map((asset, index) => (
            <article
              className={`property-card ${index % 2 ? "text-right" : ""}`}
              key={asset.id}
            >
              <button
                type="button"
                className="media-thumb property-thumb"
                title="点击放大预览"
                onClick={() =>
                  setImagePreview({
                    src: safeMediaUrl(asset.imageUrl) || "",
                    title: asset.title || "楼盘图片",
                  })
                }
              >
                <img
                  src={safeMediaUrl(asset.imageUrl) || ""}
                  alt={asset.title || "楼盘图片"}
                  loading="lazy"
                />
              </button>
              <div>
                <strong>{asset.title}</strong>
                <p>{asset.subtitle}</p>
              </div>
            </article>
          ))}
        </section>

        <section
          className="content-card stats-row"
          style={{
            background: "transparent",
            border: "none",
            boxShadow: "none",
            marginBottom: 12,
          }}
        >
          <strong>
            曝光量 <b>{activity.exposureCount.toLocaleString()}</b>
          </strong>
          <strong>
            参与量 <b>{activity.participateCount.toLocaleString()}</b>
          </strong>
        </section>
      </div>
      </div>

      <div className="page-bottom">
        <div className="dock-waves" aria-hidden="true" />
        <div className="bottom-dock">
          {consultant && (
            <button
              className="consultant-dock"
              type="button"
              onClick={() => setModal("consultant")}
            >
              <div className="consultant-avatar small">
                {consultant.avatarUrl ? (
                  <img src={safeMediaUrl(consultant.avatarUrl) || ""} alt="" />
                ) : (
                  consultant.name.slice(0, 1)
                )}
              </div>
              <div>
                <strong>{consultant.name}</strong>
                <span>{consultant.phone}</span>
              </div>
              <p>{consultant.intro}</p>
            </button>
          )}
          <button
            className="consult-float"
            type="button"
            onClick={() => setModal("consultant")}
          >
            <span>立即咨询</span>
            <b>☎</b>
          </button>
        </div>
      </div>

      {giftAnimating && (
        <GiftDrawAnimation
          open
          onComplete={handleGiftAnimationComplete}
        />
      )}

      {poster && (
        <dialog
          ref={posterRef}
          className="poster-dialog"
          aria-label="活动海报"
          onClose={() => setPoster(false)}
          onClick={(event) => {
            if (event.target === posterRef.current) {
              setPoster(false);
            }
          }}
        >
          <div className="poster-panel">
            <div className="poster-media">
              {/* <button
                type="button"
                className="modal-close"
                aria-label="关闭活动海报"
                onClick={() => setPoster(false)}
              >
                ×
              </button> */}
              <img src={posterUrl} alt="博富·福美城活动海报" />
            </div>
            <small>海报将在 {posterSeconds} 秒后自动关闭</small>
          </div>
        </dialog>
      )}

      {modal && (
        <dialog
          ref={dialogRef}
          className="modal-dialog"
          aria-labelledby="modal-title"
          onClose={() => setModal(null)}
          onClick={(event) => {
            if (event.target === dialogRef.current) setModal(null);
          }}
        >
          <div className="modal-panel">
            <button
              className="modal-close"
              type="button"
              onClick={() => setModal(null)}
              aria-label="关闭弹窗"
            >
              ×
            </button>
            <div className="modal-scroll">

            {modal === "shareDisabled" && (
              <>
                <span>链接提示</span>
                <h2 id="modal-title">销售链接不可用</h2>
                <p>当前销售链接已停用，请访问新销售抽奖活动</p>
                <button
                  className="submit-button"
                  type="button"
                  onClick={() => setModal(null)}
                >
                  我知道了
                </button>
              </>
            )}

            {modal === "auth" && (
              <>
                <span>微信授权</span>
                <h2 id="modal-title">授权后即可抽奖</h2>
                <p>
                  {authErrorReason
                    ? AUTH_ERROR_TEXT[authErrorReason] || AUTH_ERROR_TEXT.unknown
                    : authRequired
                      ? "抽奖与留资需要微信身份，用于记录次数与中奖信息。关闭后仍可浏览活动与楼盘内容。"
                      : "请先完成微信授权后再参与抽奖。"}
                </p>
                {inWechat || !authRequired ? (
                  <a className="submit-button" href={wechatAuthHref()}>
                    {authErrorReason ? "重新授权" : "微信授权"}
                  </a>
                ) : (
                  <p className="auth-hint">
                    当前不在微信内，请从公众号菜单或微信扫码打开本页面后再授权。
                  </p>
                )}
                <button
                  className="ghost-button"
                  type="button"
                  onClick={() => setModal(null)}
                >
                  先逛逛
                </button>
              </>
            )}

            {modal === "lead" && (
              <>
                <span>客户留资</span>
                <h2 id="modal-title">留下信息，开启好运</h2>
                <form ref={leadFormRef} onSubmit={submitLead}>
                  <label>
                    客户姓名
                    <input name="name" required placeholder="请输入姓名" />
                  </label>
                  <label>
                    手机号码
                    {mpPhoneRequired ? (
                      <input
                        name="phone"
                        required
                        type="tel"
                        inputMode="numeric"
                        pattern="1[0-9]{10}"
                        placeholder="请先微信授权手机号"
                        value={mpPhone}
                        readOnly
                      />
                    ) : (
                      <input
                        name="phone"
                        required
                        type="tel"
                        inputMode="numeric"
                        pattern="1[0-9]{10}"
                        placeholder="请输入手机号码"
                      />
                    )}
                  </label>
                  {mpPhoneRequired && (
                    <div className="mp-phone-auth">
                      <MpPhoneLaunch
                        enabled={modal === "lead"}
                        inWechat={inWechat}
                        onNeedAuth={() => setModal("auth")}
                        onError={(message) => showToast(message)}
                      />
                    </div>
                  )}
                  {smsRequired && (
                    <label>
                      短信验证码
                      <div className="sms-code-row">
                        <input
                          name="smsCode"
                          required
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]{4,8}"
                          maxLength={8}
                          autoComplete="one-time-code"
                          placeholder="请输入验证码"
                        />
                        <button
                          className="sms-send-button"
                          type="button"
                          disabled={smsSending || smsCooldown > 0}
                          onClick={() => void sendSmsCode()}
                        >
                          {smsCooldown > 0
                            ? `${smsCooldown}s`
                            : smsSending
                              ? "发送中"
                              : "获取验证码"}
                        </button>
                      </div>
                    </label>
                  )}
                  <label>
                    是否有购房需求
                    <select name="intentLayout" required defaultValue="">
                      <option value="" disabled>
                        请选择
                      </option>
                      <option value="是">是</option>
                      <option value="否">否</option>
                    </select>
                  </label>
                  <label>
                    预计到访看房日期
                    <input name="visitDate" type="date" required />
                  </label>
                  <button className="submit-button" type="submit">
                    提交并获得抽奖机会
                  </button>
                </form>
              </>
            )}

            {modal === "help" && (
              <>
                <span>好友助力</span>
                <h2 id="modal-title">邀请好友，再得抽奖机会</h2>
                <p>
                  分享活动给好友，好友完成有效留资后，你可增加{" "}
                  {activity.assistChance} 次抽奖机会，单人最多增加{" "}
                  {activity.assistMaxExtra} 次。
                </p>
                {customer ? (
                  <>
                    <p className="assist-progress">
                      已获得 <b>{customer.assistGained}</b> /{" "}
                      {activity.assistMaxExtra} 次助力
                    </p>
                    <div className="share-link">
                      <input readOnly value={shareUrl} aria-label="助力链接" />
                      <button type="button" onClick={copyShareLink}>
                        {shareCopied ? "已复制" : "复制链接"}
                      </button>
                    </div>
                    <p className="assist-hint">
                      好友通过此链接进入并完成留资，次数自动到账；重新进入本页即可看到最新次数。
                    </p>
                  </>
                ) : (
                  <p className="assist-hint">完成微信授权后可生成专属助力链接。</p>
                )}
                <button
                  className="submit-button"
                  type="button"
                  onClick={() => (customer ? setModal(null) : setModal("auth"))}
                >
                  {customer ? "我知道了" : "去授权"}
                </button>
              </>
            )}

            {modal === "maps" && (
              <>
                <span>领奖地址</span>
                <h2 id="modal-title">选择地图导航</h2>
                <p>{activity.address}</p>
                <div className="map-link-list">
                  {mapLinks.map((item) => (
                    <a
                      key={`${item.name}-${item.url}`}
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {item.name}
                    </a>
                  ))}
                </div>
                <button
                  className="submit-button"
                  type="button"
                  onClick={() => setModal(null)}
                >
                  关闭
                </button>
              </>
            )}

            {modal === "rules" && (
              <>
                <span>详细规则</span>
                {/* <h2
                  id="modal-title"
                  dangerouslySetInnerHTML={{ __html: activity.title }}
                /> */}
                {activity.rulesDetailHtml ? (
                  <div
                    className="rules-rich rules-rich-modal"
                    style={
                      activity.rulesColor
                        ? { color: activity.rulesColor }
                        : undefined
                    }
                    dangerouslySetInnerHTML={{ __html: activity.rulesDetailHtml }}
                  />
                ) : (
                  <ol>
                    <li>
                      每位客户首次进入并完成留资后免费抽奖{" "}
                      {activity.firstDrawChance} 次。
                    </li>
                    <li>
                      每邀请 1 位好友完成有效留资，增加{" "}
                      {activity.assistChance} 次机会，最多{" "}
                      {activity.assistMaxExtra} 次。
                    </li>
                    {activity.dailyDrawLimit > 0 && (
                      <li>
                        每位客户每日最多抽奖 {activity.dailyDrawLimit} 次。
                      </li>
                    )}
                    {activity.totalDrawLimit > 0 && (
                      <li>
                        活动期间每位客户最多抽奖 {activity.totalDrawLimit}{" "}
                        次。
                      </li>
                    )}
                    <li>礼品数量有限，先到先得，领完即止。</li>
                    <li>
                      领取截止至{" "}
                      {new Date(activity.redeemDeadline).toLocaleDateString(
                        "zh-CN",
                      )}
                      ，逾期视为自动放弃。
                    </li>
                    <li>
                      领奖地址：{activity.address}
                      ，到店后由工作人员现场核销。
                    </li>
                  </ol>
                )}
              </>
            )}

            {modal === "drawResult" && lastDraw && (
              <>
                <h2 id="modal-title">抽奖结果</h2>
                <ul className="prize-list">
                  {renderPrizeItem(lastDraw, true)}
                </ul>
                <p className="prize-description">
                  {lastDraw.prizeDeleted
                    ? "该奖品已删除，具体细节请联系活动举办方"
                    : lastDraw.description?.trim() || ""}
                </p>
                <p className="redeem-tip">到访请出示二维码或核销码，现场核销后失效</p>
                <button
                  type="button"
                  className="submit-button"
                  onClick={openPrizes}
                >
                  查看我的奖品
                </button>
              </>
            )}

            {modal === "prizes" && (
              <>
                <span>我的奖品</span>
                {/* <h2 id="modal-title">
                  {prizeRecords[0]?.prizeName || "暂时还没有中奖记录"}
                </h2> */}
                <div className="prize-tabs" role="tablist" aria-label="奖品状态">
                  {prizeTabs.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={prizeTab === tab.key}
                      className={prizeTab === tab.key ? "is-active" : undefined}
                      onClick={() => {
                        setPrizeTab(tab.key);
                        setRedeemTarget(null);
                        setRedeemError("");
                        setQrOpenCode(null);
                      }}
                    >
                      {tab.label}
                      <small>{countPrizeTab(tab.key)}</small>
                    </button>
                  ))}
                </div>
                {visiblePrizes.length ? (
                  <ul className="prize-list">
                    {visiblePrizes.map((item) => renderPrizeItem(item))}
                  </ul>
                ) : (
                  <p className="prize-empty">该状态下暂无奖品记录。</p>
                )}
                <p className="prize-collect-tip">
                  请于 {new Date(activity.redeemDeadline).toLocaleDateString("zh-CN")}{" "}
                  前到 {activity.address} 现场领取。
                </p>
                <p className="redeem-tip">到访请出示二维码或核销码，现场核销后失效</p>
              </>
            )}

            {modal === "consultant" && consultant && (
              <>
                <span>专属顾问</span>
                <h2 id="modal-title">{consultant.name}</h2>
                <div className="consultant-modal">
                  <div className="consultant-avatar large">
                    {consultant.avatarUrl ? (
                      <img
                        src={safeMediaUrl(consultant.avatarUrl) || ""}
                        alt=""
                      />
                    ) : (
                      consultant.name.slice(0, 1)
                    )}
                  </div>
                  <p>{consultant.message || consultant.intro}</p>
                  <strong>{consultant.phone}</strong>
                  <a
                    href={`tel:${consultant.phone.replace(/-/g, "")}`}
                    style={{
                      display: "block",
                      width: "50%",
                      margin: "14px auto 0",
                      padding: 12,
                      border: 0,
                      borderRadius: 20,
                      color: "white",
                      background: "var(--red)",
                      textAlign: "center",
                      textDecoration: "none",
                      fontWeight: 800,
                    }}
                  >
                    拨打电话
                  </a>
                  <div className="qr-box large">
                    {consultant.qrcodeUrl ? (
                      <img
                        src={safeMediaUrl(consultant.qrcodeUrl) || ""}
                        alt="顾问微信二维码"
                      />
                    ) : (
                      "顾问微信二维码"
                    )}
                  </div>
                  <small>长按识别二维码，添加专属顾问微信</small>
                </div>
              </>
            )}
            </div>
          </div>
        </dialog>
      )}

      {imagePreview && (
        <dialog
          ref={previewRef}
          className="modal-dialog"
          aria-label={imagePreview.title}
          onClose={() => setImagePreview(null)}
          onClick={(event) => {
            if (event.target === previewRef.current) setImagePreview(null);
          }}
        >
          <div className="modal-panel media-preview-panel">
            <button
              className="modal-close"
              type="button"
              onClick={() => setImagePreview(null)}
              aria-label="关闭预览"
            >
              ×
            </button>
            <span>图片预览</span>
            <h2 id="preview-title">{imagePreview.title}</h2>
            <img src={imagePreview.src} alt={imagePreview.title} />
          </div>
        </dialog>
      )}

      {toast && (
        <aside
          ref={toastRef}
          popover="manual"
          className={`toast-drawer toast-${toast.type}`}
          role="status"
          aria-live="polite"
        >
          <span>{toast.text}</span>
          <button type="button" aria-label="关闭提示" onClick={() => setToast(null)}>
            ×
          </button>
        </aside>
      )}
    </main>
  );
}
