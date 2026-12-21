"use client";

import { useMemo, useState } from "react";
import { CircleAlert, CircleCheck, Plus, Trash2 } from "lucide-react";
import {
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  STEP_MIN,
  findGaps,
  formatHours,
  formatTime,
  nextSlot,
  sortRows,
  timeOptions,
  totals,
  totalsByJob,
  type ReportRow,
  type WorkCategory,
} from "@/features/factory-report/timeline";
import { needsJobNo, type Job, type Process, type QuickRow } from "@/features/factory-report/sample-masters";

/** 出勤・退勤として選べる範囲(5:00〜23:00) */
const DAY_START = 5 * 60;
const DAY_END = 23 * 60;
const DEFAULT_CLOCK_IN = 8 * 60;
const DEFAULT_CLOCK_OUT = 17 * 60;

/** 工番の付く行で選べる区分(間接・休憩は「1 回押すだけ」の行から入れる) */
const JOB_CATEGORIES: WorkCategory[] = ["normal", "rework", "waiting"];

const CATEGORY_PILL: Record<WorkCategory, string> = {
  normal: "pill-blue",
  rework: "pill-red",
  waiting: "pill-amber",
  indirect: "pill-purple",
  break: "pill-teal",
};

type Draft = {
  jobNo: string | null;
  processNo: number | null;
  end: number | null;
  quantity: string;
  category: WorkCategory;
  unexpected: boolean;
  memo: string;
};

const EMPTY_DRAFT: Draft = {
  jobNo: null,
  processNo: null,
  end: null,
  quantity: "",
  category: "normal",
  unexpected: false,
  memo: "",
};

const CHOICE_BASE =
  "min-h-[44px] rounded-btn border px-2 py-2 text-[13px] font-bold leading-tight transition-colors motion-reduce:transition-none";
const choiceClass = (on: boolean) =>
  `${CHOICE_BASE} ${on ? "border-blue bg-blue text-white" : "border-line bg-white text-ink-2"}`;

export function FactoryReportForm({
  today,
  workerName,
  processes,
  jobs,
  quickRows,
}: {
  today: string;
  workerName: string;
  processes: Process[];
  jobs: Job[];
  quickRows: QuickRow[];
}) {
  const [clockIn, setClockIn] = useState(DEFAULT_CLOCK_IN);
  const [clockOut, setClockOut] = useState(DEFAULT_CLOCK_OUT);
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const sorted = useMemo(() => sortRows(rows), [rows]);
  const gaps = useMemo(() => findGaps(clockIn, clockOut, rows), [clockIn, clockOut, rows]);
  const slot = useMemo(() => nextSlot(clockIn, clockOut, rows), [clockIn, clockOut, rows]);
  const sum = useMemo(() => totals(rows), [rows]);
  const byJob = useMemo(() => totalsByJob(rows), [rows]);

  const process = processes.find((p) => p.no === draft.processNo) ?? null;
  const jobRequired = process ? needsJobNo(process.no) : true;
  // 選んだ終了が、いまの空き時間の外になったら選び直し
  const end = slot && draft.end !== null && draft.end > slot.start && draft.end <= slot.end ? draft.end : null;

  // その日に使った工番を上に出す(新しく使ったものほど前)
  const orderedJobs = useMemo(() => {
    const used = [...rows].reverse().map((r) => r.jobNo).filter((no): no is string => !!no);
    const rank = (no: string) => {
      const i = used.indexOf(no);
      return i === -1 ? Number.MAX_SAFE_INTEGER : i;
    };
    return [...jobs].sort((a, b) => rank(a.no) - rank(b.no));
  }, [jobs, rows]);

  function patch(next: Partial<Draft>) {
    setDraft((d) => ({ ...d, ...next }));
    setError(null);
  }

  function addRow() {
    if (!slot) return;
    if (!process) return setError("工程を選んでください。");
    if (jobRequired && !draft.jobNo) return setError("工番を選んでください。");
    if (end === null) return setError("終了の時刻を選んでください。");
    const quantity = draft.quantity.trim() === "" ? null : Number(draft.quantity);
    if (quantity !== null && (!Number.isFinite(quantity) || quantity < 0)) {
      return setError("作業量は 0 以上の数字で入れてください。");
    }
    const row: ReportRow = {
      id: crypto.randomUUID(),
      start: slot.start,
      end,
      jobNo: jobRequired ? draft.jobNo : null,
      processNo: process.no,
      content: process.name,
      quantity: draft.category === "waiting" ? null : quantity,
      unit: process.unit,
      category: draft.category,
      unexpected: draft.unexpected,
      memo: draft.memo.trim(),
    };
    setRows((r) => [...r, row]);
    // 同じ工番の作業が続くことが多いので、工番だけ残す
    setDraft({ ...EMPTY_DRAFT, jobNo: draft.jobNo });
    setError(null);
  }

  function addQuickRow(q: QuickRow) {
    if (!slot) return;
    const row: ReportRow = {
      id: crypto.randomUUID(),
      start: slot.start,
      end: Math.min(slot.start + q.minutes, slot.end),
      jobNo: null,
      processNo: null,
      content: q.content,
      quantity: null,
      unit: "",
      category: q.category,
      unexpected: false,
      memo: "",
    };
    setRows((r) => [...r, row]);
    setError(null);
  }

  function removeRow(id: string) {
    setRows((r) => r.filter((row) => row.id !== id));
    setError(null);
  }

  if (submitted) {
    return (
      <SubmittedView
        today={today}
        workerName={workerName}
        clockIn={clockIn}
        clockOut={clockOut}
        rows={sorted}
        onEdit={() => setSubmitted(false)}
        onReset={() => {
          setRows([]);
          setDraft(EMPTY_DRAFT);
          setSubmitted(false);
        }}
      />
    );
  }

  const canSubmit = rows.length > 0 && gaps.length === 0;

  return (
    <div className="space-y-4">
      <p className="rounded-btn border border-amber/30 bg-amber-bg/50 px-3 py-2 text-[11px] leading-relaxed text-ink-2">
        紙の作業日報と同じ項目を、スマホから入れる見本です。入れた内容は保存されません。工番と工程の一覧も見本です。
      </p>

      {/* 日付・氏名・出勤・退勤(用紙のいちばん上の欄) */}
      <section className="panel-pad space-y-3" aria-label="日付と出勤・退勤">
        <dl className="grid grid-cols-[4rem_1fr] gap-y-1 text-[13px]">
          <dt className="font-bold text-ink-3">日付</dt>
          <dd className="font-bold text-ink">{today}</dd>
          <dt className="font-bold text-ink-3">氏名</dt>
          <dd className="text-ink">{workerName}</dd>
        </dl>
        <div className="grid grid-cols-2 gap-3">
          <TimeSelect
            id="clockIn"
            label="出勤"
            value={clockIn}
            options={timeOptions(DAY_START, clockOut - STEP_MIN)}
            onChange={setClockIn}
          />
          <TimeSelect
            id="clockOut"
            label="退勤"
            value={clockOut}
            options={timeOptions(clockIn + STEP_MIN, DAY_END)}
            onChange={setClockOut}
          />
        </div>
        <p className="text-[11px] text-ink-3">残業した日は、退勤の時刻を変えてください。</p>
      </section>

      {/* 書いた行 */}
      <section aria-labelledby="rows-heading">
        <h2 id="rows-heading" className="mb-2 px-1 text-[12px] font-bold text-ink-2">
          今日の作業({rows.length} 行)
        </h2>
        {sorted.length === 0 ? (
          <div className="panel-pad py-6 text-center text-[12px] text-ink-3">
            まだ行がありません。下から、最初の作業を足してください。
          </div>
        ) : (
          <ol className="space-y-2">
            {sorted.map((row) => (
              <li key={row.id} className="panel-pad flex items-start gap-3 py-3">
                <div className="w-[4.5rem] flex-shrink-0 text-[13px] font-extrabold leading-tight text-navy">
                  {formatTime(row.start)}
                  <span className="block text-[11px] font-bold text-ink-3">〜 {formatTime(row.end)}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-bold text-ink">
                    {row.processNo !== null && <span className="mr-1 text-ink-3">{row.processNo}</span>}
                    {row.content}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-2">
                    <span className={CATEGORY_PILL[row.category]}>{CATEGORY_LABEL[row.category]}</span>
                    {row.jobNo && <span className="font-bold">工番 {row.jobNo}</span>}
                    {row.quantity !== null && (
                      <span>
                        {row.quantity} {row.unit}
                      </span>
                    )}
                    {row.unexpected && <span className="pill-amber">突発</span>}
                  </div>
                  {row.memo && <div className="mt-1 text-[11px] text-ink-3">メモ: {row.memo}</div>}
                </div>
                <button
                  type="button"
                  onClick={() => removeRow(row.id)}
                  aria-label={`${formatTime(row.start)} からの行を消す`}
                  className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-btn text-ink-3 hover:bg-red-bg hover:text-red"
                >
                  <Trash2 aria-hidden className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* 次の行を足す */}
      {slot ? (
        <section className="panel-pad space-y-4 border-blue/40" aria-labelledby="add-heading">
          <div>
            <h2 id="add-heading" className="text-[14px] font-extrabold text-navy">
              {formatTime(slot.start)} からの作業を足す
            </h2>
            <p className="mt-0.5 text-[11px] text-ink-3">開始の時刻は、前の行の終わりから自動で入ります。</p>
          </div>

          <ChoiceGroup label="1 回押すだけで入る行(休憩・手伝い など)">
            <div className="grid grid-cols-2 gap-2">
              {quickRows.map((q) => (
                <button key={q.key} type="button" onClick={() => addQuickRow(q)} className={choiceClass(false)}>
                  {q.label}
                </button>
              ))}
            </div>
          </ChoiceGroup>

          <div className="border-t border-line pt-4 space-y-4">
            <ChoiceGroup label="工程">
              <div className="grid grid-cols-2 gap-2">
                {processes.map((p) => (
                  <button
                    key={p.no}
                    type="button"
                    aria-pressed={draft.processNo === p.no}
                    onClick={() => patch({ processNo: p.no })}
                    className={`${choiceClass(draft.processNo === p.no)} text-left`}
                  >
                    <span className="mr-1 opacity-70">{p.no}</span>
                    {p.name}
                  </button>
                ))}
              </div>
            </ChoiceGroup>

            {jobRequired ? (
              <ChoiceGroup label="工番(朝礼で指示された番号)">
                <div className="grid grid-cols-3 gap-2">
                  {orderedJobs.map((j) => (
                    <button
                      key={j.no}
                      type="button"
                      aria-pressed={draft.jobNo === j.no}
                      onClick={() => patch({ jobNo: j.no })}
                      className={choiceClass(draft.jobNo === j.no)}
                    >
                      {j.no}
                    </button>
                  ))}
                </div>
              </ChoiceGroup>
            ) : (
              <p className="text-[11px] text-ink-3">900 番台の工程は、工番を書きません。</p>
            )}

            <ChoiceGroup label="終了の時刻">
              <div className="grid grid-cols-4 gap-2">
                {timeOptions(slot.start + STEP_MIN, slot.end).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={end === t}
                    onClick={() => patch({ end: t })}
                    className={choiceClass(end === t)}
                  >
                    {formatTime(t)}
                  </button>
                ))}
              </div>
              {end !== null && (
                <p className="mt-1 text-[11px] text-ink-3">
                  {formatTime(slot.start)} 〜 {formatTime(end)}({formatHours(end - slot.start)} 時間)
                </p>
              )}
            </ChoiceGroup>

            <ChoiceGroup label="作業区分">
              <div className="grid grid-cols-3 gap-2">
                {JOB_CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={draft.category === c}
                    onClick={() => patch({ category: c })}
                    className={choiceClass(draft.category === c)}
                  >
                    {CATEGORY_LABEL[c]}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-ink-3">手直し = やり直し / 手待ち = 材料・指示待ち</p>
            </ChoiceGroup>

            {draft.category !== "waiting" && (
              <div>
                <label htmlFor="quantity" className="mb-1 block text-[11px] font-bold text-ink-2">
                  作業量{process ? `(${process.unit})` : ""}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="quantity"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={draft.quantity}
                    onChange={(e) => patch({ quantity: e.target.value })}
                    placeholder="例: 20"
                    className="input"
                  />
                  <span className="flex-shrink-0 text-[13px] font-bold text-ink-2">{process?.unit ?? ""}</span>
                </div>
              </div>
            )}

            <label className="flex min-h-[44px] items-center gap-2 text-[13px] text-ink-2">
              <input
                type="checkbox"
                checked={draft.unexpected}
                onChange={(e) => patch({ unexpected: e.target.checked })}
                className="h-5 w-5 accent-blue"
              />
              突発の作業(1 時間以上の応援など)
            </label>

            <div>
              <label htmlFor="memo" className="mb-1 block text-[11px] font-bold text-ink-2">
                メモ(書きたいときだけ)
              </label>
              <input
                id="memo"
                type="text"
                value={draft.memo}
                maxLength={100}
                onChange={(e) => patch({ memo: e.target.value })}
                className="input"
              />
            </div>

            {error && (
              <p role="alert" className="text-[12px] font-bold text-red">
                {error}
              </p>
            )}

            <button type="button" onClick={addRow} className="btn-primary flex w-full items-center justify-center gap-1.5 py-3 text-[14px]">
              <Plus aria-hidden className="h-4 w-4" />
              この行を足す
            </button>
          </div>
        </section>
      ) : (
        <div role="status" className="panel-pad flex items-start gap-3 border-emerald-200 bg-emerald-50">
          <CircleCheck aria-hidden className="mt-0.5 h-5 w-5 flex-shrink-0 text-emerald-600" />
          <p className="text-[12px] leading-relaxed text-emerald-900">
            出勤から退勤まで、すべての時間が埋まりました。内容を確かめて提出してください。
          </p>
        </div>
      )}

      {/* 集計 */}
      <section className="panel-pad space-y-2" aria-labelledby="sum-heading">
        <h2 id="sum-heading" className="text-[12px] font-bold text-ink-2">
          今日の合計
        </h2>
        <div className="text-[13px] text-ink">
          働いた時間 <span className="text-[16px] font-extrabold text-navy">{formatHours(sum.worked)}</span> 時間
          <span className="ml-2 text-[11px] text-ink-3">(休憩 {formatHours(sum.byCategory.break)} 時間を除く)</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {CATEGORY_ORDER.filter((c) => sum.byCategory[c] > 0).map((c) => (
            <span key={c} className={CATEGORY_PILL[c]}>
              {CATEGORY_LABEL[c]} {formatHours(sum.byCategory[c])}h
            </span>
          ))}
        </div>
        {rows.length > 0 && gaps.length > 0 && (
          <div className="flex items-start gap-2 rounded-btn bg-amber-bg px-3 py-2 text-[12px] text-amber">
            <CircleAlert aria-hidden className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <div>
              <div className="font-bold">まだ書いていない時間があります</div>
              <div>{gaps.map((g) => `${formatTime(g.start)}〜${formatTime(g.end)}`).join(" / ")}</div>
            </div>
          </div>
        )}
        {byJob.length > 0 && (
          <div className="border-t border-line pt-2 text-[12px] text-ink-2">
            <div className="mb-1 font-bold">工番ごとの時間(通常 + 手直し)</div>
            <ul className="space-y-0.5">
              {byJob.map((j) => (
                <li key={j.jobNo} className="flex justify-between">
                  <span>{j.jobNo}</span>
                  <span className="font-bold">{formatHours(j.minutes)} 時間</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <button
        type="button"
        disabled={!canSubmit}
        onClick={() => setSubmitted(true)}
        className="btn-teal w-full py-3 text-[15px] disabled:opacity-50"
      >
        提出する(見本)
      </button>
      {!canSubmit && (
        <p className="text-center text-[11px] text-ink-3">出勤から退勤まで、すべての時間を埋めると提出できます。</p>
      )}
    </div>
  );
}

function ChoiceGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[11px] font-bold text-ink-2">{label}</legend>
      {children}
    </fieldset>
  );
}

function TimeSelect({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  options: number[];
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[11px] font-bold text-ink-2">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))} className="input min-h-[44px]">
        {options.map((t) => (
          <option key={t} value={t}>
            {formatTime(t)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** 提出したあとの画面。紙の用紙と同じ並びで見せる */
function SubmittedView({
  today,
  workerName,
  clockIn,
  clockOut,
  rows,
  onEdit,
  onReset,
}: {
  today: string;
  workerName: string;
  clockIn: number;
  clockOut: number;
  rows: ReportRow[];
  onEdit: () => void;
  onReset: () => void;
}) {
  const sum = totals(rows);
  const byJob = totalsByJob(rows);
  return (
    <div className="space-y-4">
      <div role="status" className="panel-pad flex items-start gap-3 border-emerald-200 bg-emerald-50">
        <CircleCheck aria-hidden className="mt-0.5 h-6 w-6 flex-shrink-0 text-emerald-600" />
        <div>
          <div className="text-[14px] font-extrabold text-emerald-800">この内容で提出します(見本)</div>
          <p className="mt-0.5 text-[12px] leading-relaxed text-emerald-900">
            本番では、この時点で工場長の確認待ちに入り、確認が済むと原価管理表に入ります。スキャンも転記も要りません。見本なので、いまは保存されません。
          </p>
        </div>
      </div>

      <section className="panel-pad space-y-3" aria-labelledby="paper-heading">
        <h2 id="paper-heading" className="text-[13px] font-extrabold text-navy">
          紙の用紙と同じ並び
        </h2>
        <dl className="grid grid-cols-[4rem_1fr] gap-y-1 text-[12px]">
          <dt className="font-bold text-ink-3">日付</dt>
          <dd>{today}</dd>
          <dt className="font-bold text-ink-3">氏名</dt>
          <dd>{workerName}</dd>
          <dt className="font-bold text-ink-3">出勤・退勤</dt>
          <dd>
            {formatTime(clockIn)} 〜 {formatTime(clockOut)}
          </dd>
        </dl>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] border-collapse text-[11px]">
            <thead>
              <tr className="bg-graybg text-left text-ink-2">
                {["No", "開始", "終了", "工番", "工程No", "作業内容", "作業量", "区分", "突発", "メモ"].map((h) => (
                  <th key={h} scope="col" className="border border-line px-1.5 py-1 font-bold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td className="border border-line px-1.5 py-1">{i + 1}</td>
                  <td className="border border-line px-1.5 py-1">{formatTime(r.start)}</td>
                  <td className="border border-line px-1.5 py-1">{formatTime(r.end)}</td>
                  <td className="border border-line px-1.5 py-1">{r.jobNo ?? ""}</td>
                  <td className="border border-line px-1.5 py-1">{r.processNo ?? ""}</td>
                  <td className="border border-line px-1.5 py-1">{r.content}</td>
                  <td className="border border-line px-1.5 py-1">{r.quantity !== null ? `${r.quantity} ${r.unit}` : ""}</td>
                  <td className="border border-line px-1.5 py-1">{CATEGORY_LABEL[r.category]}</td>
                  <td className="border border-line px-1.5 py-1">{r.unexpected ? "○" : ""}</td>
                  <td className="border border-line px-1.5 py-1">{r.memo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-ink-3">表は横に動かせます。</p>
      </section>

      <section className="panel-pad space-y-2" aria-labelledby="cost-heading">
        <h2 id="cost-heading" className="text-[13px] font-extrabold text-navy">
          原価管理表に入る数字
        </h2>
        {byJob.length === 0 ? (
          <p className="text-[12px] text-ink-3">工番の付いた作業がありません。</p>
        ) : (
          <ul className="space-y-1 text-[13px]">
            {byJob.map((j) => (
              <li key={j.jobNo} className="flex justify-between">
                <span>工番 {j.jobNo}</span>
                <span className="font-bold">{formatHours(j.minutes)} 時間</span>
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-line pt-2 text-[12px] text-ink-2">
          働いた時間 {formatHours(sum.worked)} 時間のうち、工番に付く時間 {formatHours(sum.onJob)} 時間 / 手待ち{" "}
          {formatHours(sum.byCategory.waiting)} 時間 / 間接 {formatHours(sum.byCategory.indirect)} 時間
        </div>
      </section>

      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onEdit} className="btn-ghost py-3 text-[13px]">
          直す
        </button>
        <button type="button" onClick={onReset} className="btn-ghost py-3 text-[13px]">
          はじめから
        </button>
      </div>
    </div>
  );
}
