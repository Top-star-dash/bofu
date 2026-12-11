"use client";

import { useState } from "react";
import AdminModal from "./AdminModal";
import PreviewableImage from "./PreviewableImage";

export type PrizeHistoryRecord = {
  id: string;
  createdAt: string;
  isWin: boolean;
  redeemLabel: string;
  redeemCode: string;
  customer: string;
  phone: string;
};

export type PrizeHistoryRow = {
  id: string;
  level: string;
  name: string;
  imageUrl: string;
  deletedAt: string;
  stock: number;
  total: number;
  wins: number;
  redeemed: number;
  pending: number;
  records: PrizeHistoryRecord[];
};

/** 历史奖品（已删除奖品）表单展示；明细点「查看记录」弹窗查看 */
export default function PrizeHistoryTable({ rows }: { rows: PrizeHistoryRow[] }) {
  const [detail, setDetail] = useState<PrizeHistoryRow | null>(null);

  return (
    <>
      <div className="admin-card">
        <div className="overflow-x-auto">
          <table className="admin-table prize-admin-table">
            <thead>
              <tr>
                <th>奖项</th>
                <th>名称</th>
                <th className="prize-image-cell">图片</th>
                <th>删除时间</th>
                <th>原库存</th>
                <th>发放</th>
                <th>中奖</th>
                <th>已核销</th>
                <th>待核销</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.level}</td>
                  <td className="font-bold">{row.name}</td>
                  <td className="prize-image-cell">
                    {row.imageUrl ? (
                      <PreviewableImage
                        src={row.imageUrl}
                        alt={row.name}
                        title={`${row.level} · ${row.name}`}
                        className="h-11 w-11 rounded object-cover"
                      />
                    ) : (
                      <span className="text-[12px] text-[#9b7d64]">无图</span>
                    )}
                  </td>
                  <td>{row.deletedAt}</td>
                  <td>{row.stock}</td>
                  <td>{row.total}</td>
                  <td>{row.wins}</td>
                  <td>{row.redeemed}</td>
                  <td>{row.pending}</td>
                  <td>
                    <button
                      type="button"
                      className="admin-btn secondary"
                      onClick={() => setDetail(row)}
                    >
                      查看记录
                    </button>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={10}>
                    暂无历史奖品。删除奖品后，奖品本身会进入这里，中奖记录与券码仍然保留。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {detail ? (
        <AdminModal
          title={`${detail.level} · ${detail.name}`}
          subtitle={`已删除：${detail.deletedAt} ｜ 原库存 ${detail.stock} ｜ 中奖 ${detail.wins} ｜ 已核销 ${detail.redeemed} ｜ 待核销 ${detail.pending}`}
          maxWidth="max-w-4xl"
          onClose={() => setDetail(null)}
        >
          <div className="overflow-auto" style={{ maxHeight: "62vh" }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>抽奖时间</th>
                  <th>结果</th>
                  <th>客户</th>
                  <th>手机号</th>
                  <th>券码</th>
                  <th>核销状态</th>
                </tr>
              </thead>
              <tbody>
                {detail.records.map((record) => (
                  <tr key={record.id}>
                    <td>{record.createdAt}</td>
                    <td>{record.isWin ? "中奖" : "未中奖"}</td>
                    <td>{record.customer}</td>
                    <td>{record.phone}</td>
                    <td>{record.isWin ? record.redeemCode : "-"}</td>
                    <td>{record.isWin ? record.redeemLabel : "-"}</td>
                  </tr>
                ))}
                {!detail.records.length && (
                  <tr>
                    <td colSpan={6}>该奖品删除前没有产生任何记录</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </AdminModal>
      ) : null}
    </>
  );
}
