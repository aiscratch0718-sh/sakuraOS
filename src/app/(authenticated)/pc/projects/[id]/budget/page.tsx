import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { requireSession } from "@/server/auth/session";
import { canUseProjectBudgets, loadProjectBudgetPage } from "@/features/project-budgets/queries";
import { BudgetEditor, CreateBudgetButton } from "./BudgetClient";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 実行予算(受注した見積の積算を引き継ぎ、見積時と並べて、版として確定する)。
 *
 * 出典: さくら株式会社様への提案資料「予実原価管理」の「② 受注: 実行予算の策定」。
 * 原価を扱うので、事務 / 管理者 / system だけが開ける(RLS・DB の関数でも同じ制限)。
 * 印刷しても原価は出ない(お客様に間違って渡さないため。見積作成の画面と同じ扱い)。
 */
export default async function ProjectBudgetPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ version?: string }>;
}) {
  const { id } = await params;
  const { version } = await searchParams;
  const session = await requireSession();
  if (!canUseProjectBudgets(session.role)) redirect("/pc/projects");
  if (!UUID_RE.test(id)) notFound();

  const wanted = version && /^\d{1,4}$/.test(version) ? Number(version) : null;
  const data = await loadProjectBudgetPage(session, id, wanted);
  if (!data) notFound();
  const { project, versions, current, sourceEstimate } = data;
  const latest = versions[0] ?? null;
  const hasDraft = versions.some((v) => v.status === "draft");

  return (
    <>
      {/* 原価を含むので、印刷するとこの案内だけが出る */}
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
              <h1 className="mt-1 text-[22px] font-black leading-tight text-slate-950">実行予算</h1>
              <p className="mt-0.5 text-[12px] text-slate-600">
                {project.name}
                {project.customerName ? `・${project.customerName}` : ""}
              </p>
            </div>
            {versions.length > 0 && (
              <nav aria-label="実行予算の版" className="flex flex-wrap items-center gap-1.5">
                {[...versions].reverse().map((v) => {
                  const active = current?.id === v.id;
                  return (
                    <Link
                      key={v.id}
                      href={`/pc/projects/${id}/budget?version=${v.version}`}
                      aria-current={active ? "page" : undefined}
                      className={`rounded-full border px-3 py-1.5 text-[12px] font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                        active ? "border-[#1a3a6a] bg-[#1a3a6a] text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      第 {v.version} 版({v.status === "confirmed" ? "確定" : "作成中"})
                    </Link>
                  );
                })}
              </nav>
            )}
          </header>

          {data.schemaMissing ? (
            <p role="alert" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
              <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
              実行予算を保存する場所が、まだデータベースに用意されていません(migration 0021 が未適用)。適用されるまで使えません。
            </p>
          ) : !current ? (
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <h2 className="text-[15px] font-black text-slate-950">まだ実行予算がありません</h2>
              <p className="mt-1.5 max-w-[60em] text-[13px] leading-relaxed text-slate-700">
                受注した見積の積算(材料・人工・現場経費)をそのまま引き継いで、実行予算を作ります。打ち直しは要りません。
                見積時の数字は残したまま、横に実行予算を並べて、変えた所と理由を残せます。
              </p>
              {sourceEstimate ? (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <CreateBudgetButton projectId={id} label="見積から実行予算を作る" />
                  <span className="text-[12px] text-slate-600">
                    元にする見積: {sourceEstimate.estimateNo ?? "(番号なし)"}・{sourceEstimate.title}
                  </span>
                </div>
              ) : (
                <p role="note" className="mt-3 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                  <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
                  この案件には、受注した見積がありません。見積の画面で契約を記録すると、実行予算を作れるようになります。
                </p>
              )}
            </section>
          ) : (
            <BudgetEditor
              key={`${current.id}:${current.status}`}
              projectId={id}
              budget={current}
              initialLines={data.lines}
              previous={data.previous}
              canCreateNext={!hasDraft && latest?.id === current.id && current.status === "confirmed"}
            />
          )}
        </main>
      </div>
    </>
  );
}
