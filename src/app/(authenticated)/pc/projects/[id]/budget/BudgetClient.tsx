"use client";

/**
 * 実行予算の入力(見積時と実行予算を並べる表)。
 *
 * - 見積から引き継いだ行: 数量・原価単価・理由だけを変えられる(行は消せない。やめる行は数量を 0 にする)
 * - 「行を足す」で、費目ごとに行を足せる(外注費など、見積に無かったもの)
 * - 金額はここで計算して見せるだけ。保存するのは数量・原価単価・理由(合計は DB の値から計算し直す)
 * - 差額は色だけでなく、+ / − の文字でも示す
 */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Lock, Plus, X } from "lucide-react";
import { createProjectBudget, saveProjectBudget } from "@/features/project-budgets/actions";
import {
  BUDGET_CATEGORIES,
  BUDGET_CATEGORY_LABEL,
  MAX_BUDGET_LINES,
  MAX_REASON_LENGTH,
  calcBudget,
  isChanged,
  signedYen,
  type BudgetCategory,
  type BudgetLine,
} from "@/features/project-budgets/calc";
import type { BudgetVersion } from "@/features/project-budgets/queries";

const yen = (n: number) => `¥${Math.round(n).toLocaleString("ja-JP")}`;
const n0 = (n: number) => Math.round(n).toLocaleString("ja-JP");
const qtyText = (n: number) => n.toLocaleString("ja-JP", { maximumFractionDigits: 2 });
const pct = (n: number | null) => (n === null ? "—" : `${n.toFixed(1)}%`);
/** 原価が増えたら赤、減ったら緑(符号の文字も必ず付ける) */
const diffTone = (n: number) => (n > 0 ? "text-rose-700" : n < 0 ? "text-emerald-700" : "text-slate-500");

const primaryBtn =
  "inline-flex items-center gap-1.5 rounded-md bg-[#1a3a6a] px-3.5 py-2 text-[13px] font-bold text-white hover:bg-[#13304f] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const subBtn =
  "inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-[13px] font-bold text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50";
const inputCls =
  "w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[12px] text-slate-950 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 aria-[invalid=true]:border-rose-600";

export function CreateBudgetButton({ projectId, label }: { projectId: string; label: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        className={primaryBtn}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const res = await createProjectBudget({ projectId });
            if (!res.ok) return setError(res.error);
            router.replace(`/pc/projects/${projectId}/budget?version=${res.version}`);
            router.refresh();
          })
        }
      >
        <Plus className="h-4 w-4" aria-hidden />
        {pending ? "作っています…" : label}
      </button>
      {error && (
        <p role="alert" className="text-[12px] font-bold text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function BudgetEditor({
  projectId,
  budget,
  initialLines,
  previous,
  canCreateNext,
}: {
  projectId: string;
  budget: BudgetVersion;
  initialLines: BudgetLine[];
  previous: { version: number; costByLineKey: Record<string, number> } | null;
  canCreateNext: boolean;
}) {
  const router = useRouter();
  const editable = budget.status === "draft";
  const [lines, setLines] = useState<BudgetLine[]>(initialLines);
  const [dirty, setDirty] = useState(false);
  const [askConfirm, setAskConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const totals = useMemo(() => calcBudget(lines, budget.contractYen), [lines, budget.contractYen]);
  const changedCount = useMemo(() => lines.filter(isChanged).length, [lines]);
  const noReasonCount = useMemo(() => lines.filter((l) => isChanged(l) && l.reason.trim() === "").length, [lines]);

  const patch = (key: string, part: Partial<BudgetLine>) => {
    setLines((prev) => prev.map((l) => (l.lineKey === key ? { ...l, ...part } : l)));
    setDirty(true);
    setMessage(null);
  };
  const addLine = (category: BudgetCategory) => {
    if (lines.length >= MAX_BUDGET_LINES) return setError(`明細は ${MAX_BUDGET_LINES} 行までです。`);
    setLines((prev) => [
      ...prev,
      { lineKey: crypto.randomUUID(), category, name: "", spec: "", unit: "式", estimateQty: null, estimateUnitCostYen: null, qty: 1, unitCostYen: 0, reason: "" },
    ]);
    setDirty(true);
    setMessage(null);
  };
  const removeLine = (key: string) => {
    setLines((prev) => prev.filter((l) => l.lineKey !== key));
    setDirty(true);
  };

  const save = (confirm: boolean) =>
    startTransition(async () => {
      setError(null);
      setFieldErrors({});
      setMessage(null);
      const res = await saveProjectBudget({
        projectId,
        budgetId: budget.id,
        confirm,
        lines: lines.map((l) => ({
          lineKey: l.lineKey,
          category: l.category,
          name: l.name,
          spec: l.spec,
          unit: l.unit,
          qty: Number.isFinite(l.qty) ? l.qty : 0,
          unitCostYen: Number.isFinite(l.unitCostYen) ? l.unitCostYen : 0,
          reason: l.reason,
        })),
      });
      setAskConfirm(false);
      if (!res.ok) {
        setError(res.error);
        setFieldErrors(res.fieldErrors ?? {});
        return;
      }
      setDirty(false);
      setMessage(res.confirmed ? `実行予算 第 ${res.version} 版を確定しました。` : "実行予算を保存しました(まだ確定していません)。");
      router.refresh();
    });

  const colCount = previous ? 10 : 9;
  const th = "border-b border-slate-300 px-2 py-1.5 text-left text-[11px] font-bold text-slate-700 whitespace-nowrap";
  const td = "border-b border-slate-200 px-2 py-1.5 align-middle text-[12px]";
  const tdNum = `${td} text-right tabular-nums whitespace-nowrap`;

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
      {!editable && (
        <div role="note" className="flex flex-wrap items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-[12px] text-slate-700">
          <Lock className="h-4 w-4 flex-shrink-0 text-slate-500" aria-hidden />
          <span>
            第 {budget.version} 版は確定済みです
            {budget.confirmedAt ? `(${new Date(budget.confirmedAt).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" })})` : ""}
            。確定した版は書き換えられません。
          </span>
          {canCreateNext && <CreateBudgetButton projectId={projectId} label={`この版を写して 第 ${budget.version + 1} 版を作る`} />}
        </div>
      )}

      {/* ---------- 上の 4 つの数字 ---------- */}
      <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Figure label="受注金額(税抜)" value={yen(budget.contractYen)} sub="案件の請負金額" />
        <Figure
          label="見積時の予定原価"
          value={yen(totals.estimateCostYen)}
          sub={`予定粗利 ${yen(totals.estimateProfitYen)}(${pct(totals.estimateMarginPct)})`}
        />
        <Figure
          label={`実行予算(第 ${budget.version} 版)`}
          value={yen(totals.budgetCostYen)}
          sub={`見積時との差 ${signedYen(totals.diffYen)} 円`}
          subTone={diffTone(totals.diffYen)}
        />
        <Figure
          label="予算上の粗利"
          value={yen(totals.budgetProfitYen)}
          sub={`粗利率 ${pct(totals.budgetMarginPct)}(見積時 ${pct(totals.estimateMarginPct)})`}
          strong
        />
      </dl>

      {/* ---------- 見積時と実行予算の比較 ---------- */}
      <section aria-labelledby="budget-table-title" className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
          <h2 id="budget-table-title" className="text-[14px] font-black text-slate-950">
            見積時と実行予算の比較
          </h2>
          <p className="text-[12px] text-slate-600">
            見積時から変えた行 {changedCount} 行
            {editable && noReasonCount > 0 ? `(うち理由が空 ${noReasonCount} 行)` : ""}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] border-collapse">
            <caption className="sr-only">費目ごとの、見積時の原価と実行予算の原価</caption>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" rowSpan={2} className={`${th} min-w-[200px]`}>
                  項目
                </th>
                <th scope="colgroup" colSpan={3} className={`${th} border-l border-slate-300 text-center`}>
                  見積時
                </th>
                <th scope="colgroup" colSpan={3} className={`${th} border-l border-slate-300 bg-blue-50 text-center`}>
                  実行予算
                </th>
                <th scope="col" rowSpan={2} className={`${th} border-l border-slate-300 text-right`}>
                  差額
                </th>
                {previous && (
                  <th scope="col" rowSpan={2} className={`${th} text-right`}>
                    第 {previous.version} 版
                  </th>
                )}
                <th scope="col" rowSpan={2} className={`${th} min-w-[220px]`}>
                  変えた理由
                </th>
              </tr>
              <tr>
                <th scope="col" className={`${th} border-l border-slate-300 text-right`}>数量</th>
                <th scope="col" className={`${th} text-right`}>原価単価</th>
                <th scope="col" className={`${th} text-right`}>原価</th>
                <th scope="col" className={`${th} border-l border-slate-300 bg-blue-50 text-right`}>数量</th>
                <th scope="col" className={`${th} bg-blue-50 text-right`}>原価単価</th>
                <th scope="col" className={`${th} bg-blue-50 text-right`}>原価</th>
              </tr>
            </thead>
            {BUDGET_CATEGORIES.map((cat) => {
              const rows = lines.map((l, i) => ({ l, i })).filter((r) => r.l.category === cat);
              const sub = totals.byCategory[cat];
              return (
                <tbody key={cat}>
                  <tr className="bg-slate-100">
                    <th scope="rowgroup" colSpan={3} className="border-b border-slate-300 px-2 py-1.5 text-left text-[12px] font-black text-slate-900">
                      <span className="mr-3">{BUDGET_CATEGORY_LABEL[cat]}</span>
                      {editable && (
                        <button
                          type="button"
                          onClick={() => addLine(cat)}
                          className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-bold text-blue-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        >
                          <Plus className="h-3 w-3" aria-hidden />
                          {BUDGET_CATEGORY_LABEL[cat]}の行を足す
                        </button>
                      )}
                    </th>
                    <td className="border-b border-slate-300 px-2 py-1.5 text-right text-[12px] font-bold tabular-nums text-slate-900">{n0(sub.estimateYen)}</td>
                    <td colSpan={2} className="border-b border-l border-slate-300 px-2 py-1.5" />
                    <td className="border-b border-slate-300 px-2 py-1.5 text-right text-[12px] font-black tabular-nums text-slate-950">{n0(sub.budgetYen)}</td>
                    <td className={`border-b border-l border-slate-300 px-2 py-1.5 text-right text-[12px] font-bold tabular-nums ${diffTone(sub.diffYen)}`}>
                      {signedYen(sub.diffYen)}
                    </td>
                    <td colSpan={previous ? 2 : 1} className="border-b border-slate-300 px-2 py-1.5" />
                  </tr>
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={colCount} className={`${td} text-slate-500`}>
                        {BUDGET_CATEGORY_LABEL[cat]}の行はありません。
                      </td>
                    </tr>
                  )}
                  {rows.map(({ l, i }) => {
                    const r = totals.lines[i]!;
                    const added = l.estimateQty === null;
                    const changed = isChanged(l);
                    const label = l.name || `${BUDGET_CATEGORY_LABEL[cat]}の新しい行`;
                    const prevCost = previous ? previous.costByLineKey[l.lineKey] : undefined;
                    return (
                      <tr key={l.lineKey} className={changed ? "bg-amber-50/50" : undefined}>
                        <th scope="row" className={`${td} text-left font-normal`}>
                          {added && editable ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                aria-label="足した行の項目名"
                                aria-invalid={!!fieldErrors[`lines.${i}.name`]}
                                placeholder={cat === "subcontract" ? "協力会社名・内容" : "項目名"}
                                maxLength={120}
                                value={l.name}
                                onChange={(e) => patch(l.lineKey, { name: e.target.value })}
                                className={inputCls}
                              />
                              <button
                                type="button"
                                onClick={() => removeLine(l.lineKey)}
                                aria-label={`${label}を消す`}
                                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden />
                              </button>
                            </div>
                          ) : (
                            <>
                              <span className="font-bold text-slate-950">{l.name}</span>
                              {l.spec && <span className="ml-1.5 text-[11px] text-slate-600">{l.spec}</span>}
                            </>
                          )}
                          {added && <span className="ml-0 mt-0.5 inline-block rounded bg-blue-100 px-1.5 text-[10px] font-bold text-blue-900">実行予算で追加</span>}
                          {fieldErrors[`lines.${i}.name`] && <span className="block text-[11px] font-bold text-rose-700">{fieldErrors[`lines.${i}.name`]}</span>}
                        </th>
                        <td className={`${tdNum} border-l border-slate-200 text-slate-600`}>
                          {l.estimateQty === null ? "—" : `${qtyText(l.estimateQty)}${l.unit ? ` ${l.unit}` : ""}`}
                        </td>
                        <td className={`${tdNum} text-slate-600`}>{l.estimateUnitCostYen === null ? "—" : n0(l.estimateUnitCostYen)}</td>
                        <td className={`${tdNum} text-slate-700`}>{r.estimateCostYen === null ? "—" : n0(r.estimateCostYen)}</td>
                        <td className={`${tdNum} border-l border-slate-200`}>
                          {editable ? (
                            <input
                              type="number"
                              inputMode="decimal"
                              min={0}
                              step="any"
                              aria-label={`${label} の実行予算の数量`}
                              aria-invalid={!!fieldErrors[`lines.${i}.qty`]}
                              value={Number.isFinite(l.qty) ? l.qty : ""}
                              onChange={(e) => patch(l.lineKey, { qty: e.target.value === "" ? Number.NaN : Number(e.target.value) })}
                              className={`${inputCls} min-w-[64px] text-right tabular-nums`}
                            />
                          ) : (
                            `${qtyText(l.qty)}${l.unit ? ` ${l.unit}` : ""}`
                          )}
                        </td>
                        <td className={tdNum}>
                          {editable ? (
                            <input
                              type="number"
                              inputMode="decimal"
                              min={0}
                              step="any"
                              aria-label={`${label} の実行予算の原価単価`}
                              aria-invalid={!!fieldErrors[`lines.${i}.unitCostYen`]}
                              value={Number.isFinite(l.unitCostYen) ? l.unitCostYen : ""}
                              onChange={(e) => patch(l.lineKey, { unitCostYen: e.target.value === "" ? Number.NaN : Number(e.target.value) })}
                              className={`${inputCls} min-w-[88px] text-right tabular-nums`}
                            />
                          ) : (
                            n0(l.unitCostYen)
                          )}
                        </td>
                        <td className={`${tdNum} font-bold text-slate-950`}>{n0(r.budgetCostYen)}</td>
                        <td className={`${tdNum} border-l border-slate-200 font-bold ${diffTone(r.diffYen)}`}>{signedYen(r.diffYen)}</td>
                        {previous && <td className={`${tdNum} text-slate-600`}>{prevCost === undefined ? "—" : n0(prevCost)}</td>}
                        <td className={td}>
                          {editable ? (
                            <input
                              type="text"
                              aria-label={`${label} を変えた理由`}
                              aria-invalid={!!fieldErrors[`lines.${i}.reason`]}
                              placeholder={changed ? "例: 人工の見直し / 仕入単価の改定" : ""}
                              maxLength={MAX_REASON_LENGTH}
                              value={l.reason}
                              onChange={(e) => patch(l.lineKey, { reason: e.target.value })}
                              className={inputCls}
                            />
                          ) : (
                            <span className="text-slate-800">{l.reason || (changed ? "(理由なし)" : "")}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              );
            })}
            <tfoot>
              <tr className="bg-slate-50">
                <th scope="row" colSpan={3} className="px-2 py-2 text-left text-[13px] font-black text-slate-950">
                  原価合計
                </th>
                <td className="px-2 py-2 text-right text-[13px] font-bold tabular-nums text-slate-900">{n0(totals.estimateCostYen)}</td>
                <td colSpan={2} className="border-l border-slate-300" />
                <td className="px-2 py-2 text-right text-[13px] font-black tabular-nums text-slate-950">{n0(totals.budgetCostYen)}</td>
                <td className={`border-l border-slate-300 px-2 py-2 text-right text-[13px] font-black tabular-nums ${diffTone(totals.diffYen)}`}>
                  {signedYen(totals.diffYen)}
                </td>
                <td colSpan={previous ? 2 : 1} />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="px-4 py-2 text-[11px] text-slate-600">
          差額は「実行予算 − 見積時」です。原価が増えると +(赤)、減ると −(緑)で出ます。見積から引き継いだ行は消せません。やめる行は数量を 0
          にしてください。
        </p>
      </section>

      {/* ---------- 保存・確定 ---------- */}
      {editable && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
          <button type="button" className={subBtn} disabled={pending} onClick={() => save(false)}>
            {pending && !askConfirm ? "保存しています…" : "途中で保存する"}
          </button>
          {!askConfirm ? (
            <button type="button" className={primaryBtn} disabled={pending || lines.length === 0} onClick={() => setAskConfirm(true)}>
              実行予算 第 {budget.version} 版として確定する
            </button>
          ) : (
            <div role="group" aria-label="確定の確認" className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2">
              <span className="text-[12px] font-bold text-amber-900">
                確定すると、第 {budget.version} 版は書き換えられなくなります(直すときは次の版を作ります)。
                {noReasonCount > 0 ? `理由が空の行が ${noReasonCount} 行あります。` : ""}
              </span>
              <button type="button" className={primaryBtn} disabled={pending} onClick={() => save(true)}>
                {pending ? "確定しています…" : "確定する"}
              </button>
              <button type="button" className={subBtn} disabled={pending} onClick={() => setAskConfirm(false)}>
                やめる
              </button>
            </div>
          )}
          <p aria-live="polite" className="text-[12px] text-slate-600">
            {dirty ? "保存していない変更があります" : "保存済み"}
          </p>
        </div>
      )}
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
