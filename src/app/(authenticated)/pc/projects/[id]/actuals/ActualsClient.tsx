"use client";

/**
 * 施工中の予実(費目ごとに 見積時・実行予算・発生済み・残りの見込み・完成時の予想 を並べる)。
 *
 * - 発生済みは読むだけ(日報・仕入の請求・領収書から集めた数字)。ここで入れるのは「残りの見込み」とメモだけ
 * - 完成時の予想と粗利は、入力に合わせてその場で計算して見せる(保存するのは残りの見込みとメモ)
 * - 予算との差は色だけでなく、+ / − の文字でも示す
 * - 追加工事の台帳で「合意済み」になった追加請求額は、売上に足して粗利を出す(協議中・未定の分は足さない)
 */
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck } from "lucide-react";
import { saveProjectForecast } from "@/features/project-actuals/actions";
import {
  MAX_FORECAST_NOTE_LENGTH,
  calcActuals,
  remainingFromBudget,
  type ActualFacts,
  type LaborActual,
} from "@/features/project-actuals/calc";
import { BUDGET_CATEGORIES, BUDGET_CATEGORY_LABEL, signedYen, type BudgetCategory } from "@/features/project-budgets/calc";
import type { ChangeOrderSummary } from "@/features/project-change-orders/calc";

const yen = (n: number) => `¥${Math.round(n).toLocaleString("ja-JP")}`;
const n0 = (n: number | null) => (n === null ? "—" : Math.round(n).toLocaleString("ja-JP"));
const pct = (n: number | null) => (n === null ? "—" : `${n.toFixed(1)}%`);
/** 予算より増えたら赤、減ったら緑(符号の文字も必ず付ける) */
const diffTone = (n: number) => (n > 0 ? "text-rose-700" : n < 0 ? "text-emerald-700" : "text-slate-500");

const primaryBtn =
  "inline-flex items-center gap-1.5 rounded-md bg-[#1a3a6a] px-3.5 py-2 text-[13px] font-bold text-white hover:bg-[#13304f] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const subBtn =
  "inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-[13px] font-bold text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50";
const inputCls =
  "w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[12px] text-slate-950 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 aria-[invalid=true]:border-rose-600";

type Remaining = Record<BudgetCategory, { yen: number; note: string }>;

export function ActualsEditor({
  projectId,
  contractYen,
  budget,
  facts,
  labor,
  initialRemaining,
  forecastUpdatedAt,
  changes,
}: {
  projectId: string;
  contractYen: number;
  budget: { version: number; byCategory: Record<BudgetCategory, { estimateYen: number; budgetYen: number }>; laborRateYen: number | null } | null;
  facts: ActualFacts;
  labor: LaborActual;
  initialRemaining: Remaining;
  forecastUpdatedAt: string | null;
  /** 追加工事・仕様変更の台帳のまとめ(台帳がまだ使えない環境では null) */
  changes: ChangeOrderSummary | null;
}) {
  const router = useRouter();
  const [remaining, setRemaining] = useState<Remaining>(initialRemaining);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const actual: Record<BudgetCategory, number> = useMemo(
    () => ({
      labor: labor.yen,
      subcontract: facts.subcontractYen,
      material: facts.materialYen,
      expense: facts.expenseSupplierYen + facts.expenseReceiptYen,
    }),
    [labor.yen, facts],
  );
  /** 売上の見込み = 受注金額 + 合意済みの追加請求 */
  const agreedYen = changes?.agreedBillingYen ?? 0;
  const saleYen = contractYen + agreedYen;
  const openChanges = changes ? changes.pendingCount + changes.undecidedCount : 0;
  const totals = useMemo(
    () =>
      calcActuals({
        contractYen: saleYen,
        budget: budget?.byCategory ?? null,
        actual,
        remaining: Object.fromEntries(BUDGET_CATEGORIES.map((c) => [c, remaining[c].yen])) as Record<BudgetCategory, number>,
      }),
    [saleYen, budget, actual, remaining],
  );

  /** 発生済みの数字が、何から集まったか(費目の名前の下に小さく出す) */
  const source: Record<BudgetCategory, string> = {
    labor:
      labor.hours > 0
        ? `日報 ${labor.hours.toFixed(1)} 時間(${labor.manDays.toFixed(1)} 人工)`
        : "日報はまだありません",
    subcontract: "仕入の請求(協力会社)",
    material: "仕入の請求(材料)",
    expense: "仕入の請求(リース・雑費)+ 領収書",
  };

  const patch = (c: BudgetCategory, part: Partial<{ yen: number; note: string }>) => {
    setRemaining((prev) => ({ ...prev, [c]: { ...prev[c], ...part } }));
    setDirty(true);
    setMessage(null);
  };
  const fillFromBudget = () => {
    if (!budget) return;
    setRemaining((prev) => {
      const next = { ...prev };
      for (const c of BUDGET_CATEGORIES) next[c] = { ...prev[c], yen: remainingFromBudget(budget.byCategory[c].budgetYen, actual[c]) };
      return next;
    });
    setDirty(true);
    setMessage(null);
  };

  const save = () =>
    startTransition(async () => {
      setError(null);
      setFieldErrors({});
      setMessage(null);
      const res = await saveProjectForecast({
        projectId,
        rows: BUDGET_CATEGORIES.map((c) => ({
          category: c,
          remainingYen: Number.isFinite(remaining[c].yen) ? remaining[c].yen : 0,
          note: remaining[c].note,
        })),
      });
      if (!res.ok) {
        setError(res.error);
        setFieldErrors(res.fieldErrors ?? {});
        return;
      }
      setDirty(false);
      setMessage("残りの見込みを保存しました。");
      router.refresh();
    });

  const th = "border-b border-slate-300 px-2 py-1.5 text-[11px] font-bold text-slate-700 whitespace-nowrap";
  const td = "border-b border-slate-200 px-2 py-2 align-middle text-[12px]";
  const tdNum = `${td} text-right tabular-nums whitespace-nowrap`;
  const t = totals.total;

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-[12px] font-bold text-rose-900">
          <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="flex items-start gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-[12px] font-bold text-emerald-900">
          <CircleCheck className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          {message}
        </p>
      )}
      {labor.estimatedYen > 0 && (
        <p role="note" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          労務費のうち {yen(labor.estimatedYen)} は概算です。時給が入っていない {facts.laborUnratedPeople} 名の {labor.estimatedManDays.toFixed(1)} 人工を、実行予算の労務単価の平均(1
          人工 {yen(budget?.laborRateYen ?? 0)})で計算しています。時給を入れると、正確な金額に切り替わります。
        </p>
      )}
      {labor.cannotEstimate && (
        <p role="note" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          時給が入っていない {facts.laborUnratedPeople} 名の日報({labor.estimatedManDays.toFixed(1)} 人工)は、労務費に入っていません。実行予算に労務費の行があると概算できます。
        </p>
      )}

      {/* ---------- 上の 4 つの数字 ---------- */}
      <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Figure
          label={agreedYen > 0 ? "売上の見込み(税抜)" : "受注金額(税抜)"}
          value={yen(saleYen)}
          sub={
            agreedYen > 0
              ? `受注 ${yen(contractYen)} + 合意済みの追加 ${yen(agreedYen)}`
              : budget
                ? `実行予算 第 ${budget.version} 版 ${yen(t.budgetYen ?? 0)}`
                : "実行予算はまだありません"
          }
        />
        <Figure
          label="発生済みの原価"
          value={yen(t.actualYen)}
          sub={totals.spentPct === null ? "日報・仕入の請求・領収書から集計" : `実行予算の ${pct(totals.spentPct)} を使用`}
        />
        <Figure
          label="完成時の予想原価"
          value={yen(t.forecastYen)}
          sub={t.diffYen === null ? `残りの見込み ${yen(t.remainingYen)}` : `予算との差 ${signedYen(t.diffYen)} 円`}
          subTone={t.diffYen === null ? undefined : diffTone(t.diffYen)}
        />
        <Figure
          label="完成時の予想粗利"
          value={yen(totals.forecastProfitYen)}
          sub={`粗利率 ${pct(totals.forecastMarginPct)}${totals.budgetMarginPct === null ? "" : `(実行予算 ${pct(totals.budgetMarginPct)})`}`}
          subTone={totals.forecastProfitYen < 0 ? "text-rose-700" : undefined}
          strong
        />
      </dl>

      {/* ---------- 追加工事・仕様変更(台帳のまとめ) ---------- */}
      {changes && changes.count > 0 && (
        <p
          role="note"
          className={`flex items-start gap-2 rounded-md border px-3 py-2 text-[12px] ${
            changes.undecidedCount > 0 ? "border-rose-300 bg-rose-50 text-rose-900" : "border-slate-200 bg-white text-slate-800"
          }`}
        >
          <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          <span>
            <strong>追加工事・仕様変更 {changes.count} 件</strong>(追加原価 {yen(changes.costYen)})。合意済みの追加請求 {yen(agreedYen)} は、売上に足しています。
            {openChanges > 0 && (
              <>
                {" "}
                まだ合意していない分が {openChanges} 件あり{changes.undecidedCount > 0 ? `(うち請求額が未定 ${changes.undecidedCount} 件)` : ""}、売上には足していません。
              </>
            )}{" "}
            追加原価は、これから発生する分を「残りの見込み」に入れてください(発生した分は、自動で「発生済み」に入ります)。
            <Link href={`/pc/projects/${projectId}/changes`} className="ml-1 font-bold underline">
              台帳を開く
            </Link>
          </span>
        </p>
      )}

      {/* ---------- 費目ごとの予実 ---------- */}
      <section aria-labelledby="actuals-table-title" className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
          <h2 id="actuals-table-title" className="text-[14px] font-black text-slate-950">
            費目ごとの予実と、完成時の予想
          </h2>
          <button type="button" className={subBtn} disabled={!budget || pending} onClick={fillFromBudget}>
            予算の残りを入れる
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse">
            <caption className="sr-only">費目ごとの、見積時・実行予算・発生済み・残りの見込み・完成時の予想</caption>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className={`${th} min-w-[190px] text-left`}>費目</th>
                <th scope="col" className={`${th} text-right`}>見積時</th>
                <th scope="col" className={`${th} text-right`}>実行予算</th>
                <th scope="col" className={`${th} border-l border-slate-300 text-right`}>発生済み</th>
                <th scope="col" className={`${th} bg-blue-50 text-right`}>残りの見込み</th>
                <th scope="col" className={`${th} text-right`}>完成時の予想</th>
                <th scope="col" className={`${th} border-l border-slate-300 text-right`}>予算との差</th>
                <th scope="col" className={`${th} min-w-[200px] text-left`}>メモ</th>
              </tr>
            </thead>
            <tbody>
              {BUDGET_CATEGORIES.map((c, i) => {
                const r = totals.byCategory[c];
                const label = BUDGET_CATEGORY_LABEL[c];
                return (
                  <tr key={c}>
                    <th scope="row" className={`${td} text-left font-normal`}>
                      <span className="font-bold text-slate-950">{label}</span>
                      <span className="block text-[11px] text-slate-600">{source[c]}</span>
                      {c === "labor" && labor.estimatedYen > 0 && (
                        <span className="mt-0.5 inline-block rounded bg-amber-100 px-1.5 text-[10px] font-bold text-amber-900">うち概算 {yen(labor.estimatedYen)}</span>
                      )}
                    </th>
                    <td className={`${tdNum} text-slate-600`}>{n0(r.estimateYen)}</td>
                    <td className={`${tdNum} text-slate-800`}>{n0(r.budgetYen)}</td>
                    <td className={`${tdNum} border-l border-slate-200 font-bold text-slate-950`}>{n0(r.actualYen)}</td>
                    <td className={`${tdNum} bg-blue-50/40`}>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1000}
                        aria-label={`${label} の残りの見込み(円)`}
                        aria-invalid={!!fieldErrors[`rows.${i}.remainingYen`]}
                        value={Number.isFinite(remaining[c].yen) ? remaining[c].yen : ""}
                        onChange={(e) => patch(c, { yen: e.target.value === "" ? Number.NaN : Number(e.target.value) })}
                        className={`${inputCls} min-w-[110px] text-right tabular-nums`}
                      />
                      {fieldErrors[`rows.${i}.remainingYen`] && <span className="block text-left text-[11px] font-bold text-rose-700">{fieldErrors[`rows.${i}.remainingYen`]}</span>}
                    </td>
                    <td className={`${tdNum} font-bold text-slate-950`}>{n0(r.forecastYen)}</td>
                    <td className={`${tdNum} border-l border-slate-200 font-bold ${r.diffYen === null ? "text-slate-500" : diffTone(r.diffYen)}`}>
                      {r.diffYen === null ? "—" : signedYen(r.diffYen)}
                    </td>
                    <td className={td}>
                      <input
                        type="text"
                        aria-label={`${label} の見込みのメモ`}
                        aria-invalid={!!fieldErrors[`rows.${i}.note`]}
                        placeholder="例: 立管の追加で 2 人工増える見込み"
                        maxLength={MAX_FORECAST_NOTE_LENGTH}
                        value={remaining[c].note}
                        onChange={(e) => patch(c, { note: e.target.value })}
                        className={inputCls}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50">
                <th scope="row" className="px-2 py-2 text-left text-[13px] font-black text-slate-950">原価合計</th>
                <td className="px-2 py-2 text-right text-[13px] tabular-nums text-slate-700">{n0(t.estimateYen)}</td>
                <td className="px-2 py-2 text-right text-[13px] font-bold tabular-nums text-slate-900">{n0(t.budgetYen)}</td>
                <td className="border-l border-slate-300 px-2 py-2 text-right text-[13px] font-black tabular-nums text-slate-950">{n0(t.actualYen)}</td>
                <td className="px-2 py-2 text-right text-[13px] font-bold tabular-nums text-slate-900">{n0(t.remainingYen)}</td>
                <td className="px-2 py-2 text-right text-[13px] font-black tabular-nums text-slate-950">{n0(t.forecastYen)}</td>
                <td className={`border-l border-slate-300 px-2 py-2 text-right text-[13px] font-black tabular-nums ${t.diffYen === null ? "text-slate-500" : diffTone(t.diffYen)}`}>
                  {t.diffYen === null ? "—" : signedYen(t.diffYen)}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="px-4 py-2 text-[11px] text-slate-600">
          完成時の予想 = 発生済み + 残りの見込み。予算との差は「完成時の予想 − 実行予算」で、予算を超えると +(赤)、下回ると −(緑)で出ます。 発生済みは、仕入の請求
          {facts.supplierCount} 件・領収書 {facts.receiptCount} 件と日報から集めています(差し戻された日報は入りません)。
        </p>
      </section>

      {/* ---------- 保存 ---------- */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <button type="button" className={primaryBtn} disabled={pending} onClick={save}>
          {pending ? "保存しています…" : "残りの見込みを保存する"}
        </button>
        <p aria-live="polite" className="text-[12px] text-slate-600">
          {dirty
            ? "保存していない変更があります"
            : forecastUpdatedAt
              ? `最後に保存: ${new Date(forecastUpdatedAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", dateStyle: "medium", timeStyle: "short" })}`
              : "残りの見込みは、まだ保存されていません"}
        </p>
      </div>
    </div>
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
