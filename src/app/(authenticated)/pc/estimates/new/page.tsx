import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/server/auth/session";
import { canUseEstimates, loadEstimateBuilder } from "@/features/estimates/queries";
import { EstimateBuilder } from "../EstimateBuilder";

export const dynamic = "force-dynamic";

/**
 * 見積作成(新規)。
 *
 * 出典: お客様のデモ「SAKURA OS 見積・入金デモ」の「2. 見積作成」。
 * 材料を原価表から選ぶと原価が入り、上乗せ率で見積単価が決まる。右側に粗利と目標粗利率との差が常に出る。
 *
 * 原価を扱うので、事務 / 管理者 / system だけが開ける(RLS でも同じ制限)。
 * 見積の ID はここで決めて画面に渡す(保存を 2 回押しても、見積が 2 件にならないようにするため)。
 */
export default async function NewEstimatePage() {
  const session = await requireSession();
  if (!canUseEstimates(session.role)) redirect("/pc/estimates");

  const data = await loadEstimateBuilder(session, { newId: randomUUID() });
  if (!data) redirect("/pc/estimates");

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-slate-50">
      <main className="flex flex-1 flex-col gap-3 px-4 py-3">
        <header>
          <Link href="/pc/estimates" className="text-[12px] font-bold text-blue-800 underline">
            ← 見積一覧へ戻る
          </Link>
          <h1 className="mt-1 text-[22px] font-black leading-tight text-slate-950">見積作成</h1>
          <p className="mt-0.5 text-[12px] text-slate-600">材料を選ぶと原価が入り、上乗せ率で見積単価が決まります。見積番号は保存したときに付きます。</p>
        </header>
        <EstimateBuilder {...data} />
      </main>
    </div>
  );
}
