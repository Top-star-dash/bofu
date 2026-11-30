"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import AdminToast from "./AdminToast";
import ImageField from "./ImageField";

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

function newRow(index: number): PrizeRow {
  return {
    key: `new-${Date.now()}-${index}`,
    level: "",
    name: "",
    imageUrl: "",
    stock: 0,
    remainStock: 0,
    probability: 0,
    description: "",
    sortOrder: index + 1,
    enabled: true,
    isFallback: false,
  };
}

type Props = {
  initial: PrizeRow[];
  /** 运行时活动状态：RUNNING 时锁定库存字段 */
  activityStatus: string;
};

export default function PrizeManager({ initial, activityStatus }: Props) {
  const router = useRouter();
  const [rows, setRows] = useState<PrizeRow[]>(initial);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    setRows(initial);
  }, [initial]);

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

  function update(key: string, patch: Partial<PrizeRow>) {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function add() {
    if (stockLocked) {
      setError(
        "活动进行中不可新增奖品，请先到「活动配置」将状态改为「维护中」",
      );
      return;
    }
    setRows((prev) => [...prev, newRow(prev.length)]);
    setMessage("已新增奖品编辑行，请填写后保存");
  }

  async function remove(row: PrizeRow) {
    setError("");
    setMessage("");
    if (!row.id) {
      setRows((prev) => prev.filter((item) => item.key !== row.key));
      setMessage("已移除未保存奖品");
      return;
    }
    try {
      const response = await fetch("/api/admin/prizes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(data.message || "删除失败");
        return;
      }
      setRows((prev) => prev.filter((item) => item.key !== row.key));
      setMessage(`已删除：${row.name || row.level || "奖品"}`);
      router.refresh();
    } catch {
      setError("网络异常，请稍后重试");
    }
  }

  async function save(row: PrizeRow) {
    setError("");
    setMessage("");

    if (!row.level.trim() || !row.name.trim()) {
      setError("请填写奖项与名称后再保存");
      return;
    }
    if (!totalOk) {
      setError(
        `启用奖品概率合计为 ${total.toFixed(2)}%，需等于 100% 后再保存（可先改各行概率）`,
      );
      return;
    }

    if (stockLocked) {
      const baseline = initialStockByKey.get(row.key);
      const touchedStock =
        !baseline ||
        Number(row.stock) !== baseline.stock ||
        Number(row.remainStock) !== baseline.remainStock;
      if (touchedStock) {
        setError(
          "活动进行中不可修改库存/剩余库存，请先到「活动配置」将状态改为「维护中」后再改",
        );
        return;
      }
    }

    setSavingKey(row.key);
    try {
      const response = await fetch("/api/admin/prizes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prize: {
            id: row.id,
            level: row.level,
            name: row.name,
            imageUrl: row.imageUrl,
            stock: Number(row.stock) || 0,
            remainStock: Number(row.remainStock) || 0,
            probability: Number(row.probability) || 0,
            description: row.description,
            sortOrder: Number(row.sortOrder) || 0,
            enabled: row.enabled,
            isFallback: row.isFallback,
          },
          snapshot: rows.map((item) => ({
            id: item.id,
            probability: Number(item.probability) || 0,
            enabled: item.enabled,
          })),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.message || "保存失败");
        return;
      }
      if (!row.id && typeof data.id === "string") {
        setRows((prev) =>
          prev.map((item) =>
            item.key === row.key ? { ...item, id: data.id } : item,
          ),
        );
      }
      setMessage(
        stockLocked
          ? `已保存：${row.name}（活动进行中，库存未改动）`
          : `已保存：${row.name}`,
      );
      router.refresh();
    } catch {
      setError("网络异常，请稍后重试");
    } finally {
      setSavingKey(null);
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
          将状态改为「维护中」（暂停抽奖），改完再改回「进行中」。名称、图片、概率等仍可逐条保存。
        </p>
      ) : null}

      <div className="admin-toolbar" style={{ marginBottom: 8 }}>
        <strong>
          概率合计：{total.toFixed(2)}%
          {!totalOk ? "（需等于 100% 才能保存）" : ""}
        </strong>
        <button
          type="button"
          className="admin-btn secondary"
          onClick={add}
          disabled={stockLocked}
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
                <td>
                  <input
                    className="admin-inline-input"
                    value={row.level}
                    onChange={(event) =>
                      update(row.key, { level: event.target.value })
                    }
                  />
                </td>
                <td>
                  <input
                    className="admin-inline-input"
                    value={row.name}
                    onChange={(event) =>
                      update(row.key, { name: event.target.value })
                    }
                  />
                </td>
                <td className="prize-image-cell">
                  <ImageField
                    compact
                    hideUrlInput
                    label={row.name || "奖品图"}
                    value={row.imageUrl}
                    onChange={(value) => update(row.key, { imageUrl: value })}
                  />
                </td>
                <td className="prize-desc-cell">
                  <textarea
                    className="prize-desc-input"
                    rows={2}
                    maxLength={300}
                    value={row.description}
                    placeholder="抽奖结果弹窗展示；留空则不显示"
                    onChange={(event) =>
                      update(row.key, { description: event.target.value })
                    }
                  />
                </td>
                <td>
                  <input
                    className="admin-inline-input narrow"
                    type="number"
                    min={0}
                    value={row.stock}
                    disabled={stockLocked}
                    title={stockLocked ? "活动进行中不可改库存" : undefined}
                    onChange={(event) =>
                      update(row.key, { stock: Number(event.target.value) || 0 })
                    }
                  />
                </td>
                <td>
                  <input
                    className="admin-inline-input narrow"
                    type="number"
                    min={0}
                    value={row.remainStock}
                    disabled={stockLocked}
                    title={stockLocked ? "活动进行中不可改剩余库存" : undefined}
                    onChange={(event) =>
                      update(row.key, {
                        remainStock: Number(event.target.value) || 0,
                      })
                    }
                  />
                </td>
                <td>
                  <input
                    className="admin-inline-input narrow"
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={row.probability}
                    onChange={(event) =>
                      update(row.key, {
                        probability: Number(event.target.value) || 0,
                      })
                    }
                  />
                </td>
                <td>
                  <input
                    className="admin-inline-input narrow"
                    type="number"
                    min={0}
                    value={row.sortOrder}
                    onChange={(event) =>
                      update(row.key, {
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
                      update(row.key, { enabled: event.target.checked })
                    }
                  />
                </td>
                <td>
                  <input
                    type="checkbox"
                    checked={row.isFallback}
                    onChange={(event) =>
                      update(row.key, { isFallback: event.target.checked })
                    }
                  />
                </td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      className="admin-btn"
                      onClick={() => save(row)}
                      disabled={savingKey === row.key}
                    >
                      {savingKey === row.key ? "保存中…" : "保存"}
                    </button>
                    <button
                      type="button"
                      className="admin-btn secondary"
                      onClick={() => remove(row)}
                      disabled={
                        (stockLocked && Boolean(row.id)) ||
                        savingKey === row.key
                      }
                    >
                      删除
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={11}>还没有奖品，点击「新增奖品」添加</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="redeem-hint">
        每行点「保存」写入该奖品；同时会按当前表格同步各行概率与启用（合计须为
        100%）。「兜底」奖品不扣库存；已有中奖记录的奖品请停用而非删除。改库存前先设为「维护中」。
      </p>
    </div>
  );
}
