"use client";

import { useEffect } from "react";

type AdminToastProps = {
  message: string;
  type?: "error" | "success";
  onClose: () => void;
};

export default function AdminToast({
  message,
  type = "success",
  onClose,
}: AdminToastProps) {
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(onClose, 4200);
    return () => window.clearTimeout(timer);
  }, [message, onClose]);

  if (!message) return null;

  return (
    <div
      className={`admin-toast admin-toast-${type}`}
      role={type === "error" ? "alert" : "status"}
      aria-live={type === "error" ? "assertive" : "polite"}
    >
      <span>{message}</span>
      <button type="button" aria-label="关闭提示" onClick={onClose}>
        ×
      </button>
    </div>
  );
}
