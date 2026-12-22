"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import {
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  STEP_MIN,
  formatHours,
  formatTime,
  timeOptions,
  type ReportRow,
  type WorkCategory,
} from "@/features/factory-report/timeline";
import { needsJobNo, type Job, type Process, type QuickRow } from "@/features/factory-report/sample-masters";

/** 用紙の 1 行。紙と同じで、書いていないマスがあってよい */
export type PaperRow = {
  id: string;
  start: number | null;
  end: number | null;
  jobNo: string | null;
  processNo: number | null;
  /** 作業内容(工程を選ぶと自動で入る。休憩・電話などは、ここを選ぶ) */
  content: string;
  quantity: number | null;
  category: WorkCategory | null;
  unexpected: boolean;
  memo: string[];
};

/** 用紙の行数(紙の作業日報と同じ 12 行) */
export const PAPER_ROWS = 12;

const blankRow = (): PaperRow => ({
  id: crypto.randomUUID(),
  start: null,
  end: null,
  jobNo: null,
  processNo: null,
  content: "",
  quantity: null,
  category: null,
  unexpected: false,
  memo: [],
});

/** 入力済みの行から、用紙の形を作る(足りない分は空の行) */
export function rowsToPaper(rows: ReportRow[]): PaperRow[] {
  const filled: PaperRow[] = rows.map((r) => ({
    id: r.id,
    start: r.start,
    end: r.end,
    jobNo: r.jobNo,
    processNo: r.processNo,
    content: r.content,
    quantity: r.quantity,
    category: r.category,
    unexpected: r.unexpected,
    memo: r.memo ? r.memo.split(" / ") : [],
  }));
  const blanks = Math.max(0, PAPER_ROWS - filled.length);
  return [...filled, ...Array.from({ length: blanks }, blankRow)];
}

/** 開始・終了・作業内容がそろった行か */
export function isComplete(r: PaperRow): boolean {
  return r.start !== null && r.end !== null && r.end > r.start && r.content !== "";
}

/** 書きかけの行(何か書いてあるが、そろっていない)。開始だけの行は、自動で入った時刻なので数えない */
export function isPartial(r: PaperRow): boolean {
  const touched = r.end !== null || r.content !== "" || r.jobNo !== null || r.quantity !== null;
  return touched && !isComplete(r);
}

/** そろった行だけを、日報の行にする(区分に○がなければ「通常」) */
export function paperToRows(paper: PaperRow[], processes: Process[]): ReportRow[] {
  return paper.filter(isComplete).map((r) => {
    const proc = processes.find((p) => p.no === r.processNo);
    return {
      id: r.id,
      start: r.start!,
      end: r.end!,
      jobNo: r.jobNo,
      processNo: r.processNo,
      content: r.content,
      quantity: r.quantity,
      unit: proc?.unit ?? "",
      category: r.category ?? "normal",
      unexpected: r.unexpected,
      memo: r.memo.join(" / "),
    };
  });
}

/**
 * 開始をつなぐ: 1 行目は出勤の時刻、2 行目からは前の行の終了。
 * 日報は空き時間なく書く決まりなので、開始は選ばせない。
 */
export function linkStarts(rows: PaperRow[], clockIn: number, clockOut: number): PaperRow[] {
  const out: PaperRow[] = [];
  rows.forEach((r, i) => {
    const prevEnd = i === 0 ? clockIn : (out[i - 1]!.end ?? null);
    const start = prevEnd !== null && prevEnd < clockOut ? prevEnd : null;
    const end = r.end !== null && start !== null && r.end > start ? r.end : null;
    out.push({ ...r, start, end });
  });
  return out;
}

type Field = "start" | "end" | "jobNo" | "processNo" | "content" | "quantity" | "memo";
type Active = { row: number; field: Field };

const FIELD_LABEL: Record<Field, string> = {
  start: "開始",
  end: "終了",
  jobNo: "工番",
  processNo: "工程No",
  content: "作業内容",
  quantity: "作業量",
  memo: "メモ",
};

/** ○の色(入力のほかの画面と同じ: 通常=青 / 手直し=赤 / 手待ち=橙 / 間接=紫 / 休憩=緑) */
const CIRCLE: Record<WorkCategory, string> = {
  normal: "border-blue bg-blue-bg text-blue",
  rework: "border-red bg-red-bg text-red",
  waiting: "border-amber bg-amber-bg text-amber",
  indirect: "border-purple bg-purple-bg text-purple",
  break: "border-teal bg-teal-bg text-teal",
};

const OPTION = "min-h-[48px] rounded-btn border border-line bg-white px-2 text-[14px] font-bold text-ink";
const OPTION_ON = "min-h-[48px] rounded-btn border border-blue bg-blue px-2 text-[14px] font-bold text-white";

export function PaperSheet({
  rows,
  onChange,
  clockIn,
  clockOut,
  processes,
  jobs,
  quickRows,
  memoPresets,
  sites,
}: {
  rows: PaperRow[];
  onChange: (next: PaperRow[]) => void;
  clockIn: number;
  clockOut: number;
  processes: Process[];
  jobs: Job[];
  quickRows: QuickRow[];
  memoPresets: string[];
  sites: string[];
}) {
  const [active, setActive] = useState<Active | null>(null);

  function setRow(index: number, next: Partial<PaperRow>, then: Field | null) {
    onChange(linkStarts(rows.map((r, i) => (i === index ? { ...r, ...next } : r)), clockIn, clockOut));
    setActive(then ? { row: index, field: then } : null);
  }

  const current = active ? rows[active.row] : undefined;
  const process = current ? processes.find((p) => p.no === current.processNo) : undefined;

  const cell = "border border-line p-0 align-middle";
  /** 用紙の記入例と同じ、書き方の見本(日報の行には数えない) */
  const example = processes[0];
  const tap = (on: boolean) =>
    `flex min-h-[46px] w-full items-center justify-center px-1.5 text-[14px] font-bold md:min-h-[50px] lg:min-h-[46px] ${on ? "bg-amber-bg text-navy ring-2 ring-inset ring-amber" : "text-navy"}`;
  const isOn = (row: number, field: Field) => active?.row === row && active.field === field;

  return (
    <div>
      <div className="relative overflow-x-auto rounded-btn border border-navy/40 bg-white">
        {/* タブレット: 縦向きは少し縮めて 1 画面に収め、横向きは拡大して文字とマスを大きくする */}
        <table className="w-full min-w-[50rem] border-collapse md:[zoom:0.9] lg:[zoom:1.2]">
          <thead>
            <tr className="bg-navy text-[12px] text-white">
              {["No", "開始", "終了", "工番", "工程No", "作業内容", "作業量", "単位", "作業区分(1 つに○)", "突発", "メモ"].map((h) => (
                <th key={h} scope="col" className="border border-navy-2 px-1.5 py-2 font-bold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {example && (
              <tr className="bg-graybg text-ink-3" data-example>
                <th scope="row" className={`${cell} w-8 bg-amber-bg text-center text-[12px] font-extrabold text-amber`}>
                  例
                </th>
                {[formatTime(clockIn), formatTime(clockIn + 120), jobs[0]?.no ?? "", String(example.no), example.name, "20", example.unit].map((v, n) => (
                  <td key={n} className={`${cell} h-[46px] px-1.5 text-center text-[13px] font-medium italic`}>
                    {v}
                  </td>
                ))}
                <td className={`${cell} px-1`}>
                  <div className="flex items-center justify-between gap-0.5">
                    {CATEGORY_ORDER.map((c) => (
                      <span
                        key={c}
                        className={`flex min-h-[40px] flex-1 items-center justify-center whitespace-nowrap rounded-full border-2 px-1 text-[12px] font-medium italic ${c === "normal" ? "border-ink-3" : "border-transparent"}`}
                      >
                        {c === "normal" && <span className="sr-only">○ </span>}
                        {CATEGORY_LABEL[c]}
                      </span>
                    ))}
                  </div>
                </td>
                <td className={cell} />
                <td className={`${cell} px-1.5 text-left text-[11px] italic`}>書き方の見本です(押せません)</td>
              </tr>
            )}
            {rows.map((r, i) => {
              const proc = processes.find((p) => p.no === r.processNo);
              const label = `No.${i + 1}`;
              return (
                <tr key={r.id} className={isPartial(r) ? "bg-amber-bg/30" : undefined}>
                  <th scope="row" className={`${cell} w-8 bg-graybg text-center text-[12px] font-bold text-ink-2`}>
                    {i + 1}
                  </th>
                  <td className={`${cell} w-[4.2rem] bg-graybg text-center text-[14px] font-bold text-ink-2`} title="開始は、前の行の終了が自動で入ります">
                    {(r.start ?? (i === 0 ? clockIn : null)) === null ? <span className="text-ink-3">:</span> : formatTime(r.start ?? clockIn)}
                  </td>
                  <td className={`${cell} w-[4.2rem]`}>
                    <button type="button" aria-label={`${label} の終了`} onClick={() => setActive({ row: i, field: "end" })} className={tap(isOn(i, "end"))}>
                      {r.end === null ? <span className="text-ink-3">:</span> : formatTime(r.end)}
                    </button>
                  </td>
                  <td className={`${cell} w-[4.6rem]`}>
                    <button type="button" aria-label={`${label} の工番`} onClick={() => setActive({ row: i, field: "jobNo" })} className={tap(isOn(i, "jobNo"))}>
                      <span className="text-teal">{r.jobNo ?? ""}</span>
                    </button>
                  </td>
                  <td className={`${cell} w-[3.6rem]`}>
                    <button type="button" aria-label={`${label} の工程No`} onClick={() => setActive({ row: i, field: "processNo" })} className={tap(isOn(i, "processNo"))}>
                      <span className="text-blue">{r.processNo ?? ""}</span>
                    </button>
                  </td>
                  <td className={`${cell} w-[8.5rem]`}>
                    <button type="button" aria-label={`${label} の作業内容`} onClick={() => setActive({ row: i, field: "content" })} className={`${tap(isOn(i, "content"))} text-[13px]`}>
                      {r.content}
                    </button>
                  </td>
                  <td className={`${cell} w-[3.6rem]`}>
                    <button type="button" aria-label={`${label} の作業量`} onClick={() => setActive({ row: i, field: "quantity" })} className={tap(isOn(i, "quantity"))}>
                      <span className="text-purple">{r.quantity ?? ""}</span>
                    </button>
                  </td>
                  <td className={`${cell} w-[4rem] px-1 text-center text-[12px] text-ink-2`}>{proc?.unit ?? ""}</td>
                  <td className={`${cell} px-1`}>
                    <div className="flex items-center justify-between gap-0.5" role="group" aria-label={`${label} の作業区分`}>
                      {CATEGORY_ORDER.map((c) => {
                        const on = r.category === c;
                        return (
                          <button
                            key={c}
                            type="button"
                            aria-pressed={on}
                            onClick={() => setRow(i, { category: on ? null : c }, null)}
                            className={`min-h-[40px] flex-1 whitespace-nowrap rounded-full border-2 px-1 text-[12px] font-bold ${on ? CIRCLE[c] : "border-transparent text-ink-2"}`}
                          >
                            {on && <span className="sr-only">○ </span>}
                            {CATEGORY_LABEL[c]}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                  <td className={`${cell} w-11`}>
                    <button
                      type="button"
                      aria-pressed={r.unexpected}
                      aria-label={`${label} の突発`}
                      onClick={() => setRow(i, { unexpected: !r.unexpected }, null)}
                      className="flex min-h-[46px] w-full items-center justify-center text-[18px] font-bold text-amber md:min-h-[50px] lg:min-h-[46px]"
                    >
                      {r.unexpected ? "○" : ""}
                    </button>
                  </td>
                  <td className={`${cell} w-[9rem]`}>
                    <button type="button" aria-label={`${label} のメモ`} onClick={() => setActive({ row: i, field: "memo" })} className={`${tap(isOn(i, "memo"))} justify-start text-left text-[11px] font-medium text-ink-2`}>
                      {r.memo.join(" / ")}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-[11px] text-ink-3">開始は、前の行の終了が自動で入ります(選ぶのは終了だけ)。マスを押すと、下に選ぶ欄が出ます。<span className="md:hidden">表は横に動かせます(横向きやタブレットなら、全部が見えます)。</span></p>
        <button
          type="button"
          onClick={() => onChange([...rows, blankRow()])}
          className="inline-flex min-h-[44px] flex-shrink-0 items-center gap-1 rounded-btn border border-line bg-white px-3 text-[12px] font-bold text-ink-2"
        >
          <Plus aria-hidden className="h-4 w-4" />
          行を足す
        </button>
      </div>

      {active && current && (
        <>
          <button type="button" aria-label="選ぶ欄を閉じる" onClick={() => setActive(null)} className="fixed inset-0 z-40 cursor-default bg-navy/20" />
          <div
            role="dialog"
            aria-label={`No.${active.row + 1} の${FIELD_LABEL[active.field]}`}
            className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[72vh] max-w-md overflow-y-auto rounded-t-2xl border-t-4 border-amber bg-white p-4 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <div className="text-[16px] font-extrabold text-navy">
                  No.{active.row + 1} の{FIELD_LABEL[active.field]}
                </div>
                <div className="text-[11px] text-ink-3">
                  {current.start !== null ? formatTime(current.start) : "--:--"} 〜 {current.end !== null ? formatTime(current.end) : "--:--"}
                  {current.content ? ` / ${current.content}` : ""}
                </div>
              </div>
              <button type="button" aria-label="閉じる" onClick={() => setActive(null)} className="flex h-11 w-11 items-center justify-center rounded-btn text-ink-2">
                <X aria-hidden className="h-5 w-5" />
              </button>
            </div>

            {active.field === "end" && (
              <TimeGrid
                options={timeOptions((current.start ?? clockIn) + STEP_MIN, clockOut)}
                value={current.end}
                base={current.start}
                onPick={(t) => setRow(active.row, { end: t }, current.content === "" ? "jobNo" : null)}
              />
            )}
            {active.field === "jobNo" && (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  {jobs.map((j) => (
                    <button key={j.no} type="button" onClick={() => setRow(active.row, { jobNo: j.no }, current.content === "" ? "processNo" : null)} className={current.jobNo === j.no ? OPTION_ON : OPTION}>
                      {j.no}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => setRow(active.row, { jobNo: null }, "content")} className={`${OPTION} w-full border-teal/40 bg-teal-bg text-teal`}>
                  工番なし(休憩・電話・手伝いなど)
                </button>
                <button type="button" onClick={() => setRow(active.row, { jobNo: null }, current.content === "" ? "processNo" : null)} className={`${OPTION} w-full border-amber/40 bg-amber-bg text-amber`}>
                  工番が分からない(空欄にして、メモに現場名)
                </button>
              </div>
            )}
            {active.field === "processNo" && (
              <div className="grid grid-cols-2 gap-2">
                {processes.map((p) => (
                  <button
                    key={p.no}
                    type="button"
                    onClick={() =>
                      setRow(
                        active.row,
                        {
                          processNo: p.no,
                          content: p.name,
                          category: current.category ?? "normal",
                          jobNo: needsJobNo(p.no) ? current.jobNo : null,
                          quantity: current.processNo === p.no ? current.quantity : null,
                        },
                        "quantity",
                      )
                    }
                    className={`${current.processNo === p.no ? OPTION_ON : OPTION} text-left`}
                  >
                    <span className="mr-1 opacity-70">{p.no}</span>
                    {p.name}
                    {p.tentative && <span className="ml-1 text-[10px] font-medium opacity-80">(番号は仮)</span>}
                  </button>
                ))}
                <button type="button" onClick={() => setRow(active.row, { processNo: null }, "content")} className={`${OPTION} col-span-2 border-purple/40 bg-purple-bg text-purple`}>
                  工程なし(片付けの手伝い・電話など)
                </button>
                <p className="col-span-2 text-[11px] text-ink-3">工程を選ぶと、作業内容と単位が自動で入ります。200 番台は、一覧が決まったら入ります。</p>
              </div>
            )}
            {active.field === "content" && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  {quickRows.map((q) => (
                    <button
                      key={q.key}
                      type="button"
                      onClick={() => setRow(active.row, { content: q.content, category: q.category, processNo: null, quantity: null }, null)}
                      className={current.content === q.content ? OPTION_ON : OPTION}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-ink-3">切断・溶接などの作業は、「工程No」のマスから選びます(作業内容は自動で入ります)。</p>
              </div>
            )}
            {active.field === "quantity" && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <label htmlFor="paperQuantity" className="text-[13px] font-bold text-ink-2">
                    作業量
                  </label>
                  <select
                    id="paperQuantity"
                    value={current.quantity === null ? "" : Math.floor(current.quantity)}
                    onChange={(e) => setRow(active.row, { quantity: e.target.value === "" ? null : Number(e.target.value) + ((current.quantity ?? 0) % 1) }, "quantity")}
                    className="input min-h-[48px] flex-1 text-center text-[18px] font-extrabold text-purple"
                  >
                    <option value="">書かない</option>
                    {Array.from({ length: 201 }, (_, n) => n).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <span className="text-[13px] text-ink-2">{process?.unit ?? ""}</span>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {[5, 10, 12, 20, 28, 30, 36, 40, 50, 60].map((n) => (
                    <button key={n} type="button" onClick={() => setRow(active.row, { quantity: n }, null)} className={current.quantity === n ? OPTION_ON : OPTION}>
                      {n}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={(current.quantity ?? 0) % 1 !== 0}
                    onClick={() => {
                      const q = current.quantity ?? 0;
                      setRow(active.row, { quantity: q % 1 !== 0 ? Math.floor(q) : q + 0.5 }, "quantity");
                    }}
                    className={(current.quantity ?? 0) % 1 !== 0 ? OPTION_ON : OPTION}
                  >
                    0.5 を足す
                  </button>
                  <button type="button" onClick={() => setActive(null)} className={`${OPTION} border-navy bg-navy text-white`}>
                    これで決める
                  </button>
                </div>
              </div>
            )}
            {active.field === "memo" && (
              <div className="space-y-3">
                {[
                  { title: "よく書くこと", list: memoPresets },
                  { title: "現場名(工番が分からないとき)", list: sites },
                  { title: "そのほか", list: ["推定"] },
                ].map((g) => (
                  <div key={g.title}>
                    <div className="mb-1.5 text-[11px] font-bold text-ink-2">{g.title}</div>
                    <div className="grid grid-cols-2 gap-2">
                      {g.list.map((tag) => {
                        const on = current.memo.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            aria-pressed={on}
                            onClick={() => setRow(active.row, { memo: on ? current.memo.filter((t) => t !== tag) : [...current.memo, tag] }, "memo")}
                            className={on ? OPTION_ON : OPTION}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <button type="button" onClick={() => setActive(null)} className={`${OPTION} w-full border-navy bg-navy text-white`}>
                  これで決める
                </button>
              </div>
            )}

            {active.field !== "memo" && (
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => {
                    const clear: Partial<PaperRow> =
                      active.field === "processNo" ? { processNo: null, content: "", quantity: null } : active.field === "content" ? { content: "", processNo: null } : { [active.field]: null };
                    setRow(active.row, clear, null);
                  }}
                  className={`${OPTION} text-ink-2`}
                >
                  このマスを消す
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChange(linkStarts(rows.map((r, i) => (i === active.row ? { ...blankRow(), id: r.id } : r)), clockIn, clockOut));
                    setActive(null);
                  }}
                  className={`${OPTION} border-red/40 text-red`}
                >
                  この行をすべて消す
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function TimeGrid({
  options,
  value,
  suggest,
  base,
  onPick,
}: {
  options: number[];
  value: number | null;
  /** 押しやすいように目立たせる時刻(前の行の終わり など) */
  suggest?: number | null;
  /** 終了を選ぶとき: 開始(長さを出すため) */
  base?: number | null;
  onPick: (t: number) => void;
}) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {options.map((t) => {
        const on = value === t;
        const hint = !on && suggest === t;
        return (
          <button
            key={t}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(t)}
            className={`min-h-[48px] rounded-btn border px-1 text-[15px] font-bold ${
              on ? "border-blue bg-blue text-white" : hint ? "border-amber bg-amber-bg text-amber" : "border-line bg-white text-ink"
            }`}
          >
            {formatTime(t)}
            {base != null && <span className="block text-[10px] font-medium opacity-80">{formatHours(t - base)}h</span>}
          </button>
        );
      })}
    </div>
  );
}
