import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight, CircleAlert, CircleCheck } from "lucide-react";
import { requireSession } from "@/server/auth/session";
import { canUseProjectBudgets } from "@/features/project-budgets/queries";
import { BUDGET_CATEGORIES, BUDGET_CATEGORY_LABEL, signedYen } from "@/features/project-budgets/calc";
import { loadProjectCompletionPage } from "@/features/project-completion/queries";
import { COMPLETION_POINT_LABEL, calcCompletion, signedPt } from "@/features/project-completion/calc";
import { CompletionControls } from "./CompletionClient";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const yen = (n: number) => `¥${Math.round(n).toLocaleString("ja-JP")}`;
const n0 = (n: number | null) => (n === null ? "—" : Math.round(n).toLocaleString("ja-JP"));
const pct = (n: number | null) => (n === null ? "—" : `${n.toFixed(1)}%`);
/** 原価が増えたら赤、減ったら緑(符号の文字も必ず付ける) */
const costTone = (n: number) => (n > 0 ? "text-rose-700" : n < 0 ? "text-emerald-700" : "text-slate-500");
/** 粗利率が下がったら赤、上がったら緑 */
const marginTone = (n: number) => (n < 0 ? "text-rose-700" : n > 0 ? "text-emerald-700" : "text-slate-500");

/**
 * 完工の比較(見積時・実行予算・施工中の見込み・実績 の 4 時点)と、最終原価の確定。
 *
 * 出典: さくら株式会社様への提案資料「予実原価管理」の「④ 完工」。
 * 原価を扱うので、事務 / 管理者 / system だけが開ける(RLS・DB の関数でも同じ制限)。
 * 印刷しても原価は出ない(お客様に間違って渡さないため)。
 * 表は読むだけなので、サーバーで描く。押す所(確定・取り消し)だけを画面の側の部品にしている。
 */
export default async function ProjectCompletionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  if (!canUseProjectBudgets(session.role)) redirect("/pc/projects");
  if (!UUID_RE.test(id)) notFound();

  const data = await loadProjectCompletionPage(session, id);
  if (!data) notFound();
  const { project, confirmed, input } = data;
  const totals = calcCompletion(input);
  const final = totals.byPoint.final;
  const estimate = totals.byPoint.estimate;
  const saleYen = input.contractYen + input.additionalYen;
  const costMovedYen = confirmed ? data.liveFinalYen - totals.total.finalYen : 0;
  const saleMovedYen = confirmed ? data.liveAdditionalYen - input.additionalYen : 0;
  const finalLabel = confirmed ? "実績(最終原価)" : "実績(いまの発生済み)";

  const th = "border-b border-slate-300 px-2 py-1.5 text-[11px] font-bold text-slate-700 whitespace-nowrap";
  const td = "border-b border-slate-200 px-2 py-2 align-middle text-[12px]";
  const tdNum = `${td} text-right tabular-nums whitespace-nowrap`;
  const foot = "px-2 py-1.5 text-right text-[12px] tabular-nums whitespace-nowrap";
  const noteBox = "flex items-start gap-2 rounded-md border px-3 py-2 text-[12px]";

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
              <h1 className="mt-1 text-[22px] font-black leading-tight text-slate-950">完工の比較</h1>
              <p className="mt-0.5 text-[12px] text-slate-600">
                {project.name}
                {project.customerName ? `・${project.customerName}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/pc/projects/${id}/actuals`}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-[12px] font-bold text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                施工中の予実を開く
              </Link>
              <Link
                href={`/pc/projects/${id}/changes`}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-[12px] font-bold text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                追加工事の台帳を開く
              </Link>
            </div>
          </header>

          {data.schemaMissing ? (
            <p role="alert" className={`${noteBox} border-amber-300 bg-amber-50 text-amber-900`}>
              <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
              完工の記録を保存する場所が、まだデータベースに用意されていません(migration 0024 が未適用)。適用されるまで使えません。
            </p>
          ) : (
            <>
              {/* ---------- いまの状態 ---------- */}
              {confirmed ? (
                <p role="status" className={`${noteBox} border-emerald-300 bg-emerald-50 font-bold text-emerald-900`}>
                  <CircleCheck className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
                  最終原価は確定済みです(
                  {new Date(confirmed.at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", dateStyle: "medium", timeStyle: "short" })}
                  )。下の数字は、確定した時点の写しです。
                </p>
              ) : (
                <p role="note" className={`${noteBox} border-amber-300 bg-amber-50 text-amber-900`}>
                  <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
                  <span>
                    <strong>まだ確定していません。</strong>下の数字は、いまの発生済みの原価で出した下書きです。工事が終わり、請求が出そろったら、下の「最終原価を確定する」を押してください。
                  </span>
                </p>
              )}
              {confirmed && (costMovedYen !== 0 || saleMovedYen !== 0) && (
                <p role="note" className={`${noteBox} border-rose-300 bg-rose-50 text-rose-900`}>
                  <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
                  <span>
                    <strong>確定のあとに、数字が動いています。</strong>
                    {costMovedYen !== 0 && ` 発生済みの原価 ${signedYen(costMovedYen)} 円。`}
                    {saleMovedYen !== 0 && ` 合意済みの追加請求 ${signedYen(saleMovedYen)} 円。`} 反映するには、下で確定を取り消してから、もう一度確定してください。
                  </span>
                </p>
              )}
              {totals.total.budgetYen === null && (
                <p role="note" className={`${noteBox} border-amber-300 bg-amber-50 text-amber-900`}>
                  <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
                  <span>
                    この案件には実行予算がありません。見積時・実行予算の欄は「—」になります。
                    <Link href={`/pc/projects/${id}/budget`} className="ml-1 font-bold underline">
                      実行予算を作る
                    </Link>
                  </span>
                </p>
              )}
              {totals.total.forecastYen === null && (
                <p role="note" className={`${noteBox} border-slate-200 bg-white text-slate-800`}>
                  <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
                  <span>
                    施工中の見込みは、まだ残っていません(「—」になります)。施工中の予実で「残りの見込みを保存する」を押すと、その時点の「完成時の予想」がここに並びます。
                  </span>
                </p>
              )}
              {data.laborEstimatedYen > 0 && (
                <p role="note" className={`${noteBox} border-amber-300 bg-amber-50 text-amber-900`}>
                  <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
                  実績の労務費のうち {yen(data.laborEstimatedYen)} は概算です(時給が入っていない人の分を、実行予算の労務単価の平均で計算)。時給を入れると、正確な金額になります。
                </p>
              )}

              {/* ---------- 上の 4 つの数字 ---------- */}
              <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <Figure
                  label="売上(税抜)"
                  value={yen(saleYen)}
                  sub={input.additionalYen > 0 ? `受注 ${yen(input.contractYen)} + 合意済みの追加 ${yen(input.additionalYen)}` : "受注金額(追加請求はありません)"}
                />
                <Figure
                  label={confirmed ? "最終原価" : "いまの発生済みの原価"}
                  value={yen(totals.total.finalYen)}
                  sub={totals.totalGap.vsBudgetYen === null ? "実行予算はありません" : `実行予算との差 ${signedYen(totals.totalGap.vsBudgetYen)} 円`}
                  subTone={totals.totalGap.vsBudgetYen === null ? undefined : costTone(totals.totalGap.vsBudgetYen)}
                />
                <Figure
                  label={confirmed ? "実績粗利" : "いまの粗利(下書き)"}
                  value={yen(final.profitYen ?? 0)}
                  sub={estimate.profitYen === null ? "見積時の粗利はありません" : `見積時 ${yen(estimate.profitYen)}`}
                  subTone={(final.profitYen ?? 0) < 0 ? "text-rose-700" : undefined}
                  strong
                />
                <Figure
                  label={confirmed ? "実績粗利率" : "いまの粗利率(下書き)"}
                  value={pct(final.marginPct)}
                  sub={estimate.marginPct === null ? "見積時の粗利率はありません" : `見積時 ${pct(estimate.marginPct)}`}
                  strong
                />
              </dl>

              {/* ---------- 粗利率の動き ---------- */}
              <section aria-labelledby="margin-flow-title" className="rounded-lg border border-slate-200 bg-white">
                <h2 id="margin-flow-title" className="border-b border-slate-200 px-4 py-2.5 text-[14px] font-black text-slate-950">
                  粗利率の動き(どの段階で下がったか)
                </h2>
                <ol className="flex flex-wrap items-stretch gap-2 px-4 py-3">
                  {totals.points.map((p, i) => (
                    <li key={p.point} className="flex min-w-[170px] flex-1 items-stretch gap-2">
                      {i > 0 && <ArrowRight className="h-4 w-4 flex-shrink-0 self-center text-slate-400" aria-hidden />}
                      <div className={`flex-1 rounded-md border px-3 py-2 ${p.point === "final" ? "border-2 border-[#1a3a6a]" : "border-slate-200"}`}>
                        <p className="text-[11px] font-bold text-slate-600">{p.point === "final" ? finalLabel : COMPLETION_POINT_LABEL[p.point]}</p>
                        <p className="text-[20px] font-black tabular-nums text-slate-950">{pct(p.marginPct)}</p>
                        <p className={`text-[11px] font-bold tabular-nums ${p.marginDeltaPt === null ? "text-slate-500" : marginTone(p.marginDeltaPt)}`}>
                          {p.marginPct === null ? "数字がありません" : p.marginDeltaPt === null ? "はじめの数字" : `前の段階から ${signedPt(p.marginDeltaPt)}`}
                        </p>
                        <p className="mt-0.5 text-[11px] tabular-nums text-slate-600">粗利 {p.profitYen === null ? "—" : yen(p.profitYen)}</p>
                      </div>
                    </li>
                  ))}
                </ol>
                <p className="px-4 pb-2 text-[11px] text-slate-600">
                  粗利率 = 粗利 ÷ 売上。見積時・実行予算は受注金額、施工中の見込み・実績は「受注金額 + 合意済みの追加請求」を売上にしています。
                </p>
              </section>

              {/* ---------- 4 時点の表 ---------- */}
              <section aria-labelledby="four-point-title" className="rounded-lg border border-slate-200 bg-white">
                <h2 id="four-point-title" className="border-b border-slate-200 px-4 py-2.5 text-[14px] font-black text-slate-950">
                  費目ごとの 4 時点の比較
                  {data.budgetVersion !== null && <span className="ml-2 text-[11px] font-bold text-slate-600">実行予算は 第 {data.budgetVersion} 版</span>}
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[880px] border-collapse">
                    <caption className="sr-only">費目ごとの、見積時・実行予算・施工中の見込み・実績の原価と、実績との差</caption>
                    <thead className="bg-slate-50">
                      <tr>
                        <th scope="col" className={`${th} min-w-[120px] text-left`}>費目</th>
                        <th scope="col" className={`${th} text-right`}>見積時</th>
                        <th scope="col" className={`${th} text-right`}>実行予算</th>
                        <th scope="col" className={`${th} text-right`}>施工中の見込み</th>
                        <th scope="col" className={`${th} bg-blue-50 text-right`}>{finalLabel}</th>
                        <th scope="col" className={`${th} border-l border-slate-300 text-right`}>見積時との差</th>
                        <th scope="col" className={`${th} text-right`}>実行予算との差</th>
                      </tr>
                    </thead>
                    <tbody>
                      {BUDGET_CATEGORIES.map((c) => {
                        const r = input.byCategory[c];
                        const g = totals.gaps[c];
                        return (
                          <tr key={c}>
                            <th scope="row" className={`${td} text-left font-bold text-slate-950`}>{BUDGET_CATEGORY_LABEL[c]}</th>
                            <td className={`${tdNum} text-slate-700`}>{n0(r.estimateYen)}</td>
                            <td className={`${tdNum} text-slate-700`}>{n0(r.budgetYen)}</td>
                            <td className={`${tdNum} text-slate-700`}>{n0(r.forecastYen)}</td>
                            <td className={`${tdNum} bg-blue-50/40 font-bold text-slate-950`}>{n0(r.finalYen)}</td>
                            <td className={`${tdNum} border-l border-slate-200 font-bold ${g.vsEstimateYen === null ? "text-slate-500" : costTone(g.vsEstimateYen)}`}>
                              {g.vsEstimateYen === null ? "—" : signedYen(g.vsEstimateYen)}
                            </td>
                            <td className={`${tdNum} font-bold ${g.vsBudgetYen === null ? "text-slate-500" : costTone(g.vsBudgetYen)}`}>
                              {g.vsBudgetYen === null ? "—" : signedYen(g.vsBudgetYen)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50">
                        <th scope="row" className="px-2 py-1.5 text-left text-[12px] font-black text-slate-950">原価合計</th>
                        <td className={`${foot} font-bold text-slate-900`}>{n0(totals.total.estimateYen)}</td>
                        <td className={`${foot} font-bold text-slate-900`}>{n0(totals.total.budgetYen)}</td>
                        <td className={`${foot} font-bold text-slate-900`}>{n0(totals.total.forecastYen)}</td>
                        <td className={`${foot} font-black text-slate-950`}>{n0(totals.total.finalYen)}</td>
                        <td className={`${foot} border-l border-slate-300 font-black ${totals.totalGap.vsEstimateYen === null ? "text-slate-500" : costTone(totals.totalGap.vsEstimateYen)}`}>
                          {totals.totalGap.vsEstimateYen === null ? "—" : signedYen(totals.totalGap.vsEstimateYen)}
                        </td>
                        <td className={`${foot} font-black ${totals.totalGap.vsBudgetYen === null ? "text-slate-500" : costTone(totals.totalGap.vsBudgetYen)}`}>
                          {totals.totalGap.vsBudgetYen === null ? "—" : signedYen(totals.totalGap.vsBudgetYen)}
                        </td>
                      </tr>
                      <tr className="bg-slate-50">
                        <th scope="row" className="px-2 py-1.5 text-left text-[12px] font-bold text-slate-800">売上(税抜)</th>
                        {totals.points.map((p) => (
                          <td key={p.point} className={`${foot} text-slate-800`}>{n0(p.saleYen)}</td>
                        ))}
                        <td colSpan={2} className="border-l border-slate-300" />
                      </tr>
                      <tr className="bg-slate-50">
                        <th scope="row" className="px-2 py-1.5 text-left text-[12px] font-bold text-slate-800">粗利</th>
                        {totals.points.map((p) => (
                          <td key={p.point} className={`${foot} font-bold ${p.profitYen !== null && p.profitYen < 0 ? "text-rose-700" : "text-slate-900"}`}>{n0(p.profitYen)}</td>
                        ))}
                        <td colSpan={2} className="border-l border-slate-300" />
                      </tr>
                      <tr className="bg-slate-50">
                        <th scope="row" className="px-2 py-1.5 text-left text-[12px] font-bold text-slate-800">粗利率</th>
                        {totals.points.map((p) => (
                          <td key={p.point} className={`${foot} font-black text-slate-950`}>{pct(p.marginPct)}</td>
                        ))}
                        <td colSpan={2} className="border-l border-slate-300" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <p className="px-4 py-2 text-[11px] text-slate-600">
                  差は「実績 − 見積時」「実績 − 実行予算」です。原価が増えると +(赤)、減ると −(緑)で出ます。施工中の見込みは、最後に「残りの見込み」を保存した時点の、完成時の予想です。
                </p>
              </section>

              {/* ---------- 差が出た所 ---------- */}
              <section aria-labelledby="gap-title" className="rounded-lg border border-slate-200 bg-white px-4 py-3">
                <h2 id="gap-title" className="text-[14px] font-black text-slate-950">
                  実行予算から差が出た所
                </h2>
                {totals.total.budgetYen === null ? (
                  <p className="mt-1 text-[12px] text-slate-600">実行予算が無いので、比べられません。</p>
                ) : totals.gapRanking.length === 0 ? (
                  <p className="mt-1 text-[12px] text-slate-600">どの費目も、実行予算どおりです。</p>
                ) : (
                  <ul className="mt-1.5 flex flex-col gap-1">
                    {totals.gapRanking.map((g) => (
                      <li key={g.category} className="flex flex-wrap items-baseline gap-2 text-[13px]">
                        <span className="min-w-[4.5em] font-bold text-slate-950">{BUDGET_CATEGORY_LABEL[g.category]}</span>
                        <span className={`font-black tabular-nums ${costTone(g.vsBudgetYen ?? 0)}`}>{signedYen(g.vsBudgetYen ?? 0)} 円</span>
                        <span className="text-[12px] text-slate-600">
                          実行予算 {n0(input.byCategory[g.category].budgetYen)} → 実績 {n0(input.byCategory[g.category].finalYen)}
                          {(g.vsBudgetYen ?? 0) > 0 ? "(予算を超えました)" : "(予算より少なく済みました)"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <CompletionControls projectId={id} confirmed={confirmed} openChangeCount={data.openChangeCount} />
            </>
          )}
        </main>
      </div>
    </>
  );
}

function Figure({ label, value, sub, subTone, strong }: { label: string; value: string; sub?: string; subTone?: string; strong?: boolean }) {
  return (
    <div className={`rounded-lg border bg-white px-4 py-3 ${strong ? "border-2 border-[#1a3a6a]" : "border-slate-200"}`}>
      <dt className="text-[11px] font-bold text-slate-600">{label}</dt>
      <dd className="mt-0.5 text-[20px] font-black tabular-nums text-slate-950">{value}</dd>
      {sub && <dd className={`mt-0.5 text-[11px] font-bold ${subTone ?? "text-slate-600"}`}>{sub}</dd>}
    </div>
  );
}
