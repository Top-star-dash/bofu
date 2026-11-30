"use client";

import { useEffect, useState } from "react";
import AdminToast from "./AdminToast";

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("图片加载失败"));
    image.src = src;
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/** 按最大宽度收缩字号，返回最终字号 */
function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  weight: string,
  family: string,
) {
  let size = startSize;
  while (size > 12) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}

const FONT_FAMILY =
  '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Hiragino Sans GB", sans-serif';

/**
 * 顾问推广海报：活动海报底图 + 底部顾问姓名与推广二维码，客户端 Canvas 合成。
 */
export default function ConsultantPoster({
  name,
  subtitle,
  shareCode,
  posterUrl,
  qrSrc,
  link,
  onClose,
}: {
  name: string;
  subtitle: string;
  shareCode: string;
  posterUrl: string;
  qrSrc: string;
  link: string;
  onClose: () => void;
}) {
  const [dataUrl, setDataUrl] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function build() {
      if (!posterUrl) {
        throw new Error("未配置活动海报底图");
      }
      const [poster, qr] = await Promise.all([
        loadImage(posterUrl),
        loadImage(qrSrc),
      ]);
      if (cancelled) return;

      const width = poster.naturalWidth || 750;
      const height = poster.naturalHeight || 1334;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("当前浏览器不支持海报生成");

      ctx.drawImage(poster, 0, 0, width, height);

      const footerH = Math.max(Math.round(height * 0.17), Math.round(width * 0.24));
      const footerTop = height - footerH;
      const pad = Math.round(width * 0.05);
      const qrBox = Math.round(Math.min(width * 0.24, footerH * 0.78));
      const qrPad = Math.max(6, Math.round(qrBox * 0.07));
      const qrX = width - pad - qrBox;
      const qrY = footerTop + (footerH - qrBox) / 2;

      // 底部渐隐白条，避免直接压住底图
      const fadeTop = footerTop - footerH * 0.6;
      const gradient = ctx.createLinearGradient(0, fadeTop, 0, footerTop + footerH * 0.45);
      gradient.addColorStop(0, "rgba(255,250,245,0)");
      gradient.addColorStop(0.45, "rgba(255,250,245,0.82)");
      gradient.addColorStop(0.75, "rgba(255,250,245,0.97)");
      gradient.addColorStop(1, "rgba(255,250,245,1)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, fadeTop, width, height - fadeTop);

      // 二维码白卡
      ctx.save();
      ctx.shadowColor = "rgba(70,35,12,0.16)";
      ctx.shadowBlur = Math.round(width * 0.016);
      ctx.shadowOffsetY = Math.round(width * 0.006);
      ctx.fillStyle = "#ffffff";
      roundRect(ctx, qrX, qrY, qrBox, qrBox, Math.round(qrBox * 0.1));
      ctx.fill();
      ctx.restore();
      ctx.drawImage(qr, qrX + qrPad, qrY + qrPad, qrBox - qrPad * 2, qrBox - qrPad * 2);

      // 左侧文案
      const textLeft = pad;
      const textMaxWidth = qrX - pad * 0.7 - textLeft;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";

      const nameSize = fitFont(
        ctx,
        name,
        textMaxWidth,
        Math.round(width * 0.058),
        "800",
        FONT_FAMILY,
      );
      ctx.fillStyle = "#2a1508";
      ctx.font = `800 ${nameSize}px ${FONT_FAMILY}`;
      const nameY = subtitle ? footerTop + footerH * 0.37 : footerTop + footerH * 0.4;
      ctx.fillText(name, textLeft, nameY, textMaxWidth);

      if (subtitle) {
        const subSize = fitFont(
          ctx,
          subtitle,
          textMaxWidth,
          Math.round(width * 0.032),
          "500",
          FONT_FAMILY,
        );
        ctx.fillStyle = "#8a6c5b";
        ctx.font = `500 ${subSize}px ${FONT_FAMILY}`;
        ctx.fillText(subtitle, textLeft, nameY + footerH * 0.22, textMaxWidth);
      }

      const tipSize = Math.round(width * 0.03);
      ctx.fillStyle = "#b83224";
      ctx.font = `700 ${tipSize}px ${FONT_FAMILY}`;
      ctx.fillText(
        "长按识别二维码 · 参与抽奖",
        textLeft,
        nameY + footerH * (subtitle ? 0.42 : 0.3),
        textMaxWidth,
      );

      if (!cancelled) {
        setDataUrl(canvas.toDataURL("image/png"));
        setMessage("推广海报生成成功");
      }
    }

    build().catch((err: unknown) => {
      if (!cancelled) {
        setError(err instanceof Error ? err.message : "海报生成失败");
      }
    });

    return () => {
      cancelled = true;
    };
  }, [name, posterUrl, qrSrc, subtitle]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setMessage("推广链接已复制");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(link);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2a150ccc] p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <AdminToast
          message={error || message}
          type={error ? "error" : "success"}
          onClose={() => {
            setError("");
            setMessage("");
          }}
        />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="m-0 text-[15px] font-bold text-[#3a2418]">推广海报</h3>
            <p className="m-0 mt-1 text-[12px] text-[#8a6c5b]">
              {name} · 分享码 {shareCode}
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#fff2df] text-[16px] leading-none text-[#8f281f] hover:bg-[#ffe6b8]"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="mt-4 flex justify-center">
          {dataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={dataUrl}
              alt={`${name} 的推广海报`}
              className="max-h-[58vh] w-auto rounded-xl border border-[#f0e2d2] bg-[#fffaf5] object-contain"
            />
          ) : (
            <p className="m-0 px-4 py-16 text-center text-[12px] text-[#8a6c5b]">
              海报生成中…
            </p>
          )}
        </div>

        <p className="mt-3 break-all text-center text-[12px] text-[#8a6c5b]">
          {link}
        </p>

        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {dataUrl ? (
            <a
              className="admin-btn"
              href={dataUrl}
              download={`推广海报-${name || shareCode}.png`}
              onClick={() => setMessage("海报下载已开始")}
            >
              下载海报
            </a>
          ) : null}
          <button
            type="button"
            className="admin-btn secondary"
            onClick={() => void copyLink()}
          >
            {copied ? "已复制" : "复制链接"}
          </button>
        </div>
        <p className="m-0 mt-2 text-center text-[11px] text-[#a08a79]">
          手机上可长按海报保存到相册
        </p>
      </div>
    </div>
  );
}
