"use client";

import { ChangeEvent, useState } from "react";
import AdminToast from "./AdminToast";
import PreviewableImage, { AdminImageLightbox } from "./PreviewableImage";

type Props = {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  /** 表格行内紧凑布局：缩略图 + 地址 + 上传同一行 */
  compact?: boolean;
  /** 隐藏路径输入，仅保留缩略图与上传（奖品管理等） */
  hideUrlInput?: boolean;
};

/** 图片字段：可粘贴地址，也可直接上传到 public/uploads；缩略图可点击放大 */
export default function ImageField({
  label = "图片",
  value,
  onChange,
  hint,
  compact = false,
  hideUrlInput = false,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setBusy(true);
    setError("");
    setMessage("");
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/admin/upload", {
        method: "POST",
        body,
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.message || "上传失败");
        return;
      }
      onChange(data.url);
      setMessage("图片上传成功");
    } catch {
      setError("上传失败，请检查网络");
    } finally {
      setBusy(false);
    }
  }

  const uploadControl = (
    <label className="shrink-0 cursor-pointer rounded-lg bg-[#ffe6b8] px-3 py-2 text-[12px] font-bold text-[#8f281f]">
      {busy ? "上传中…" : "上传"}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={upload}
        className="hidden"
        disabled={busy}
      />
    </label>
  );

  if (compact) {
    const uploadOnly = hideUrlInput;
    return (
      <div
        className={`flex flex-col gap-1 ${uploadOnly ? "w-max" : "min-w-[220px]"}`}
      >
        <AdminToast
          message={error || message}
          type={error ? "error" : "success"}
          onClose={() => {
            setError("");
            setMessage("");
          }}
        />
        <div
          className={`image-field-compact flex items-center gap-2 ${
            uploadOnly ? "flex-nowrap" : "min-w-0"
          }`}
        >
          {/* 仅上传模式：一律「预览」按钮，避免表格里缩略图被挤成竖线 */}
          {uploadOnly ? (
            value ? (
              <button
                type="button"
                className="image-field-preview-btn shrink-0 rounded-lg bg-[#fff3e4] px-3 py-2 text-[12px] font-bold text-[#8f281f]"
                onClick={() => setPreviewOpen(true)}
              >
                预览
              </button>
            ) : (
              <span className="image-field-empty shrink-0 text-[11px] text-[#9b7d64]">
                无图
              </span>
            )
          ) : value ? (
            <PreviewableImage
              src={value}
              alt={label}
              title={label}
              className="h-12 w-12 shrink-0 rounded object-cover"
            />
          ) : (
            <span className="image-field-empty flex h-12 w-12 shrink-0 items-center justify-center rounded bg-[#fff3e4] text-[11px] text-[#9b7d64]">
              无图
            </span>
          )}
          {!hideUrlInput ? (
            <input
              className="admin-inline-input min-w-0 flex-1"
              value={value}
              onChange={(event) => onChange(event.target.value)}
              placeholder={hint || "地址或上传"}
            />
          ) : null}
          {uploadControl}
          {hideUrlInput && value ? (
            <button
              type="button"
              className="shrink-0 rounded-lg bg-[#f3e4d6] px-2 py-2 text-[12px] font-bold text-[#8f281f]"
              onClick={() => onChange("")}
            >
              清除
            </button>
          ) : null}
        </div>
        {previewOpen && value ? (
          <AdminImageLightbox
            src={value}
            title={label}
            onClose={() => setPreviewOpen(false)}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <AdminToast
        message={error || message}
        type={error ? "error" : "success"}
        onClose={() => {
          setError("");
          setMessage("");
        }}
      />
      <span className="text-[12px] font-bold text-[#5a241a]">{label}</span>
      <div className="flex min-w-0 items-center gap-2">
        {!hideUrlInput ? (
          <input
            className="min-w-0 flex-1 rounded-lg border border-[#e4c69f] bg-[#fffaf3] px-3 py-2 text-[13px]"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={hint || "图片地址，或点击右侧上传"}
          />
        ) : null}
        {uploadControl}
        {hideUrlInput && value ? (
          <button
            type="button"
            className="shrink-0 rounded-lg bg-[#f3e4d6] px-3 py-2 text-[12px] font-bold text-[#8f281f]"
            onClick={() => onChange("")}
          >
            清除
          </button>
        ) : null}
      </div>
      {value ? (
        <PreviewableImage
          src={value}
          alt={label}
          title={label}
          className="h-16 w-16 rounded-lg object-cover"
        />
      ) : null}
    </div>
  );
}
