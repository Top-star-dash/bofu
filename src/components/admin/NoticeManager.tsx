"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import AdminToast from "./AdminToast";
import ImageField from "./ImageField";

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
  name,
}: {
  value: NoticeSource;
  onChange: (next: NoticeSource) => void;
  name: string;
}) {
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-0.5 px-0 text-[13px] font-bold text-[#3a2418]">
        公告来源
      </legend>
      <label className="flex cursor-pointer items-center gap-2 text-[13px] font-normal text-[#3a2418]">
        <input
          type="radio"
          name={name}
          checked={value === "IMAGE"}
          onChange={() => onChange("IMAGE")}
        />
        自定义公告图片上传
      </label>
      <label className="flex cursor-pointer items-center gap-2 text-[13px] font-normal text-[#3a2418]">
        <input
          type="radio"
          name={name}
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
  const [createContent, setCreateContent] = useState("");
  const [createImageUrl, setCreateImageUrl] = useState("");
  const [createSortOrder, setCreateSortOrder] = useState(1);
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
    setCreateContent("");
    setCreateImageUrl("");
    setCreateSortOrder(rows.length + 1);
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
    try {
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
    } catch {
      setError("网络异常，请稍后重试");
    }
  }

  async function remove(id: string) {
    setError("");
    setMessage("");
    try {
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
      setMessage("公告已删除");
      router.refresh();
    } catch {
      setError("网络异常，请稍后重试");
    }
  }

  async function create() {
    const content = createContent.trim();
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
          sortOrder: createSortOrder,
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
          sortOrder: createSortOrder,
          enabled: true,
        },
      ]);
      setCreating(false);
      setMessage("公告已新增");
      router.refresh();
    } catch {
      setError("网络异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-card">
      <AdminToast
        message={error || message}
        type={error ? "error" : "success"}
        onClose={() => {
          setError("");
          setMessage("");
        }}
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="m-0">活动公告（H5 顶部大字轮播）</h3>
          <p className="m-0 mt-1 text-[12px] text-[#8a6c5b]">
            可选「自定义公告图片」或「自定义公告文字」；图片建议用两行标题 PNG（黑底金字），文字建议
            4～10 个字，回车可换行。本页条目自行保存，无需点「保存活动配置」。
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
                      ...(source === "TEXT" ? { imageUrl: null } : {}),
                    });
                  }}
                >
                  <option value="IMAGE">图片</option>
                  <option value="TEXT">文字</option>
                </select>
              </td>
              <td>
                {row.source === "IMAGE" ? (
                  <ImageField
                    label="公告图片"
                    value={row.imageUrl || ""}
                    onChange={(imageUrl) => update(row.id, { imageUrl })}
                    compact
                    hideUrlInput
                    hint="上传头图标题类 PNG"
                  />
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

      {creating ? (
        <Modal
          title="新增公告"
          subtitle="先选来源：上传头图标题图片，或填写轮播文字"
          onClose={() => setCreating(false)}
        >
          <div className="flex flex-col gap-3">
            <SourcePicker
              name="create-notice-source"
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
                  compact
                  hideUrlInput
                  hint="如头图标题两行金字 PNG"
                />
                {!createImageUrl ? (
                  <p className="m-0 mt-2 text-[12px] text-[#8a6c5b]">
                    建议上传两行标题 PNG（如「参与线上抽奖 / 抽豪华超大家电」）。
                  </p>
                ) : null}
              </div>
            ) : (
              <label className="flex flex-col gap-1.5 text-[13px] font-bold text-[#3a2418]">
                公告内容
                <textarea
                  value={createContent}
                  onChange={(event) => setCreateContent(event.target.value)}
                  maxLength={200}
                  rows={3}
                  placeholder="建议 4～10 个字，回车可换行"
                  className={FIELD}
                />
              </label>
            )}
            <label className="flex flex-col gap-1.5 text-[13px] font-bold text-[#3a2418]">
              排序
              <input
                type="number"
                min={0}
                value={createSortOrder}
                onChange={(event) =>
                  setCreateSortOrder(Number(event.target.value) || 0)
                }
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
              <button
                type="button"
                className="admin-btn"
                disabled={busy}
                onClick={() => void create()}
              >
                {busy ? "提交中…" : "确认新增"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
