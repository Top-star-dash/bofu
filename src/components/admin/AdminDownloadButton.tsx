"use client";

import { useState } from "react";
import AdminToast from "./AdminToast";

export default function AdminDownloadButton({
  href,
  label,
  filename,
}: {
  href: string;
  label: string;
  filename: string;
}) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function download() {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(href);
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || "导出失败");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setMessage("文件导出成功");
    } catch (err) {
      setError(err instanceof Error ? err.message : "导出失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <AdminToast
        message={error || message}
        type={error ? "error" : "success"}
        onClose={() => {
          setError("");
          setMessage("");
        }}
      />
      <button
        type="button"
        className="admin-btn secondary"
        onClick={() => void download()}
        disabled={busy}
      >
        {busy ? "导出中…" : label}
      </button>
    </>
  );
}
