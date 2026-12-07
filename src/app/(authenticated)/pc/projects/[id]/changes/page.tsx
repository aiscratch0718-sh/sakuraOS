import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { requireSession } from "@/server/auth/session";
import { canUseProjectBudgets } from "@/features/project-budgets/queries";
import { loadProjectChangeOrdersPage } from "@/features/project-change-orders/queries";
import { ChangeOrderLedger } from "./ChangesClient";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 追加工事・仕様変更の台帳(1 行に、追加原価と追加請求額を対で持つ)。
 *
 * 出典: さくら株式会社様への提案資料「予実原価管理」の「③ 施工: 追加工事・仕様変更」。
 * 原価を扱うので、事務 / 管理者 / system だけが開ける(RLS・DB の関数でも同じ制限)。
 * 印刷しても原価は出ない(お客様に間違って渡さないため)。
 */
export default async function ProjectChangeOrdersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  if (!canUseProjectBudgets(session.role)) redirect("/pc/projects");
  if (!UUID_RE.test(id)) notFound();

  const data = await loadProjectChangeOrdersPage(session, id);
  if (!data) notFound();
  const { project } = data;
  // 発生日の初期値(日本時間の今日)。サーバーで決めて渡す(画面の側で作ると、表示がずれることがある)
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());

  return (
    <>
      <p className="hidden rounded border-2 border-slate-400 p-4 text-[14px] font-bold text-slate-800 print:block">
        この画面は原価を含むため、印刷できません。
      </p>
      <div className="flex min-h-screen flex-1 flex-col bg-slate-50 print:hidden">
        <main className="flex flex-1 flex-col gap-3 px-4 py-3">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <Link href={`/pc/projects/${id}`} className="text-[12px] font-bold text-blue-800 underline">
                ← 案件の詳細へ戻る
              </Link>
              <h1 className="mt-1 text-[22px] font-black leading-tight text-slate-950">追加工事・仕様変更の台帳</h1>
              <p className="mt-0.5 text-[12px] text-slate-600">
                {project.name}
                {project.customerName ? `・${project.customerName}` : ""}
              </p>
            </div>
            <Link
              href={`/pc/projects/${id}/actuals`}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-[12px] font-bold text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              施工中の予実を開く
            </Link>
          </header>

          {data.schemaMissing ? (
            <p role="alert" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
              <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
              台帳を保存する場所が、まだデータベースに用意されていません(migration 0023 が未適用)。適用されるまで使えません。
            </p>
          ) : (
            <ChangeOrderLedger projectId={id} contractYen={project.contractYen} rows={data.rows} today={today} />
          )}
        </main>
      </div>
    </>
  );
}
