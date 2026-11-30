"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

type Notice = {
  id: string;
  content: string;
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

export default function NoticeManager({ notices }: { notices: Notice[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Notice[]>(notices);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  function update(id: string, patch: Partial<Notice>) {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }

  async function save(row: Notice) {
    setError("");
    setMessage("");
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
    setBusy(true);
    try {
      const response = await fetch("/api/admin/notices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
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
          content,
          sortOrder,
          enabled: true,
        },
      ]);
      form.reset();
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
            每条公告按主标题展示，建议 4～10 个字；需要两行时在文案里按回车换行。
          </p>
        </div>
        <button
          type="button"
          className="admin-btn shrink-0"
          onClick={() => {
            setError("");
            setCreating(true);
          }}
        >
          新增公告
        </button>
      </div>

      <table className="admin-table" style={{ marginTop: 12 }}>
        <thead>
          <tr>
            <th style={{ width: "50%" }}>内容</th>
            <th style={{ width: 80 }}>排序</th>
            <th style={{ width: 70 }}>启用</th>
            <th style={{ width: 150 }}>操作</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <textarea
                  className="admin-inline-input"
                  rows={2}
                  maxLength={200}
                  value={row.content}
                  onChange={(event) => update(row.id, { content: event.target.value })}
                />
              </td>
              <td>
                <input
                  className="admin-inline-input"
                  type="number"
                  min={0}
                  value={row.sortOrder}
                  onChange={(event) =>
                    update(row.id, { sortOrder: Number(event.target.value) || 0 })
                  }
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  checked={row.enabled}
                  onChange={(event) => update(row.id, { enabled: event.target.checked })}
                />
              </td>
              <td>
                <button type="button" className="admin-btn" onClick={() => save(row)}>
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
              <td colSpan={4}>还没有公告</td>
            </tr>
          )}
        </tbody>
      </table>

      {error && !creating ? <p className="error-text">{error}</p> : null}
      {message ? <p className="ok-text">{message}</p> : null}

      {creating ? (
        <Modal
          title="新增公告"
          subtitle="填写公告文案与排序，保存后出现在 H5 顶部轮播"
          onClose={() => setCreating(false)}
        >
          {error ? <p className="error-text m-0 mb-3">{error}</p> : null}
          <form className="flex flex-col gap-3" onSubmit={create}>
            <label className="flex flex-col gap-1.5 text-[13px] font-bold text-[#3a2418]">
              公告内容
              <textarea
                name="content"
                required
                maxLength={200}
                rows={3}
                placeholder="建议 4～10 个字，回车可换行"
                className={FIELD}
              />
            </label>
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
