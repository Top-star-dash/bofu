"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import ImageField from "./ImageField";
import PreviewableImage from "./PreviewableImage";

type NoticeSource = "TEXT" | "IMAGE";

type Notice = {
  id: string;
  source: NoticeSource;
  content: string;
  imageUrl: string | null;
  sortOrder: number;
  enabled: boolean;
};

const FIELD =
  "w-full rounded-lg border border-[#e4c69f] bg-white px-3 py-2 text-[13px] font-normal outline-none focus:border-[#b83224] focus:ring-2 focus:ring-[#b832241a]";

function Modal({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#2a150ccc] p-4 pt-16"
      role="dialog"
      aria-modal="true"
      aria-labelledby="notice-create-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3
              id="notice-create-title"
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

function SourcePicker({
  value,
  onChange,
}: {
  value: NoticeSource;
  onChange: (next: NoticeSource) => void;
}) {
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-0.5 px-0 text-[13px] font-bold text-[#3a2418]">
        公告来源
      </legend>
      <label className="flex cursor-pointer items-center gap-2 text-[13px] font-normal text-[#3a2418]">
        <input
          type="radio"
          name="notice-source"
          checked={value === "IMAGE"}
          onChange={() => onChange("IMAGE")}
        />
        自定义公告图片上传
      </label>
      <label className="flex cursor-pointer items-center gap-2 text-[13px] font-normal text-[#3a2418]">
        <input
          type="radio"
          name="notice-source"
          checked={value === "TEXT"}
          onChange={() => onChange("TEXT")}
        />
        自定义公告文字
      </label>
    </fieldset>
  );
}

export default function NoticeManager({ notices }: { notices: Notice[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Notice[]>(notices);
  const [creating, setCreating] = useState(false);
  const [createSource, setCreateSource] = useState<NoticeSource>("IMAGE");
  const [createImageUrl, setCreateImageUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  function update(id: string, patch: Partial<Notice>) {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }

  function openCreate() {
    setError("");
    setCreateSource("IMAGE");
    setCreateImageUrl("");
    setCreating(true);
  }

  async function save(row: Notice) {
    setError("");
    setMessage("");
    if (row.source === "TEXT" && !row.content.trim()) {
      setError("请填写公告文字");
      return;
    }
    if (row.source === "IMAGE" && !row.imageUrl?.trim()) {
      setError("请上传公告图片");
      return;
    }
    const response = await fetch("/api/admin/notices", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(row),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(data.message || "保存失败");
      return;
    }
    setMessage("公告已更新");
    router.refresh();
  }

  async function remove(id: string) {
    setError("");
    setMessage("");
    const response = await fetch("/api/admin/notices", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setError(data.message || "删除失败");
      return;
    }
    setRows((prev) => prev.filter((row) => row.id !== id));
    router.refresh();
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const content = String(data.get("content") || "").trim();
    const sortOrder = Number(data.get("sortOrder") || 0);
    setError("");
    setMessage("");
    if (createSource === "TEXT" && !content) {
      setError("请填写公告文字");
      return;
    }
    if (createSource === "IMAGE" && !createImageUrl.trim()) {
      setError("请上传公告图片");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/admin/notices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: createSource,
          content,
          imageUrl: createSource === "IMAGE" ? createImageUrl.trim() : null,
          sortOrder,
          enabled: true,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.message || "新增失败");
        return;
      }
      setRows((prev) => [
        ...prev,
        {
          id: result.id as string,
          source: createSource,
          content,
          imageUrl: createSource === "IMAGE" ? createImageUrl.trim() : null,
          sortOrder,
          enabled: true,
        },
      ]);
      form.reset();
      setCreateImageUrl("");
      setCreating(false);
      setMessage("公告已新增");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="m-0">活动公告（H5 顶部大字轮播）</h3>
          <p className="m-0 mt-1 text-[12px] text-[#8a6c5b]">
            可选「自定义公告图片」或「自定义公告文字」；图片建议用两行标题 PNG（黑底金字），文字建议
            4～10 个字，回车可换行。
          </p>
        </div>
        <button
          type="button"
          className="admin-btn shrink-0"
          onClick={openCreate}
        >
          新增公告
        </button>
      </div>

      <table className="admin-table" style={{ marginTop: 12 }}>
        <thead>
          <tr>
            <th style={{ width: 110 }}>来源</th>
            <th style={{ width: "46%" }}>内容</th>
            <th style={{ width: 80 }}>排序</th>
            <th style={{ width: 70 }}>启用</th>
            <th style={{ width: 150 }}>操作</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <select
                  className="admin-inline-input"
                  value={row.source}
                  onChange={(event) => {
                    const source = event.target.value as NoticeSource;
                    update(row.id, {
                      source,
                      ...(source === "TEXT"
                        ? { imageUrl: null }
                        : { content: row.content }),
                    });
                  }}
                >
                  <option value="IMAGE">图片</option>
                  <option value="TEXT">文字</option>
                </select>
              </td>
              <td>
                {row.source === "IMAGE" ? (
                  <div className="flex flex-col gap-2">
                    <ImageField
                      label="公告图片"
                      value={row.imageUrl || ""}
                      onChange={(imageUrl) => update(row.id, { imageUrl })}
                      compact
                      hideUrlInput
                      hint="上传头图标题类 PNG"
                    />
                    {row.imageUrl ? (
                      <PreviewableImage
                        src={row.imageUrl}
                        alt="公告预览"
                        title="公告预览"
                        className="max-h-14 w-auto max-w-[240px] rounded bg-black object-contain"
                      />
                    ) : null}
                  </div>
                ) : (
                  <textarea
                    className="admin-inline-input"
                    rows={2}
                    maxLength={200}
                    value={row.content}
                    onChange={(event) =>
                      update(row.id, { content: event.target.value })
                    }
                  />
                )}
              </td>
              <td>
                <input
                  className="admin-inline-input"
                  type="number"
                  min={0}
                  value={row.sortOrder}
                  onChange={(event) =>
                    update(row.id, {
                      sortOrder: Number(event.target.value) || 0,
                    })
                  }
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  checked={row.enabled}
                  onChange={(event) =>
                    update(row.id, { enabled: event.target.checked })
                  }
                />
              </td>
              <td>
                <button
                  type="button"
                  className="admin-btn"
                  onClick={() => save(row)}
                >
                  保存
                </button>{" "}
                <button
                  type="button"
                  className="admin-btn secondary"
                  onClick={() => remove(row.id)}
                >
                  删除
                </button>
              </td>
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={5}>还没有公告</td>
            </tr>
          )}
        </tbody>
      </table>

      {error && !creating ? <p className="error-text">{error}</p> : null}
      {message ? <p className="ok-text">{message}</p> : null}

      {creating ? (
        <Modal
          title="新增公告"
          subtitle="先选来源：上传头图标题图片，或填写轮播文字"
          onClose={() => setCreating(false)}
        >
          {error ? <p className="error-text m-0 mb-3">{error}</p> : null}
          <form className="flex flex-col gap-3" onSubmit={create}>
            <SourcePicker
              value={createSource}
              onChange={(next) => {
                setCreateSource(next);
                setError("");
              }}
            />
            {createSource === "IMAGE" ? (
              <div className="rounded-lg border border-[#e4c69f] bg-[#fffaf3] p-3">
                <ImageField
                  label="公告图片"
                  value={createImageUrl}
                  onChange={setCreateImageUrl}
                  hint="如头图标题两行金字 PNG"
                />
                {createImageUrl ? (
                  <PreviewableImage
                    src={createImageUrl}
                    alt="公告预览"
                    title="公告预览"
                    className="mt-2 max-h-20 w-auto max-w-full rounded bg-black object-contain"
                  />
                ) : (
                  <p className="m-0 mt-2 text-[12px] text-[#8a6c5b]">
                    建议上传类似「参与线上抽奖 / 抽豪华超大家电」的标题图。
                  </p>
                )}
              </div>
            ) : (
              <label className="flex flex-col gap-1.5 text-[13px] font-bold text-[#3a2418]">
                公告内容
                <textarea
                  name="content"
                  required={createSource === "TEXT"}
                  maxLength={200}
                  rows={3}
                  placeholder="建议 4～10 个字，回车可换行"
                  className={FIELD}
                />
              </label>
            )}
            {createSource === "IMAGE" ? (
              <input type="hidden" name="content" value="" />
            ) : null}
            <label className="flex flex-col gap-1.5 text-[13px] font-bold text-[#3a2418]">
              排序
              <input
                name="sortOrder"
                type="number"
                min={0}
                defaultValue={rows.length + 1}
                className={FIELD}
              />
            </label>
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                className="admin-btn secondary"
                onClick={() => setCreating(false)}
              >
                取消
              </button>
              <button type="submit" className="admin-btn" disabled={busy}>
                {busy ? "提交中…" : "确认新增"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
