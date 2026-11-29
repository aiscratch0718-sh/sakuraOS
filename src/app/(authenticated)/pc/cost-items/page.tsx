import { redirect } from "next/navigation";
import { requireSession } from "@/server/auth/session";
import { canUseCostItems, loadCostItems } from "@/features/cost-items/queries";
import { CostItemsClient } from "./CostItemsClient";

export const dynamic = "force-dynamic";

/**
 * 原価表(仕入先の原価表 CSV の取り込みと一覧)。
 *
 * 出典: お客様のデモ「SAKURA OS 見積・入金デモ」の「1. 原価表取込」。
 * ここで取り込んだ仕入単価を、見積作成の材料選びに使う(見積作成は次の段階)。
 *
 * 仕入単価は社外秘なので、事務 / 管理者 / system だけが開ける(それ以外はホームへ戻す。RLS でも同じ制限)。
 */
export default async function CostItemsPage() {
  const session = await requireSession();
  if (!canUseCostItems(session.role)) redirect("/pc/home");

  const data = await loadCostItems(session);
  return <CostItemsClient items={data.items} lastImport={data.lastImport} truncated={data.truncated} tableMissing={data.tableMissing} />;
}
