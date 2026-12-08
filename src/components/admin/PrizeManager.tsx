"use client";

import Link from "next/link";
import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import AdminToast from "./AdminToast";
import AdminModal from "./AdminModal";
import ImageField from "./ImageField";
import PreviewableImage from "./PreviewableImage";

export type PrizeRow = {
  key: string;
  id?: string;
  level: string;
  name: string;
  imageUrl: string;
  stock: number;
  remainStock: number;
  probability: number;
  description: string;
  sortOrder: number;
  enabled: boolean;
  isFallback: boolean;
};

type Props = {
  initial: PrizeRow[];
  /** 运行时活动状态：RUNNING 时锁定库存字段 */
  activityStatus: string;
};

const FIELD =
  "w-full rounded-lg border border-[#e4c69f] bg-white px-3 py-2 text-[13px] font-normal text-[#3a2418] outline-none focus:border-[#b83224] focus:ring-2 focus:ring-[#b832241a] disabled:bg-[#f6efe6] disabled:text-[#9b7d64]";

/** 弹窗草稿：数字保持字符串，避免输入过程中被强制归零 */
type PrizeDraft = {
  id?: string;
  level: string;
  name: string;
  imageUrl: string;
  stock: string;
  remainStock: string;
  probability: string;
  description: string;
  sortOrder: string;
  enabled: boolean;
  isFallback: boolean;
};

function toDraft(row: PrizeRow | undefined, sortOrder: number): PrizeDraft {
  return {
    id: row?.id,
    level: row?.level ?? "",
    name: row?.name ?? "",
    imageUrl: row?.imageUrl ?? "",
    stock: String(row?.stock ?? 0),
    remainStock: String(row?.remainStock ?? 0),
    probability: String(row?.probability ?? 0),
    description: row?.description ?? "",
    sortOrder: String(row?.sortOrder ?? sortOrder),
    enabled: row?.enabled ?? true,
    isFallback: row?.isFallback ?? false,
  };
}

function formatPercent(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

export default function PrizeManager({ initial, activityStatus }: Props) {
  const router = useRouter();
  const [rows, setRows] = useState<PrizeRow[]>(initial);
  /** 服务端刷新（router.refresh）后用最新 props 覆盖本地列表 */
  const [syncedInitial, setSyncedInitial] = useState<PrizeRow[]>(initial);
  if (initial !== syncedInitial) {
    setSyncedInitial(initial);
    setRows(initial);
  }
  const [draft, setDraft] = useState<PrizeDraft | null>(null);
  /** null 表示「新增」，否则为被编辑奖品的 key */
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const stockLocked = activityStatus === "RUNNING";
  const initialStockByKey = useMemo(() => {
    const map = new Map<string, { stock: number; remainStock: number }>();
    for (const row of initial) {
      map.set(row.key, { stock: row.stock, remainStock: row.remainStock });
    }
    return map;
  }, [initial]);

  const total = rows
    .filter((row) => row.enabled)
    .reduce((sum, row) => sum + Number(row.probability || 0), 0);
  const totalOk = Math.abs(total - 100) <= 0.01;

  const creating = draft !== null && editingKey === null;

  /** 弹窗内改动后的概率合计，以及「本项填多少能凑满 100%」 */
  const draftCalc = useMemo(() => {
    if (!draft) return null;
    const others = rows
      .filter((row) => row.enabled && row.key !== editingKey)
      .reduce((sum, row) => sum + Number(row.probability || 0), 0);
    const totalAfter = others + (draft.enabled ? Number(draft.probability) || 0 : 0);
    return {
      others,
      totalAfter,
      suggest: Math.max(0, 100 - others),
      ok: Math.abs(totalAfter - 100) <= 0.01,
    };
  }, [draft, rows, editingKey]);

  function patchDraft(patch: Partial<PrizeDraft>) {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  }

  function openCreate() {
    setError("");
    setMessage("");
    setEditingKey(null);
    setDraft(toDraft(undefined, rows.length + 1));
  }

  function openEdit(row: PrizeRow) {
    setError("");
    setMessage("");
    setEditingKey(row.key);
    setDraft(toDraft(row, row.sortOrder));
  }

  function closeModal() {
    setDraft(null);
    setEditingKey(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    setError("");
    setMessage("");

    const level = draft.level.trim();
    const name = draft.name.trim();
    if (!level || !name) {
      setError("请填写奖项与名称后再保存");
      return;
    }
    if (creating && stockLocked) {
      setError(
        "活动进行中不可新增奖品，请先到「活动配置」将状态改为「维护中」",
      );
      return;
    }

    const editedRow: PrizeRow = {
      key: editingKey ?? `new-${Date.now()}`,
      id: draft.id,
      level,
      name,
      imageUrl: draft.imageUrl.trim(),
      stock: Math.max(0, Math.floor(Number(draft.stock) || 0)),
      remainStock: Math.max(0, Math.floor(Number(draft.remainStock) || 0)),
      probability: Math.max(0, Number(draft.probability) || 0),
      description: draft.description.trim(),
      sortOrder: Math.max(0, Math.floor(Number(draft.sortOrder) || 0)),
      enabled: draft.enabled,
      isFallback: draft.isFallback,
    };

    const nextRows = editingKey
      ? rows.map((row) => (row.key === editingKey ? editedRow : row))
      : [...rows, editedRow];

    // 概率合计只做提示，不拦截保存：抽奖按相对权重（本项概率 ÷ 启用奖品概率之和）分配
    const nextTotal = nextRows
      .filter((row) => row.enabled)
      .reduce((sum, row) => sum + row.probability, 0);
    const totalNote =
      Math.abs(nextTotal - 100) > 0.01
        ? `，概率合计 ${nextTotal.toFixed(2)}%（未等于 100%，按相对权重抽奖）`
        : "";

    if (stockLocked && editingKey) {
      const baseline = initialStockByKey.get(editingKey);
      const touchedStock =
        !baseline ||
        editedRow.stock !== baseline.stock ||
        editedRow.remainStock !== baseline.remainStock;
      if (touchedStock) {
        setError(
          "活动进行中不可修改库存/剩余库存，请先到「活动配置」将状态改为「维护中」后再改",
        );
        return;
      }
    }

    setBusy(true);
    try {
      const response = await fetch("/api/admin/prizes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prize: {
            id: editedRow.id,
            level: editedRow.level,
            name: editedRow.name,
            imageUrl: editedRow.imageUrl,
            stock: editedRow.stock,
            remainStock: editedRow.remainStock,
            probability: editedRow.probability,
            description: editedRow.description,
            sortOrder: editedRow.sortOrder,
            enabled: editedRow.enabled,
            isFallback: editedRow.isFallback,
          },
          // 整表概率/启用快照：服务端据此校验合计并同步其它行
          snapshot: nextRows.map((row) => ({
            id: row.id,
            probability: row.probability,
            enabled: row.enabled,
          })),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.message || "保存失败");
        return;
      }
      // 新增时回填服务端 id，避免再次保存被当成新增
      if (!editedRow.id && typeof data.id === "string") {
        editedRow.id = data.id;
      }
      setRows(nextRows);
      closeModal();
      setMessage(
        stockLocked
          ? `已保存：${name}（活动进行中，库存未改动）${totalNote}`
          : `${creating ? "已新增" : "已保存"}：${name}${totalNote}`,
      );
      router.refresh();
    } catch {
      setError("网络异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: PrizeRow) {
    setError("");
    setMessage("");
    if (!row.id) {
      setRows((prev) => prev.filter((item) => item.key !== row.key));
      setMessage("已移除未保存奖品");
      return;
    }

    const label = `${row.level} · ${row.name}`;
    if (
      !window.confirm(
        `确定删除奖品「${label}」？\n\n删除后该奖品不再参与抽奖；若已有中奖记录，记录会保留，可在「历史奖品」中查看。`,
      )
    ) {
      return;
    }

    setDeletingKey(row.key);
    try {
      let response = await fetch("/api/admin/prizes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id }),
      });
      let data = await response.json().catch(() => ({}));

      // 该奖品已有中奖记录：说明后果，二次确认后带 confirm 重发
      if (response.status === 409 && data?.code === "PRIZE_HAS_RECORDS") {
        const proceed = window.confirm(
          `该奖品已有 ${data.used} 条中奖记录。\n\n删除后：\n· 客户的中奖记录与券码全部保留，仍可正常核销\n· 奖品图片与兑奖说明不再展示，客户侧显示「该奖品已删除」\n· 这些中奖用户可在「历史奖品」中查看\n\n确定继续删除？`,
        );
        if (!proceed) return;
        response = await fetch("/api/admin/prizes", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: row.id, confirm: true }),
        });
        data = await response.json().catch(() => ({}));
      }

      if (!response.ok) {
        setError(data?.message || "删除失败");
        return;
      }
      setRows((prev) => prev.filter((item) => item.key !== row.key));
      setMessage(
        typeof data?.used === "number" && data.used > 0
          ? `已删除：${label}（保留 ${data.used} 条中奖记录）`
          : `已删除：${label}`,
      );
      router.refresh();
    } catch {
      setError("网络异常，请稍后重试");
    } finally {
      setDeletingKey(null);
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
      {stockLocked ? (
        <p className="error-text" style={{ marginTop: 0 }}>
          活动进行中：库存与剩余库存已锁定，避免与抽奖并发导致数据不一致。改库存前请先到{" "}
          <Link href="/admin/settings" className="font-bold underline">
            活动配置
          </Link>{" "}
          将状态改为「维护中」（暂停抽奖），改完再改回「进行中」。名称、图片、概率等仍可逐条编辑保存。
        </p>
      ) : null}

      <div className="admin-toolbar" style={{ marginBottom: 8 }}>
        <strong>
          概率合计：{total.toFixed(2)}%
          {!totalOk ? (
            <span className="ml-1 text-[12px] font-normal text-[#b06a12]">
              （不等于 100% 只提示，不影响保存；抽奖按相对权重分配）
            </span>
          ) : null}
        </strong>
        <button
          type="button"
          className="admin-btn secondary"
          onClick={openCreate}
          disabled={stockLocked}
          title={
            stockLocked
              ? "活动进行中不可新增奖品，请先改为「维护中」"
              : undefined
          }
        >
          新增奖品
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="admin-table prize-admin-table">
          <thead>
            <tr>
              <th>奖项</th>
              <th>名称</th>
              <th className="prize-image-cell">图片</th>
              <th className="prize-desc-cell">兑奖说明</th>
              <th>库存</th>
              <th>剩余</th>
              <th>概率%</th>
              <th>排序</th>
              <th>启用</th>
              <th>兜底</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <td>{row.level || "—"}</td>
                <td className="font-bold">{row.name || "—"}</td>
                <td className="prize-image-cell">
                  {row.imageUrl ? (
                    <PreviewableImage
                      src={row.imageUrl}
                      alt={row.name || row.level || "奖品图"}
                      title={row.name || "奖品图"}
                      className="h-11 w-11 rounded object-cover"
                    />
                  ) : (
                    <span className="text-[12px] text-[#9b7d64]">无图</span>
                  )}
                </td>
                <td className="prize-desc-cell">
                  {row.description ? (
                    <span className="prize-desc-text" title={row.description}>
                      {row.description}
                    </span>
                  ) : (
                    <span className="text-[12px] text-[#9b7d64]">—</span>
                  )}
                </td>
                <td>{row.stock}</td>
                <td>{row.remainStock}</td>
                <td>{formatPercent(Number(row.probability) || 0)}</td>
                <td>{row.sortOrder}</td>
                <td>
                  {row.enabled ? (
                    "启用"
                  ) : (
                    <span className="text-[#9b7d64]">停用</span>
                  )}
                </td>
                <td>
                  {row.isFallback ? (
                    "是"
                  ) : (
                    <span className="text-[#9b7d64]">—</span>
                  )}
                </td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => openEdit(row)}
                      disabled={deletingKey === row.key}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      className="admin-btn secondary"
                      onClick={() => void remove(row)}
                      disabled={
                        (stockLocked && Boolean(row.id)) ||
                        deletingKey === row.key
                      }
                      title={
                        stockLocked && row.id
                          ? "活动进行中不可删除奖品"
                          : undefined
                      }
                    >
                      {deletingKey === row.key ? "删除中…" : "删除"}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={11}>还没有奖品，点击右上角「新增奖品」添加</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="redeem-hint">
        点「编辑」在弹窗中修改单个奖品，保存时按当前启用状态算出概率合计；
        <strong>不等于 100% 只提示、不阻止保存</strong>
        （抽奖按相对权重分配：本项概率 ÷ 启用奖品概率之和）。「兜底」奖品不扣库存；删除奖品不会删除中奖记录，可在{" "}
        <Link href="/admin/prizes?tab=history" className="font-bold underline">
          历史奖品
        </Link>{" "}
        中查看。改库存前先将活动状态设为「维护中」。
      </p>

      {draft ? (
        <AdminModal
          title={creating ? "新增奖品" : `编辑奖品：${draft.name || "未命名"}`}
          subtitle={
            creating
              ? "填写奖项与名称后保存；概率合计不等于 100% 只提示、不阻止保存"
              : stockLocked
                ? "修改后点「保存」写入；活动进行中库存与剩余库存不可改"
                : "修改后点「保存」写入，其它奖品保持不变"
          }
          onClose={closeModal}
        >
          <form className="flex flex-col gap-3" onSubmit={submit}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-[13px] font-bold text-[#3a2418]">
                奖项
                <input
                  className={FIELD}
                  value={draft.level}
                  maxLength={32}
                  placeholder="如 一等奖"
                  onChange={(event) =>
                    patchDraft({ level: event.target.value })
                  }
                />
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-bold text-[#3a2418]">
                名称
                <input
                  className={FIELD}
                  value={draft.name}
                  maxLength={64}
                  placeholder="如 55 寸电视"
                  onChange={(event) => patchDraft({ name: event.target.value })}
                />
              </label>
            </div>

            <div className="rounded-lg border border-[#e4c69f] bg-[#fffaf3] p-3">
              <ImageField
                compact
                hideUrlInput
                label="奖品图片"
                value={draft.imageUrl}
                onChange={(value) => patchDraft({ imageUrl: value })}
                hint="建议方图，上传后在 H5 中奖弹窗展示"
              />
            </div>

            <label className="flex flex-col gap-1.5 text-[13px] font-bold text-[#3a2418]">
              兑奖说明
              <textarea
                className="prize-desc-input"
                rows={3}
                maxLength={300}
                value={draft.description}
                placeholder="抽奖结果弹窗展示；留空则不显示"
                onChange={(event) =>
                  patchDraft({ description: event.target.value })
                }
              />
            </label>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="flex flex-col gap-1.5 text-[13px] font-bold text-[#3a2418]">
                库存
                <input
                  className={FIELD}
                  type="number"
                  min={0}
                  value={draft.stock}
                  disabled={stockLocked}
                  title={stockLocked ? "活动进行中不可改库存" : undefined}
                  onChange={(event) =>
                    patchDraft({ stock: event.target.value })
                  }
                />
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-bold text-[#3a2418]">
                剩余库存
                <input
                  className={FIELD}
                  type="number"
                  min={0}
                  value={draft.remainStock}
                  disabled={stockLocked}
                  title={stockLocked ? "活动进行中不可改剩余库存" : undefined}
                  onChange={(event) =>
                    patchDraft({ remainStock: event.target.value })
                  }
                />
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-bold text-[#3a2418]">
                概率%
                <input
                  className={FIELD}
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={draft.probability}
                  onChange={(event) =>
                    patchDraft({ probability: event.target.value })
                  }
                />
              </label>
              <label className="flex flex-col gap-1.5 text-[13px] font-bold text-[#3a2418]">
                排序
                <input
                  className={FIELD}
                  type="number"
                  min={0}
                  value={draft.sortOrder}
                  onChange={(event) =>
                    patchDraft({ sortOrder: event.target.value })
                  }
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] font-normal text-[#3a2418]">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(event) =>
                    patchDraft({ enabled: event.target.checked })
                  }
                />
                启用
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.isFallback}
                  onChange={(event) =>
                    patchDraft({ isFallback: event.target.checked })
                  }
                />
                兜底奖品（不扣库存）
              </label>
            </div>

            {draftCalc ? (
              <div className="rounded-lg bg-[#fffaf3] px-3 py-2 text-[12px] leading-relaxed text-[#8a6c5b]">
                <span
                  className={
                    draftCalc.ok ? "text-[#2f7a41]" : "text-[#b06a12]"
                  }
                >
                  保存后概率合计：{draftCalc.totalAfter.toFixed(2)}%
                  {draftCalc.ok
                    ? "（等于 100%）"
                    : "（不等于 100%，只提示，可直接保存）"}
                </span>
                <br />
                抽奖按相对权重分配（本项概率 ÷ 启用奖品概率之和），合计不必凑满 100%。
                {draftCalc.suggest > 0 && !draftCalc.ok ? (
                  <>
                    <br />
                    其它启用奖品合计 {draftCalc.others.toFixed(2)}%，本项填{" "}
                    {draftCalc.suggest.toFixed(2)}% 可凑满 100%（可选）。
                    {Math.abs(Number(draft.probability || 0) - draftCalc.suggest) >
                    0.001 ? (
                      <button
                        type="button"
                        className="ml-2 font-bold text-[#8f281f] underline"
                        onClick={() =>
                          patchDraft({
                            probability: draftCalc.suggest.toFixed(2),
                            enabled: true,
                          })
                        }
                      >
                        用 {draftCalc.suggest.toFixed(2)}% 补齐
                      </button>
                    ) : null}
                  </>
                ) : null}
                {draftCalc.totalAfter > 100.01 ? (
                  <>
                    <br />
                    合计已超过 100%，中奖概率会按比例摊薄，如需保持原有比例请重新分配。
                  </>
                ) : null}
              </div>
            ) : null}

            <div className="mt-1 flex justify-end gap-2">
              <button
                type="button"
                className="admin-btn secondary"
                onClick={closeModal}
                disabled={busy}
              >
                取消
              </button>
              <button type="submit" className="admin-btn" disabled={busy}>
                {busy ? "保存中…" : creating ? "确认新增" : "保存"}
              </button>
            </div>
          </form>
        </AdminModal>
      ) : null}
    </div>
  );
}
