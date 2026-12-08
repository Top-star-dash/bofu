import { redirect } from "next/navigation";

/** 历史奖品已并入奖品管理栏目，旧链接（书签 / 文档）统一跳转 */
export default function PrizeHistoryPage() {
  redirect("/admin/prizes?tab=history");
}
