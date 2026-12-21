"use client";

import { useState } from "react";
import { Eraser } from "lucide-react";
import { CATEGORY_LABEL, STEP_MIN, formatTime, timeOptions, type ReportRow, type WorkCategory } from "@/features/factory-report/timeline";
import type { PlanItem, Process, QuickRow } from "@/features/factory-report/sample-masters";

/** 30 分のマス 1 つに入っている内容(行の、時刻と作業量を除いた部分) */
type Cell = Pick<ReportRow, "jobNo" | "processNo" | "content" | "unit" | "category" | "unexpected" | "memo"> & {
  /** もとの行(作業量を引き継ぐため)。新しく塗ったマスは null */
  srcId: string | null;
};

const cellKey = (c: Cell) => JSON.stringify([c.jobNo, c.processNo, c.content, c.category, c.unexpected, c.memo]);

/** 行を、30 分ごとのマスに開く */
export function rowsToCells(rows: ReportRow[], slots: number[]): (Cell | null)[] {
  return slots.map((t) => {
    const r = rows.find((x) => x.start <= t && t < x.end);
    return r
      ? { jobNo: r.jobNo, processNo: r.processNo, content: r.content, unit: r.unit, category: r.category, unexpected: r.unexpected, memo: r.memo, srcId: r.id }
      : null;
  });
}

/** マスを行に戻す。同じ内容が続くマスは 1 行にまとめる。作業量は、もとの行の分を 1 回だけ引き継ぐ */
export function cellsToRows(cells: (Cell | null)[], slots: number[], before: ReportRow[]): ReportRow[] {
  const used = new Set<string>();
  const out: ReportRow[] = [];
  let i = 0;
  while (i < cells.length) {
    const first = cells[i];
    if (!first) {
      i++;
      continue;
    }
    let j = i;
    const sources: string[] = [];
    while (j < cells.length && cells[j] && cellKey(cells[j]!) === cellKey(first)) {
      const src = cells[j]!.srcId;
      if (src && !sources.includes(src)) sources.push(src);
      j++;
    }
    const fresh = sources.filter((id) => !used.has(id));
    fresh.forEach((id) => used.add(id));
    const amounts = fresh.map((id) => before.find((r) => r.id === id)?.quantity ?? null).filter((q): q is number => q !== null);
    out.push({
      id: fresh[0] ?? crypto.randomUUID(),
      start: slots[i]!,
      end: slots[j - 1]! + STEP_MIN,
      jobNo: first.jobNo,
      processNo: first.processNo,
      content: first.content,
      quantity: amounts.length > 0 ? amounts.reduce((a, b) => a + b, 0) : null,
      unit: first.unit,
      category: first.category,
      unexpected: first.unexpected,
      memo: first.memo,
    });
    i = j;
  }
  return out;
}

type Brush = { key: string; label: string; sub?: string; cell: Cell } | { key: "erase"; label: string; sub?: undefined; cell: null };

/** マスの色(ほかの画面と同じ: 通常=青 / 手直し=赤 / 手待ち=橙 / 間接=紫 / 休憩=緑) */
const FILL: Record<WorkCategory, string> = {
  normal: "border-blue bg-blue-bg text-blue",
  rework: "border-red bg-red-bg text-red",
  waiting: "border-amber bg-amber-bg text-amber",
  indirect: "border-purple bg-purple-bg text-purple",
  break: "border-teal bg-teal-bg text-teal",
};
const BRUSH_ON: Record<WorkCategory, string> = {
  normal: "border-blue bg-blue text-white",
  rework: "border-red bg-red text-white",
  waiting: "border-amber bg-amber text-white",
  indirect: "border-purple bg-purple text-white",
  break: "border-teal bg-teal text-white",
};

/**
 * 時間割を塗る入力。上で作業を 1 つ選び、その作業をした時間のマス(30 分ごと)を押す。
 * 作業量は、下でまとめて入れる。
 */
export function Timetable({
  rows,
  onChange,
  clockIn,
  clockOut,
  plan,
  processes,
  quickRows,
}: {
  rows: ReportRow[];
  onChange: (next: ReportRow[]) => void;
  clockIn: number;
  clockOut: number;
  plan: PlanItem[];
  processes: Process[];
  quickRows: QuickRow[];
}) {
  const [brushKey, setBrushKey] = useState<string | null>(null);
  const slots = timeOptions(clockIn, clockOut - STEP_MIN);
  const cells = rowsToCells(rows, slots);

  const brushes: Brush[] = [
    ...plan.flatMap((item): Brush[] => {
      const proc = processes.find((p) => p.no === item.processNo);
      if (!proc) return [];
      return [
        {
          key: `plan-${item.jobNo}-${proc.no}`,
          label: proc.name,
          sub: item.jobNo,
          cell: { jobNo: item.jobNo, processNo: proc.no, content: proc.name, unit: proc.unit, category: "normal", unexpected: false, memo: "", srcId: null },
        },
      ];
    }),
    ...quickRows.map(
      (q): Brush => ({
        key: `quick-${q.key}`,
        label: q.label,
        cell: { jobNo: null, processNo: null, content: q.content, unit: "", category: q.category, unexpected: false, memo: "", srcId: null },
      }),
    ),
    { key: "erase", label: "消す", cell: null },
  ];
  const brush = brushes.find((b) => b.key === brushKey) ?? null;

  function paint(index: number) {
    if (!brush) return;
    const current = cells[index] ?? null;
    // 同じ作業のマスをもう一度押したら、消す
    const same = brush.cell !== null && current !== null && cellKey(current) === cellKey(brush.cell);
    const next = cells.map((c, i) => (i === index ? (same ? null : brush.cell) : c));
    const outside = rows.filter((r) => r.end <= clockIn || r.start >= clockOut);
    onChange([...outside, ...cellsToRows(next, slots, rows)]);
  }

  const amountRows = rows.filter((r) => r.processNo !== null && r.category !== "waiting").sort((a, b) => a.start - b.start);

  return (
    <div className="space-y-3">
      {/* 作業を選ぶ欄は、時間割を見ている間だけ上に付いてくる */}
      <div className="space-y-3 md:grid md:grid-cols-[17rem_1fr] md:items-start md:gap-4 md:space-y-0">
      <div className="sticky top-0 z-10 -mx-1 md:top-2 md:mx-0 rounded-btn border-2 border-navy/40 bg-white p-2.5 shadow-md">
        <div className="mb-1.5 flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-navy text-[12px] font-extrabold text-white">1</span>
          <span className="text-[14px] font-extrabold text-navy">作業を選ぶ</span>
          <span className="text-[11px] text-ink-3">{brush ? `いま: ${brush.label}` : "まだ選んでいません"}</span>
        </div>
        <div role="group" aria-label="作業を選ぶ" className="grid grid-cols-3 gap-1.5 md:grid-cols-2">
          {brushes.map((b) => {
            const on = brushKey === b.key;
            const tone = b.cell ? (on ? BRUSH_ON[b.cell.category] : FILL[b.cell.category]) : on ? "border-ink bg-ink text-white" : "border-line bg-graybg text-ink-2";
            return (
              <button
                key={b.key}
                type="button"
                data-brush={b.key}
                aria-pressed={on}
                onClick={() => setBrushKey(on ? null : b.key)}
                className={`flex min-h-[46px] flex-col items-center justify-center rounded-btn border-2 px-1 text-center leading-tight md:min-h-[54px] ${tone}`}
              >
                <span className="inline-flex items-center gap-1 text-[13px] font-extrabold md:text-[15px]">
                  {b.key === "erase" && <Eraser aria-hidden className="h-4 w-4" />}
                  {b.label}
                </span>
                {b.sub && <span className="text-[10px] font-bold opacity-80">{b.sub}</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center gap-2 px-1">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-navy text-[12px] font-extrabold text-white">2</span>
          <span className="text-[14px] font-extrabold text-navy">その作業をした時間を押す</span>
          <span className="text-[11px] text-ink-3">1 マス 30 分</span>
        </div>
        <ol className="overflow-hidden rounded-btn border border-navy/40 bg-white">
          {slots.map((t, i) => {
            const c = cells[i] ?? null;
            const sameAsPrev = c !== null && cells[i - 1] != null && cellKey(cells[i - 1]!) === cellKey(c);
            return (
              <li key={t} className={`flex items-stretch ${i > 0 ? (t % 60 === 0 ? "border-t-2 border-line" : "border-t border-dashed border-line") : ""}`}>
                <span className={`flex w-[3.6rem] flex-shrink-0 items-center justify-center bg-graybg text-[13px] font-bold md:w-[4.5rem] md:text-[16px] ${t % 60 === 0 ? "text-navy" : "text-ink-3"}`}>
                  {formatTime(t)}
                </span>
                <button
                  type="button"
                  data-slot={t}
                  disabled={!brush}
                  aria-label={`${formatTime(t)} から 30 分: ${c ? c.content : "空き"}`}
                  onClick={() => paint(i)}
                  className={`flex min-h-[46px] flex-1 items-center gap-2 border-l-[6px] px-3 text-left md:min-h-[52px] ${c ? FILL[c.category] : "border-transparent bg-white text-ink-3"}`}
                >
                  {c ? (
                    <>
                      <span className={`text-[14px] font-extrabold md:text-[17px] ${sameAsPrev ? "opacity-60" : ""}`}>{c.content}</span>
                      {c.jobNo && <span className="text-[11px] font-bold opacity-80">{c.jobNo}</span>}
                      {c.category !== "normal" && c.category !== "break" && <span className="text-[11px] font-bold opacity-80">{CATEGORY_LABEL[c.category]}</span>}
                      {c.unexpected && <span className="text-[11px] font-bold opacity-80">突発</span>}
                    </>
                  ) : (
                    <span className="text-[12px]">{brush ? "押すと入ります" : ""}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
        {!brush && <p className="mt-1.5 px-1 text-[12px] font-bold text-amber">先に、上で作業を 1 つ選んでください。</p>}
      </div>

      </div>

      {amountRows.length > 0 && (
        <div>
          <div className="mb-1.5 flex items-center gap-2 px-1">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-navy text-[12px] font-extrabold text-white">3</span>
            <span className="text-[14px] font-extrabold text-navy">できた数を入れる</span>
          </div>
          <ul className="space-y-2">
            {amountRows.map((r) => {
              // 目安のうち、まだ入れていない分(同じ作業が 2 回に分かれても、二重に数えない)
              const planned = plan.find((p) => p.jobNo === r.jobNo && p.processNo === r.processNo)?.quantity;
              const entered = rows.filter((x) => x.jobNo === r.jobNo && x.processNo === r.processNo).reduce((sum, x) => sum + (x.quantity ?? 0), 0);
              const target = planned !== undefined && planned - entered > 0 ? planned - entered : undefined;
              const id = `amount-${r.id}`;
              return (
                <li key={r.id} className="panel flex flex-wrap items-center gap-2 px-3 py-2">
                  <label htmlFor={id} className="min-w-0 flex-1 text-[13px] font-bold text-ink">
                    <span className="block text-[11px] font-bold text-ink-3">
                      {formatTime(r.start)} 〜 {formatTime(r.end)}
                    </span>
                    {r.content}
                  </label>
                  {r.quantity === null && target !== undefined && (
                    <button
                      type="button"
                      onClick={() => onChange(rows.map((x) => (x.id === r.id ? { ...x, quantity: target } : x)))}
                      className="min-h-[44px] rounded-btn border-2 border-purple bg-purple-bg px-3 text-[13px] font-extrabold text-purple"
                    >
                      目安の {target}
                    </button>
                  )}
                  <select
                    id={id}
                    value={r.quantity === null ? "" : r.quantity}
                    onChange={(e) => onChange(rows.map((x) => (x.id === r.id ? { ...x, quantity: e.target.value === "" ? null : Number(e.target.value) } : x)))}
                    className="input min-h-[44px] w-[5.5rem] text-center text-[16px] font-extrabold text-purple"
                  >
                    <option value="">--</option>
                    {r.quantity !== null && !Number.isInteger(r.quantity) && <option value={r.quantity}>{r.quantity}</option>}
                    {Array.from({ length: 201 }, (_, n) => n).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <span className="w-12 text-[12px] text-ink-2">{r.unit}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
