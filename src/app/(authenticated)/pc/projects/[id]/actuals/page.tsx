import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { requireSession } from "@/server/auth/session";
import { canUseProjectBudgets } from "@/features/project-budgets/queries";
import { loadProjectActualsPage } from "@/features/project-actuals/queries";
import { laborActual } from "@/features/project-actuals/calc";
import { ActualsEditor } from "./ActualsClient";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 施工中の予実(発生済みの原価 + 残りの見込み = 完成時の予想。見積時・実行予算と比べる)。
 *
 * 出典: さくら株式会社様への提案資料「予実原価管理」の「③ 施工: 実績原価の集計・予実管理」。
 * 原価を扱うので、事務 / 管理者 / system だけが開ける(RLS・DB の関数でも同じ制限)。
 * 印刷しても原価は出ない(お客様に間違って渡さないため)。
 */
export default async function ProjectActualsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  if (!canUseProjectBudgets(session.role)) redirect("/pc/projects");
  if (!UUID_RE.test(id)) notFound();

  const data = await loadProjectActualsPage(session, id);
  if (!data) notFound();
  const { project, budget, facts } = data;
  const labor = laborActual(facts, budget?.laborRateYen ?? null);
  const contractYen = budget?.contractYen ?? project.contractYen ?? 0;

  return (
    <>
      <p className="hidden rounded border-2 border-slate-400 p-4 text-[14px] font-bold text-slate-800 print:block">
        この画面は原価・粗利を含むため、印刷できません。
      </p>
      <div className="flex min-h-screen flex-1 flex-col bg-slate-50 print:hidden">
        <main className="flex flex-1 flex-col gap-3 px-4 py-3">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <Link href={`/pc/projects/${id}`} className="text-[12px] font-bold text-blue-800 underline">
                ← 案件の詳細へ戻る
              </Link>
              <h1 className="mt-1 text-[22px] font-black leading-tight text-slate-950">施工中の予実</h1>
              <p className="mt-0.5 text-[12px] text-slate-600">
                {project.name}
                {project.customerName ? `・${project.customerName}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/pc/projects/${id}/changes`}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-[12px] font-bold text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                追加工事の台帳を開く
              </Link>
              <Link
                href={`/pc/projects/${id}/budget`}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-[12px] font-bold text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                実行予算を開く
              </Link>
            </div>
          </header>

          {data.schemaMissing ? (
            <p role="alert" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
              <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
              予実を保存する場所が、まだデータベースに用意されていません(migration 0021・0022・0024 のどれかが未適用)。適用されるまで使えません。
            </p>
          ) : (
            <>
              {!budget && (
                <p role="note" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                  <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
                  <span>
                    この案件には、まだ実行予算がありません。発生済みの原価と残りの見込みは見られますが、予算との比較は出ません。
                    <Link href={`/pc/projects/${id}/budget`} className="ml-1 font-bold underline">
                      実行予算を作る
                    </Link>
                  </span>
                </p>
              )}
              {budget && budget.status === "draft" && (
                <p role="note" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                  <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
                  実行予算 第 {budget.version} 版は、まだ確定していません(作成中の数字と比べています)。
                </p>
              )}
              <ActualsEditor
                projectId={id}
                contractYen={contractYen}
                budget={budget ? { version: budget.version, byCategory: budget.byCategory, laborRateYen: budget.laborRateYen } : null}
                facts={facts}
                labor={labor}
                initialRemaining={data.remaining}
                forecastUpdatedAt={data.forecastUpdatedAt}
                changes={data.changes}
              />
            </>
          )}
        </main>
      </div>
    </>
  );
}
