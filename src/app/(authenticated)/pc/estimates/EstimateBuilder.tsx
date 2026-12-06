"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Plus, RefreshCw, X } from "lucide-react";
import { saveEstimate } from "@/features/estimates/actions";
import {
  DEFAULT_LABOR_MARKUP_PCT,
  DEFAULT_MATERIAL_MARKUP_PCT,
  MAX_LINES,
  calcEstimate,
  formatYen,
  type EstimateTotals,
  type LaborLine,
  type MaterialLine,
} from "@/features/estimates/calc";
import type { CostItemOption, EstimateFormState, LaborRateOption } from "@/features/estimates/queries";
import { ESTIMATE_STATUSES, ESTIMATE_STATUS_LABEL, type EstimateStatus } from "@/features/estimates/status";

type Option = { id: string; name: string };

const MANUAL = "__manual__";
const inputCls =
  "w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[13px] text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100";
const numCls = `${inputCls} text-right tabular-nums`;
const yenCost = (n: number) => `¥${n.toLocaleString("ja-JP", { maximumFractionDigits: 2 })}`;
const toNum = (raw: string) => {
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
};
let keySeq = 0;
const newKey = () => `n${Date.now().toString(36)}${(keySeq++).toString(36)}`;
const shortDate = (ymd: string) => (ymd ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8))}` : "—");

export function EstimateBuilder({
  initial,
  customers,
  projects,
  members,
  costItems,
  laborRates,
  schemaMissing,
}: {
  initial: EstimateFormState;
  customers: Option[];
  projects: Option[];
  members: Option[];
  costItems: CostItemOption[];
  laborRates: LaborRateOption[];
  schemaMissing: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState<EstimateFormState>(initial);
  const [bulkMarkup, setBulkMarkup] = useState(DEFAULT_MATERIAL_MARKUP_PCT);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, startSaving] = useTransition();

  const costById = useMemo(() => new Map(costItems.map((c) => [c.id, c])), [costItems]);
  const categories = useMemo(() => {
    const map = new Map<string, CostItemOption[]>();
    for (const c of costItems) map.set(c.category, [...(map.get(c.category) ?? []), c]);
    return [...map].sort((a, b) => a[0].localeCompare(b[0], "ja"));
  }, [costItems]);

  const totals = useMemo(
    () =>
      calcEstimate({
        materials: form.materials,
        labor: form.labor,
        site: { costPerDayYen: form.siteCostPerDayYen, markupPct: form.siteMarkupPct },
        discountYen: form.discountYen,
        workStart: form.workStart,
        workEnd: form.workEnd,
        taxRate: form.taxRate,
        targetMarginPct: form.targetMarginPct,
      }),
    [form],
  );

  function patch(next: Partial<EstimateFormState>) {
    setForm((f) => ({ ...f, ...next }));
    setDirty(true);
    setNotice(null);
    // 直した欄の「直してください」の表示は消す(材料・人工は、その表の行の表示をまとめて消す)
    setFieldErrors((errors) => {
      const keys = Object.keys(next);
      const rest = Object.entries(errors).filter(([k]) => !keys.some((key) => k === key || k.startsWith(`${key}.`)));
      return rest.length === Object.keys(errors).length ? errors : Object.fromEntries(rest);
    });
  }
  const patchMaterial = (key: string, next: Partial<MaterialLine>) =>
    patch({ materials: form.materials.map((l) => (l.key === key ? { ...l, ...next } : l)) });
  const patchLabor = (key: string, next: Partial<LaborLine>) =>
    patch({ labor: form.labor.map((l) => (l.key === key ? { ...l, ...next } : l)) });

  function chooseMaterial(key: string, value: string) {
    if (value === MANUAL || value === "") {
      patchMaterial(key, { costItemId: null, code: "" });
      return;
    }
    const item = costById.get(value);
    if (!item) return;
    patchMaterial(key, { costItemId: item.id, code: item.code, name: item.name, spec: item.spec, unit: item.unit, unitCostYen: item.costYen });
  }

  function addMaterial() {
    if (form.materials.length + form.labor.length >= MAX_LINES) return;
    patch({
      materials: [
        ...form.materials,
        { key: newKey(), costItemId: null, code: "", name: "", spec: "", unit: "", unitCostYen: 0, qty: 1, markupPct: bulkMarkup },
      ],
    });
  }
  function addLabor() {
    if (form.materials.length + form.labor.length >= MAX_LINES) return;
    const first = laborRates[0];
    patch({
      labor: [
        ...form.labor,
        { key: newKey(), name: first?.name ?? "", unitCostYen: first?.costPerDayYen ?? 0, qty: 1, markupPct: DEFAULT_LABOR_MARKUP_PCT },
      ],
    });
  }

  function save() {
    setError(null);
    setFieldErrors({});
    setNotice(null);
    startSaving(async () => {
      const res = await saveEstimate(form);
      if (!res.ok) {
        setError(res.error);
        setFieldErrors(res.fieldErrors ?? {});
        return;
      }
      setDirty(false);
      if (form.isNew) {
        router.replace(`/pc/estimates/${res.estimateId}?saved=1`);
        return;
      }
      setForm((f) => ({ ...f, estimateNo: res.estimateNo ?? f.estimateNo }));
      setNotice(`保存しました(税込 ${formatYen(res.totalYen)})。`);
      router.refresh();
    });
  }

  const fe = (path: string) => fieldErrors[path];
  const lineError = (prefix: string) => Object.entries(fieldErrors).find(([k]) => k.startsWith(`${prefix}.`))?.[1];
  const canSave = !schemaMissing && !saving;

  return (
    <>
      {/* 原価・粗利はこの画面だけで見る。印刷すると中身の代わりにこの案内だけが出る(お客様に原価が渡らないように) */}
      <p className="hidden rounded border-2 border-slate-400 p-4 text-[14px] font-bold text-slate-800 print:block">
        この画面は原価・粗利を含むため、印刷できません。お客様に出す見積書は「見積書を見る」または「見積書 PDF」から印刷してください。
      </p>
      <div className="flex flex-col gap-3 print:hidden">
        {schemaMissing && (
          <Banner tone="amber" role="alert">
            見積の原価を保存する場所が、まだデータベースに用意されていません(migration 0018 が未適用)。適用されるまで保存はできません。
          </Banner>
        )}
        {error && (
          <Banner tone="rose" role="alert">
            {error}
          </Banner>
        )}
        {notice && (
          <Banner tone="emerald" role="status">
            {notice}
          </Banner>
        )}

        <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-3">
            {/* ---------- 基本情報 ---------- */}
            <Panel title="基本情報">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Field label="お客様" required error={fe("customerId")}>
                  <select value={form.customerId} onChange={(e) => patch({ customerId: e.target.value })} className={inputCls} aria-invalid={!!fe("customerId")}>
                    <option value="">選んでください</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="工事名" required error={fe("title")} className="md:col-span-2">
                  <input value={form.title} maxLength={120} onChange={(e) => patch({ title: e.target.value })} className={inputCls} aria-invalid={!!fe("title")} />
                </Field>
                <Field label="担当" error={fe("staffId")}>
                  <select value={form.staffId} onChange={(e) => patch({ staffId: e.target.value })} className={inputCls}>
                    <option value="">選ばない</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="工事場所" error={fe("siteAddress")} className="col-span-2">
                  <input value={form.siteAddress} maxLength={200} onChange={(e) => patch({ siteAddress: e.target.value })} className={inputCls} />
                </Field>
                <Field label="着工予定" error={fe("workStart")}>
                  <input type="date" value={form.workStart} onChange={(e) => patch({ workStart: e.target.value })} className={inputCls} />
                </Field>
                <Field label="完工予定" error={fe("workEnd")}>
                  <input type="date" value={form.workEnd} onChange={(e) => patch({ workEnd: e.target.value })} className={inputCls} aria-invalid={!!fe("workEnd")} />
                </Field>
                <Field label="案件(任意)" error={fe("projectId")} className="col-span-2">
                  <select value={form.projectId} onChange={(e) => patch({ projectId: e.target.value })} className={inputCls}>
                    <option value="">紐づけない</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="発行日" required error={fe("issueDate")}>
                  <input type="date" value={form.issueDate} onChange={(e) => patch({ issueDate: e.target.value })} className={inputCls} />
                </Field>
                <Field label="有効期限" error={fe("expiryDate")}>
                  <input type="date" value={form.expiryDate} onChange={(e) => patch({ expiryDate: e.target.value })} className={inputCls} aria-invalid={!!fe("expiryDate")} />
                </Field>
                {!form.isNew && (
                  <Field label="状態">
                    <select value={form.status} onChange={(e) => patch({ status: e.target.value as EstimateStatus })} className={inputCls}>
                      {ESTIMATE_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {ESTIMATE_STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                <Field label="備考(見積書に載ります)" error={fe("note")} className="col-span-2 md:col-span-3">
                  <input value={form.note} maxLength={2000} onChange={(e) => patch({ note: e.target.value })} className={inputCls} />
                </Field>
              </div>
              <p className="mt-2 text-[11px] text-slate-600">
                {totals.site.days > 0
                  ? `工期 ${totals.site.days}日間(${shortDate(form.workStart)} 〜 ${shortDate(form.workEnd)})`
                  : "着工予定と完工予定を入れると、工期の日数ぶんの現場経費が入ります。"}
              </p>
            </Panel>

            {/* ---------- 材料 ---------- */}
            <Panel
              title="材料"
              badge={`${form.materials.length}行`}
              actions={
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                  <label htmlFor="bulk-markup">上乗せ率を一括で</label>
                  <input
                    id="bulk-markup"
                    type="number"
                    step={1}
                    value={bulkMarkup}
                    onChange={(e) => setBulkMarkup(toNum(e.target.value))}
                    className={`${numCls} w-[70px]`}
                  />
                  <span>%</span>
                  <button
                    type="button"
                    disabled={form.materials.length === 0}
                    onClick={() => patch({ materials: form.materials.map((l) => ({ ...l, markupPct: bulkMarkup })) })}
                    className={ghostBtn}
                  >
                    全行に適用
                  </button>
                </div>
              }
            >
              {costItems.length === 0 && (
                <p role="note" className="mb-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  原価表にまだ材料がありません。
                  <Link href="/pc/cost-items" className="mx-1 font-bold underline">
                    原価表
                  </Link>
                  から CSV を取り込むと、ここで材料を選べます(手入力もできます)。
                </p>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-[12px]">
                  <caption className="sr-only">材料の明細</caption>
                  <thead className="bg-slate-50 text-[11px] text-slate-600">
                    <tr>
                      <Th className="min-w-[200px]">材料</Th>
                      <Th right>原価単価</Th>
                      <Th right className="w-[90px]">
                        数量
                      </Th>
                      <Th right className="w-[90px]">
                        上乗せ率 %
                      </Th>
                      <Th right>見積単価</Th>
                      <Th right>金額</Th>
                      <Th right>粗利</Th>
                      <Th>
                        <span className="sr-only">操作</span>
                      </Th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {form.materials.map((l, i) => {
                      const r = totals.materials[i]!;
                      const master = l.costItemId ? costById.get(l.costItemId) : undefined;
                      const manual = !l.costItemId;
                      const err = lineError(`materials.${i}`);
                      const label = `材料 ${i + 1} 行目`;
                      return (
                        <tr key={l.key} className={err ? "bg-rose-50" : undefined}>
                          <td className="px-2 py-1.5 align-top">
                            <select
                              value={l.costItemId ?? (l.name || l.unitCostYen > 0 ? MANUAL : "")}
                              onChange={(e) => chooseMaterial(l.key, e.target.value)}
                              aria-label={`${label}の材料`}
                              className={inputCls}
                            >
                              <option value="">材料を選択…</option>
                              <option value={MANUAL}>(原価表に無い材料を手入力)</option>
                              {l.costItemId && !master && <option value={l.costItemId}>{`${l.name} ${l.spec}(原価表から削除済み)`}</option>}
                              {categories.map(([cat, list]) => (
                                <optgroup key={cat} label={cat}>
                                  {list.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name} {c.spec}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                            {manual ? (
                              <div className="mt-1 grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_64px] gap-1">
                                <input value={l.name} maxLength={120} placeholder="品名" aria-label={`${label}の品名`} onChange={(e) => patchMaterial(l.key, { name: e.target.value })} className={inputCls} />
                                <input value={l.spec} maxLength={120} placeholder="規格" aria-label={`${label}の規格`} onChange={(e) => patchMaterial(l.key, { spec: e.target.value })} className={inputCls} />
                                <input value={l.unit} maxLength={20} placeholder="単位" aria-label={`${label}の単位`} onChange={(e) => patchMaterial(l.key, { unit: e.target.value })} className={inputCls} />
                              </div>
                            ) : (
                              <div className="mt-0.5 text-[11px] text-slate-600">
                                {l.code}・{l.unit}
                                {master?.supplier ? `・${master.supplier}` : ""}
                              </div>
                            )}
                            {master && master.costYen !== l.unitCostYen && (
                              <button
                                type="button"
                                onClick={() => patchMaterial(l.key, { unitCostYen: master.costYen })}
                                className="mt-1 inline-flex items-center gap-1 rounded-full border border-amber-500 bg-white px-2 py-0.5 text-[11px] font-bold text-amber-800 hover:bg-amber-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                              >
                                <RefreshCw className="h-3 w-3" aria-hidden />
                                原価表が {yenCost(master.costYen)} に改定。更新する
                              </button>
                            )}
                            {err && <p className="mt-1 text-[11px] font-bold text-rose-700">{err}</p>}
                          </td>
                          <td className="px-2 py-1.5 text-right align-top">
                            {manual ? (
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={l.unitCostYen}
                                aria-label={`${label}の原価単価`}
                                onChange={(e) => patchMaterial(l.key, { unitCostYen: toNum(e.target.value) })}
                                className={`${numCls} w-[100px]`}
                              />
                            ) : (
                              <span className="tabular-nums text-slate-800">
                                {yenCost(l.unitCostYen)}
                                <span className="text-[11px] text-slate-600">/{l.unit}</span>
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <input type="number" min={0} step={0.5} value={l.qty} aria-label={`${label}の数量`} onChange={(e) => patchMaterial(l.key, { qty: toNum(e.target.value) })} className={`${numCls} min-w-[56px]`} />
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <input type="number" step={1} value={l.markupPct} aria-label={`${label}の上乗せ率`} onChange={(e) => patchMaterial(l.key, { markupPct: toNum(e.target.value) })} className={`${numCls} min-w-[56px]`} />
                          </td>
                          <Num>{formatYen(r.unitPriceYen)}</Num>
                          <Num bold>{formatYen(r.amountYen)}</Num>
                          <Num className={r.profitYen < 0 ? "text-rose-700" : "text-emerald-700"}>{formatYen(r.profitYen)}</Num>
                          <td className="px-1 py-1.5 align-top">
                            <RemoveButton label={`${label}を削除`} onClick={() => patch({ materials: form.materials.filter((x) => x.key !== l.key) })} />
                          </td>
                        </tr>
                      );
                    })}
                    {form.materials.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-2 py-4 text-center text-[12px] text-slate-600">
                          まだ材料がありません。「材料を追加」から入れてください。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {fe("materials") && <p className="mt-1 text-[11px] font-bold text-rose-700">{fe("materials")}</p>}
              <button type="button" onClick={addMaterial} className={`${ghostBtn} mt-2`}>
                <Plus className="h-3.5 w-3.5" aria-hidden />
                材料を追加
              </button>
            </Panel>

            {/* ---------- 人工 ---------- */}
            <Panel title="人工(労務)" badge={`${form.labor.length}行`}>
              <div className="overflow-x-auto">
                <table className="w-full text-[12px]">
                  <caption className="sr-only">人工の明細</caption>
                  <thead className="bg-slate-50 text-[11px] text-slate-600">
                    <tr>
                      <Th className="min-w-[200px]">職種</Th>
                      <Th right className="w-[120px]">
                        原価/人工
                      </Th>
                      <Th right className="w-[90px]">
                        人工数
                      </Th>
                      <Th right className="w-[90px]">
                        上乗せ率 %
                      </Th>
                      <Th right>見積単価</Th>
                      <Th right>金額</Th>
                      <Th right>粗利</Th>
                      <Th>
                        <span className="sr-only">操作</span>
                      </Th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {form.labor.map((l, i) => {
                      const r = totals.labor[i]!;
                      const err = lineError(`labor.${i}`);
                      const label = `人工 ${i + 1} 行目`;
                      const known = laborRates.some((x) => x.name === l.name);
                      return (
                        <tr key={l.key} className={err ? "bg-rose-50" : undefined}>
                          <td className="px-2 py-1.5 align-top">
                            <select
                              value={known ? l.name : MANUAL}
                              aria-label={`${label}の職種`}
                              onChange={(e) => {
                                const rate = laborRates.find((x) => x.name === e.target.value);
                                patchLabor(l.key, rate ? { name: rate.name, unitCostYen: rate.costPerDayYen } : { name: "" });
                              }}
                              className={inputCls}
                            >
                              {laborRates.map((x) => (
                                <option key={x.id} value={x.name}>
                                  {x.name}
                                </option>
                              ))}
                              <option value={MANUAL}>(職種を手入力)</option>
                            </select>
                            {!known && (
                              <input value={l.name} maxLength={120} placeholder="職種" aria-label={`${label}の職種名`} onChange={(e) => patchLabor(l.key, { name: e.target.value })} className={`${inputCls} mt-1`} />
                            )}
                            {err && <p className="mt-1 text-[11px] font-bold text-rose-700">{err}</p>}
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <input type="number" min={0} step={100} value={l.unitCostYen} aria-label={`${label}の 1 人工あたりの原価`} onChange={(e) => patchLabor(l.key, { unitCostYen: toNum(e.target.value) })} className={`${numCls} min-w-[96px]`} />
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <input type="number" min={0} step={0.5} value={l.qty} aria-label={`${label}の人工数`} onChange={(e) => patchLabor(l.key, { qty: toNum(e.target.value) })} className={`${numCls} min-w-[56px]`} />
                          </td>
                          <td className="px-2 py-1.5 align-top">
                            <input type="number" step={1} value={l.markupPct} aria-label={`${label}の上乗せ率`} onChange={(e) => patchLabor(l.key, { markupPct: toNum(e.target.value) })} className={`${numCls} min-w-[56px]`} />
                          </td>
                          <Num>{formatYen(r.unitPriceYen)}</Num>
                          <Num bold>{formatYen(r.amountYen)}</Num>
                          <Num className={r.profitYen < 0 ? "text-rose-700" : "text-emerald-700"}>{formatYen(r.profitYen)}</Num>
                          <td className="px-1 py-1.5 align-top">
                            <RemoveButton label={`${label}を削除`} onClick={() => patch({ labor: form.labor.filter((x) => x.key !== l.key) })} />
                          </td>
                        </tr>
                      );
                    })}
                    {form.labor.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-2 py-4 text-center text-[12px] text-slate-600">
                          まだ人工がありません。「人工を追加」から入れてください。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <button type="button" onClick={addLabor} className={`${ghostBtn} mt-2`}>
                <Plus className="h-3.5 w-3.5" aria-hidden />
                人工を追加
              </button>
              <p className="mt-2 text-[11px] text-slate-600">人工の原価は仮の値です(職種ごとの単価のデータ待ち)。行ごとに直せます。</p>
            </Panel>

            {/* ---------- 現場経費・値引き ---------- */}
            <Panel title="現場経費・値引き">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Field label="現場経費 原価/日" error={fe("siteCostPerDayYen")}>
                  <input type="number" min={0} step={100} value={form.siteCostPerDayYen} onChange={(e) => patch({ siteCostPerDayYen: toNum(e.target.value) })} className={`${numCls} min-w-[56px]`} />
                </Field>
                <Field label="上乗せ率 %" error={fe("siteMarkupPct")}>
                  <input type="number" step={1} value={form.siteMarkupPct} onChange={(e) => patch({ siteMarkupPct: toNum(e.target.value) })} className={`${numCls} min-w-[56px]`} />
                </Field>
                <Field label="工期日数 × 単価">
                  <output className={`${inputCls} block bg-slate-50 text-right tabular-nums`}>
                    {totals.site.days}日 × {formatYen(totals.site.unitPriceYen)} = {formatYen(totals.site.amountYen)}
                  </output>
                </Field>
                <Field label="値引き(税抜)" error={fe("discountYen")}>
                  <input type="number" min={0} step={100} value={form.discountYen} onChange={(e) => patch({ discountYen: toNum(e.target.value) })} className={numCls} aria-invalid={!!fe("discountYen")} />
                </Field>
              </div>
              <p className="mt-2 text-[11px] text-slate-600">車両・駐車場・消耗品などを 1 日あたりで計上します。工期が延びると自動で増えます。</p>
            </Panel>
          </div>

          {/* ---------- 利益パネル ---------- */}
          <aside aria-label="この見積の利益" className="xl:sticky xl:top-3">
            <div className="overflow-hidden rounded-xl border-2 border-[#1a3a6a] bg-white">
              <div className="flex items-center justify-between gap-2 bg-[#1a3a6a] px-4 py-3 text-white">
                <span className="text-[13px] font-bold">この見積で受注すると</span>
                <label className="flex items-center gap-1.5 text-[12px]">
                  目標粗利率
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={form.targetMarginPct}
                    onChange={(e) => patch({ targetMarginPct: Math.min(90, Math.max(0, toNum(e.target.value))) })}
                    className="w-[60px] rounded border-0 bg-white px-1.5 py-0.5 text-right text-[13px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-yellow-300"
                  />
                  %
                </label>
              </div>
              <div className="px-4 py-3">
                <ProfitSummary totals={totals} targetPct={form.targetMarginPct} discountYen={form.discountYen} taxRate={form.taxRate} />
                <button
                  type="button"
                  onClick={save}
                  disabled={!canSave}
                  className="mt-3 w-full rounded-md bg-blue-700 px-4 py-2.5 text-[14px] font-bold text-white shadow-sm hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? "保存しています…" : form.isNew ? "見積を保存する" : "変更を保存する"}
                </button>
                <p className="mt-1.5 text-center text-[11px] text-slate-600" aria-live="polite">
                  {dirty ? "保存していない変更があります" : form.isNew ? "まだ保存されていません" : "保存済み"}
                </p>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}

const ghostBtn =
  "inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[12px] font-bold text-blue-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50";

/** 帯グラフの色。色だけに頼らないよう、下の凡例と内訳の表に同じ内容を文字で出す */
const SEGMENTS = [
  { key: "material", label: "材料原価", color: "#7aa7e0" },
  { key: "labor", label: "労務原価", color: "#2568c8" },
  { key: "site", label: "現場経費", color: "#1a3a6a" },
  { key: "profit", label: "粗利", color: "#0d9668" },
] as const;

function ProfitSummary({ totals, targetPct, discountYen, taxRate }: { totals: EstimateTotals; targetPct: number; discountYen: number; taxRate: number }) {
  const whole = Math.max(totals.saleYen, totals.costYen, 1);
  const values = { material: totals.materialCostYen, labor: totals.laborCostYen, site: totals.site.costYen, profit: Math.max(0, totals.profitYen) };
  const reached = totals.marginPct !== null && totals.marginPct >= targetPct;
  const targetLeft = Math.min(99, ((1 - targetPct / 100) * Math.max(0, totals.saleYen)) / whole * 100);
  return (
    <div aria-live="polite">
      <div className="text-[11px] text-slate-600">粗利(利益額)</div>
      <div className={`text-[34px] font-black leading-tight tabular-nums ${totals.profitYen < 0 ? "text-rose-700" : "text-emerald-700"}`}>{formatYen(totals.profitYen)}</div>
      <div className="mb-3 mt-1 flex flex-wrap items-baseline gap-2">
        <b className={`text-[24px] font-black tabular-nums ${reached ? "text-emerald-700" : "text-amber-700"}`}>
          {totals.marginPct === null ? "—" : `${totals.marginPct.toFixed(1)}%`}
        </b>
        <span className="text-[11px] text-slate-600">粗利率</span>
        {totals.marginPct !== null &&
          (reached ? (
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-900">目標 {targetPct}% クリア</span>
          ) : (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">目標まで あと {formatYen(totals.gapToTargetYen)}</span>
          ))}
      </div>

      <div className="relative mb-1.5 mt-5 flex h-[28px] rounded-md bg-slate-100" role="img" aria-label="見積金額の内訳(材料原価・労務原価・現場経費・粗利)">
        {SEGMENTS.map((s) =>
          values[s.key] > 0 ? <i key={s.key} title={`${s.label} ${formatYen(values[s.key])}`} className="block h-full first:rounded-l-md last:rounded-r-md" style={{ width: `${(values[s.key] / whole) * 100}%`, background: s.color }} /> : null,
        )}
        {totals.saleYen > 0 && (
          <span className="absolute -bottom-1 -top-4 w-0 border-l-2 border-dashed border-slate-900" style={{ left: `${targetLeft}%` }}>
            <span className="absolute -top-1 left-1 whitespace-nowrap text-[10px] leading-none text-slate-700">目標</span>
          </span>
        )}
      </div>
      <ul className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-700">
        {SEGMENTS.map((s) => (
          <li key={s.key}>
            <i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm align-[-1px]" style={{ background: s.color }} aria-hidden />
            {s.label}
          </li>
        ))}
      </ul>

      <table className="w-full text-[12px]">
        <caption className="sr-only">材料・人工・経費ごとの見積額・原価・粗利</caption>
        <thead className="bg-slate-50 text-[11px] text-slate-600">
          <tr>
            <th scope="col" className="px-1 py-1 text-left font-bold">
              <span className="sr-only">区分</span>
            </th>
            <th scope="col" className="px-1 py-1 text-right font-bold">見積額</th>
            <th scope="col" className="px-1 py-1 text-right font-bold">原価</th>
            <th scope="col" className="px-1 py-1 text-right font-bold">粗利</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 tabular-nums">
          <SummaryRow label="材料" sale={totals.materialSaleYen} cost={totals.materialCostYen} />
          <SummaryRow label="人工" sale={totals.laborSaleYen} cost={totals.laborCostYen} />
          <SummaryRow label="経費" sale={totals.site.amountYen} cost={totals.site.costYen} />
          {discountYen > 0 && (
            <tr>
              <th scope="row" className="px-1 py-1 text-left font-normal">値引</th>
              <td className="px-1 py-1 text-right">{formatYen(-discountYen)}</td>
              <td />
              <td className="px-1 py-1 text-right">{formatYen(-discountYen)}</td>
            </tr>
          )}
        </tbody>
      </table>

      <dl className="my-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-[13px]">
        <dt>見積金額(税抜)</dt>
        <dd className="text-right font-bold tabular-nums">{formatYen(totals.saleYen)}</dd>
        <dt>消費税 {Math.round(taxRate * 100)}%</dt>
        <dd className="text-right tabular-nums">{formatYen(totals.taxYen)}</dd>
        <dt className="text-[18px] font-black">税込合計</dt>
        <dd className="text-right text-[20px] font-black tabular-nums">{formatYen(totals.totalYen)}</dd>
      </dl>
      {totals.averageMarkupPct !== null && totals.marginPct !== null && (
        <p className="rounded-md bg-slate-50 px-2.5 py-2 text-[12px] text-slate-700">
          原価に平均 <b>{totals.averageMarkupPct.toFixed(1)}%</b> 上乗せ = 粗利率 <b>{totals.marginPct.toFixed(1)}%</b>。上乗せ率と粗利率は同じ数字になりません。
        </p>
      )}
    </div>
  );
}

function SummaryRow({ label, sale, cost }: { label: string; sale: number; cost: number }) {
  return (
    <tr>
      <th scope="row" className="px-1 py-1 text-left font-normal">
        {label}
      </th>
      <td className="px-1 py-1 text-right">{formatYen(sale)}</td>
      <td className="px-1 py-1 text-right">{formatYen(cost)}</td>
      <td className="px-1 py-1 text-right">{formatYen(sale - cost)}</td>
    </tr>
  );
}

function Panel({ title, badge, actions, children }: { title: string; badge?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <h2 className="text-[15px] font-black text-slate-950">{title}</h2>
        {badge && <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-bold text-blue-900">{badge}</span>}
        {actions && <div className="ml-auto">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

function Field({ label, required, error, className, children }: { label: string; required?: boolean; error?: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={`block text-[12px] font-medium text-slate-700 ${className ?? ""}`}>
      <span>
        {label}
        {required && (
          <span className="ml-1 text-rose-700">
            *<span className="sr-only">(必須)</span>
          </span>
        )}
      </span>
      <span className="mt-1 block">{children}</span>
      {error && (
        <span role="alert" className="mt-1 block text-[11px] font-bold text-rose-700">
          {error}
        </span>
      )}
    </label>
  );
}

function Th({ children, right, className }: { children: React.ReactNode; right?: boolean; className?: string }) {
  return (
    <th scope="col" className={`whitespace-nowrap px-2 py-2 font-bold ${right ? "text-right" : "text-left"} ${className ?? ""}`}>
      {children}
    </th>
  );
}

function Num({ children, bold, className }: { children: React.ReactNode; bold?: boolean; className?: string }) {
  return <td className={`whitespace-nowrap px-2 py-2.5 text-right align-top tabular-nums ${bold ? "font-bold text-slate-950" : ""} ${className ?? "text-slate-800"}`}>{children}</td>;
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-rose-50 hover:text-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
    >
      <X className="h-4 w-4" aria-hidden />
    </button>
  );
}

const BANNER: Record<string, string> = {
  amber: "border-amber-300 bg-amber-50 text-amber-900",
  rose: "border-rose-300 bg-rose-50 font-bold text-rose-800",
  emerald: "border-emerald-300 bg-emerald-50 font-bold text-emerald-900",
};

function Banner({ tone, role, children }: { tone: keyof typeof BANNER; role: "alert" | "status"; children: React.ReactNode }) {
  const Icon = tone === "emerald" ? CircleCheck : CircleAlert;
  return (
    <p role={role} className={`flex items-start gap-2 rounded-md border px-3 py-2 text-[12px] ${BANNER[tone]}`}>
      <Icon className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}
