"use client";

import { useEffect, type ReactNode } from "react";

/**
 * 后台通用弹窗：遮罩点击 / Esc / 右上角 × 关闭。
 * 奖品编辑、历史奖品记录等复用同一套样式，避免各页自写一遍。
 */
export default function AdminModal({
  title,
  subtitle,
  onClose,
  children,
  maxWidth = "max-w-xl",
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  /** Tailwind max-w-* 类，明细表格等宽内容可传 max-w-3xl */
  maxWidth?: string;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#2a150ccc] p-4 pt-10"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidth} rounded-2xl bg-white p-5 shadow-2xl`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3
              id="admin-modal-title"
              className="m-0 text-[15px] font-bold text-[#3a2418]"
            >
              {title}
            </h3>
            {subtitle ? (
              <p className="m-0 mt-1 text-[12px] text-[#8a6c5b]">{subtitle}</p>
            ) : null}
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
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
