"use client";

import { useMemo, useState } from "react";
import { CircleAlert, CircleCheck, Copy, Delete, Plus, Trash2, Users } from "lucide-react";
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
import { autoChecks, toSheetRow } from "@/features/factory-report/cost";
import {
  needsJobNo,
  type Job,
  type Process,
  type QuickRow,
  type SampleWorker,
} from "@/features/factory-report/sample-masters";
import { ManagerView, SheetView, StageSteps, type Stage } from "./FactoryReportResult";

/** 出勤・退勤として選べる範囲(5:00〜23:00) */
const DAY_START = 5 * 60;
const DAY_END = 23 * 60;
const DEFAULT_CLOCK_IN = 8 * 60;
const DEFAULT_CLOCK_OUT = 17 * 60;
/** 突発として書くのは 1 時間以上(手順書の決まり) */
const UNEXPECTED_MIN = 60;
/** 作業量の桁数の上限(押し間違いで大きくなりすぎないように) */
const QUANTITY_MAX_DIGITS = 5;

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
  /** 工番が分からない(手順書: 工番を空欄にし、メモに現場名を書く) */
  jobUnknown: boolean;
  /** 工番が分からないときの現場名 */
  site: string | null;
  processNo: number | null;
  end: number | null;
  /** 作業量(数字のボタンで入れた文字。空は「書かない」) */
  quantity: string;
  category: WorkCategory;
  unexpected: boolean;
  /** 思い出して書いた時間(手順書: メモに「推定」と書く) */
  estimated: boolean;
  /** 押して選んだメモの言葉 */
  memoTags: string[];
  /** 文字で書いたメモ(任意) */
  memoText: string;
};

const EMPTY_DRAFT: Draft = {
  jobNo: null,
  jobUnknown: false,
  site: null,
  processNo: null,
  end: null,
  quantity: "",
  category: "normal",
  unexpected: false,
  estimated: false,
  memoTags: [],
  memoText: "",
};

/** 1 人ぶんの日報 */
type DayReport = { clockIn: number; clockOut: number; rows: ReportRow[] };
const EMPTY_REPORT: DayReport = { clockIn: DEFAULT_CLOCK_IN, clockOut: DEFAULT_CLOCK_OUT, rows: [] };

const CHOICE_BASE =
  "min-h-[44px] rounded-btn border px-2 py-2 text-[13px] font-bold leading-tight transition-colors motion-reduce:transition-none";
const choiceClass = (on: boolean) =>
  `${CHOICE_BASE} ${on ? "border-blue bg-blue text-white" : "border-line bg-white text-ink-2"}`;

export function FactoryReportForm({
  today,
  todayShort,
  self,
  members,
  processes,
  jobs,
  quickRows,
  memoPresets,
  sites,
}: {
  today: string;
  /** 原価管理表に入れる日付(2026/12/21 の形) */
  todayShort: string;
  /** ログインした人(自分で入れるときの作業者。代わりに入れるときの記入者) */
  self: SampleWorker;
  /** 代わりに入れるときに選べる、班のメンバー */
  members: SampleWorker[];
  processes: Process[];
  jobs: Job[];
  quickRows: QuickRow[];
  memoPresets: string[];
  sites: string[];
}) {
  /** 代わりに入れる(リーダーが、班のメンバーの分を入れる) */
  const [proxy, setProxy] = useState(false);
  const [activeCode, setActiveCode] = useState(self.code);
  const [reports, setReports] = useState<Record<string, DayReport>>({});
  const [doneCodes, setDoneCodes] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>("input");

  const worker = (proxy ? members.find((m) => m.code === activeCode) : undefined) ?? (proxy ? members[0]! : self);
  const report = reports[worker.code] ?? EMPTY_REPORT;
  const { clockIn, clockOut, rows } = report;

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

  // 同じ内容を写せる相手(代わりに入れるとき、すでに行のある別の人)
  const copySource = proxy && rows.length === 0 ? members.find((m) => m.code !== worker.code && (reports[m.code]?.rows.length ?? 0) > 0) : undefined;

  function updateReport(next: Partial<DayReport>) {
    setReports((all) => ({ ...all, [worker.code]: { ...(all[worker.code] ?? EMPTY_REPORT), ...next } }));
    setError(null);
  }

  function patch(next: Partial<Draft>) {
    setDraft((d) => ({ ...d, ...next }));
    setError(null);
  }

  function pressDigit(key: string) {
    if (key === "back") return patch({ quantity: draft.quantity.slice(0, -1) });
    if (key === "clear") return patch({ quantity: "" });
    if (key === "." && (draft.quantity === "" || draft.quantity.includes("."))) return;
    if (draft.quantity.replace(".", "").length >= QUANTITY_MAX_DIGITS) return;
    // 先頭の 0 を重ねない("05" にしない)
    patch({ quantity: draft.quantity === "0" && key !== "." ? key : draft.quantity + key });
  }

  function toggleMemoTag(tag: string) {
    patch({ memoTags: draft.memoTags.includes(tag) ? draft.memoTags.filter((t) => t !== tag) : [...draft.memoTags, tag] });
  }

  function addRow() {
    if (!slot) return;
    if (!process) return setError("工程を選んでください。");
    if (jobRequired && !draft.jobNo && !draft.jobUnknown) return setError("工番を選んでください。");
    if (jobRequired && draft.jobUnknown && !draft.site) return setError("工番が分からないときは、現場を選んでください。");
    if (end === null) return setError("終了の時刻を選んでください。");
    const quantity = draft.quantity === "" ? null : Number(draft.quantity);
    if (quantity !== null && !Number.isFinite(quantity)) return setError("作業量を入れ直してください。");
    const unknown = jobRequired && draft.jobUnknown;
    const memo = [draft.estimated ? "推定" : "", unknown ? `現場: ${draft.site}` : "", ...draft.memoTags, draft.memoText.trim()]
      .filter(Boolean)
      .join(" / ");
    const row: ReportRow = {
      id: crypto.randomUUID(),
      start: slot.start,
      end,
      jobNo: jobRequired && !unknown ? draft.jobNo : null,
      processNo: process.no,
      content: process.name,
      quantity: draft.category === "waiting" ? null : quantity,
      unit: process.unit,
      category: draft.category,
      unexpected: draft.unexpected,
      memo,
    };
    updateReport({ rows: [...rows, row] });
    // 同じ工番の作業が続くことが多いので、工番だけ残す
    setDraft({ ...EMPTY_DRAFT, jobNo: unknown ? null : draft.jobNo });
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
    updateReport({ rows: [...rows, row] });
  }

  function copyFrom(source: SampleWorker) {
    const from = reports[source.code];
    if (!from) return;
    updateReport({ clockIn: from.clockIn, clockOut: from.clockOut, rows: from.rows.map((r) => ({ ...r, id: crypto.randomUUID() })) });
  }

  function switchWorker(code: string) {
    setActiveCode(code);
    setDraft(EMPTY_DRAFT);
    setError(null);
  }

  function toggleProxy() {
    const next = !proxy;
    setProxy(next);
    switchWorker(next ? members[0]!.code : self.code);
  }

  function reset() {
    setReports({});
    setDoneCodes([]);
    setDraft(EMPTY_DRAFT);
    setError(null);
    setStage("input");
  }

  if (stage === "manager") {
    const checks = autoChecks({
      rows,
      gapCount: gaps.length,
      knownProcessNos: new Set(processes.map((p) => p.no)),
      knownJobNos: new Set(jobs.map((j) => j.no)),
    });
    return (
      <>
        <StageSteps stage={stage} />
        <ManagerView
          today={today}
          writerName={self.name}
          worker={worker}
          clockIn={clockIn}
          clockOut={clockOut}
          rows={sorted}
          checks={checks}
          onBack={() => setStage("input")}
          onApprove={() => {
            setDoneCodes((d) => (d.includes(worker.code) ? d : [...d, worker.code]));
            setStage("sheet");
          }}
        />
      </>
    );
  }

  if (stage === "sheet") {
    const std = new Map(processes.map((p) => [p.no, p.stdMinutes]));
    const nextMember = proxy ? members.find((m) => m.code !== worker.code && !doneCodes.includes(m.code)) : undefined;
    return (
      <>
        <StageSteps stage={stage} />
        <SheetView
          dateLabel={todayShort}
          writerName={self.name}
          worker={worker}
          rows={sorted.map((r) => toSheetRow(r, std, worker.rateYen))}
          onReset={reset}
          onNext={
            nextMember
              ? () => {
                  switchWorker(nextMember.code);
                  setStage("input");
                }
              : undefined
          }
        />
      </>
    );
  }

  const canSubmit = rows.length > 0 && gaps.length === 0 && !doneCodes.includes(worker.code);

  return (
    <div className="space-y-4">
      <StageSteps stage={stage} />
      <p className="rounded-btn border border-amber/30 bg-amber-bg/50 px-3 py-2 text-[11px] leading-relaxed text-ink-2">
        紙の作業日報と同じ項目を、スマホから入れる見本です。文字は打たず、押すだけで入ります。入れた内容は保存されません。工番・標準時間・単価も見本の数字です。
      </p>

      {/* だれの分を入れるか */}
      <section className="panel-pad space-y-3" aria-labelledby="who-heading">
        <div className="flex items-center justify-between gap-2">
          <h2 id="who-heading" className="text-[12px] font-bold text-ink-2">
            だれの分を入れますか
          </h2>
          <button
            type="button"
            role="switch"
            aria-checked={proxy}
            onClick={toggleProxy}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-btn border px-3 text-[12px] font-bold ${
              proxy ? "border-blue bg-blue text-white" : "border-line bg-white text-ink-2"
            }`}
          >
            <Users aria-hidden className="h-4 w-4" />
            班の分を代わりに入れる
          </button>
        </div>
        {proxy ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              {members.map((m) => {
                const done = doneCodes.includes(m.code);
                const count = reports[m.code]?.rows.length ?? 0;
                return (
                  <button
                    key={m.code}
                    type="button"
                    aria-pressed={worker.code === m.code}
                    onClick={() => switchWorker(m.code)}
                    className={`${choiceClass(worker.code === m.code)} text-left`}
                  >
                    <span className="block">{m.name}</span>
                    <span className="block text-[11px] font-medium opacity-80">
                      {m.code}・{done ? "提出済" : count > 0 ? `${count} 行` : "まだ"}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-ink-3">
              スマホを持たない人の分を、リーダーがまとめて入れられます。記入者として {self.name} さんが残ります。
            </p>
          </>
        ) : (
          <p className="text-[13px] text-ink">
            {self.name}({self.code}・{self.grade})<span className="ml-1 text-[11px] text-ink-3">自分の分</span>
          </p>
        )}
      </section>

      {/* 日付・出勤・退勤(用紙のいちばん上の欄) */}
      <section className="panel-pad space-y-3" aria-label="日付と出勤・退勤">
        <dl className="grid grid-cols-[4rem_1fr] gap-y-1 text-[13px]">
          <dt className="font-bold text-ink-3">日付</dt>
          <dd className="font-bold text-ink">{today}</dd>
          <dt className="font-bold text-ink-3">氏名</dt>
          <dd className="text-ink">
            {worker.name}({worker.code})
          </dd>
        </dl>
        <div className="grid grid-cols-2 gap-3">
          <TimeSelect
            id="clockIn"
            label="出勤"
            value={clockIn}
            options={timeOptions(DAY_START, clockOut - STEP_MIN)}
            onChange={(v) => updateReport({ clockIn: v })}
          />
          <TimeSelect
            id="clockOut"
            label="退勤"
            value={clockOut}
            options={timeOptions(clockIn + STEP_MIN, DAY_END)}
            onChange={(v) => updateReport({ clockOut: v })}
          />
        </div>
        <p className="text-[11px] text-ink-3">残業した日は、退勤の時刻を変えてください。</p>
      </section>

      {/* 書いた行 */}
      <section aria-labelledby="rows-heading">
        <h2 id="rows-heading" className="mb-2 px-1 text-[12px] font-bold text-ink-2">
          {worker.name} の今日の作業({rows.length} 行)
        </h2>
        {sorted.length === 0 ? (
          <div className="panel-pad space-y-3 py-5 text-center text-[12px] text-ink-3">
            <p>まだ行がありません。下から、最初の作業を足してください。</p>
            {copySource && (
              <button
                type="button"
                onClick={() => copyFrom(copySource)}
                className="btn-ghost inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 text-[13px]"
              >
                <Copy aria-hidden className="h-4 w-4" />
                {copySource.name} と同じ内容にする
              </button>
            )}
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
                  onClick={() => updateReport({ rows: rows.filter((r) => r.id !== row.id) })}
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

          <div className="space-y-4 border-t border-line pt-4">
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
                      aria-pressed={!draft.jobUnknown && draft.jobNo === j.no}
                      onClick={() => patch({ jobNo: j.no, jobUnknown: false, site: null })}
                      className={choiceClass(!draft.jobUnknown && draft.jobNo === j.no)}
                    >
                      {j.no}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-pressed={draft.jobUnknown}
                    onClick={() => patch({ jobUnknown: !draft.jobUnknown, site: null })}
                    className={`${choiceClass(draft.jobUnknown)} col-span-3`}
                  >
                    工番が分からない
                  </button>
                </div>
                {draft.jobUnknown && (
                  <div className="mt-2">
                    <p className="mb-1.5 text-[11px] text-ink-3">工番は空欄で出します。どの現場の作業か、選んでください。</p>
                    <div className="grid grid-cols-3 gap-2" role="group" aria-label="現場">
                      {sites.map((site) => (
                        <button
                          key={site}
                          type="button"
                          aria-pressed={draft.site === site}
                          onClick={() => patch({ site })}
                          className={choiceClass(draft.site === site)}
                        >
                          {site}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </ChoiceGroup>
            ) : (
              <p className="text-[11px] text-ink-3">900 番台の工程は、工番を書きません。</p>
            )}

            <ChoiceGroup label="終了の時刻">
              <div className="grid grid-cols-4 gap-2">
                {timeOptions(slot.start + STEP_MIN, slot.end).map((t) => (
                  <button key={t} type="button" aria-pressed={end === t} onClick={() => patch({ end: t })} className={choiceClass(end === t)}>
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
              <ChoiceGroup label={`作業量${process ? `(${process.unit})` : ""}`}>
                <output
                  id="quantity"
                  aria-live="polite"
                  className="mb-2 flex min-h-[48px] items-center justify-end gap-2 rounded-btn border border-line bg-white px-3 text-[22px] font-extrabold text-navy"
                >
                  {draft.quantity === "" ? <span className="text-[13px] font-medium text-ink-3">数字を押してください</span> : draft.quantity}
                  <span className="text-[13px] font-bold text-ink-2">{process?.unit ?? ""}</span>
                </output>
                <div className="grid grid-cols-3 gap-2">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0"].map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => pressDigit(k)}
                      aria-label={k === "." ? "小数点" : `数字 ${k}`}
                      className={`${choiceClass(false)} text-[17px]`}
                    >
                      {k}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => pressDigit("back")}
                    aria-label="1 文字消す"
                    className={`${choiceClass(false)} flex items-center justify-center`}
                  >
                    <Delete aria-hidden className="h-5 w-5" />
                  </button>
                </div>
              </ChoiceGroup>
            )}

            <ChoiceGroup label="あてはまるものがあれば押す">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={draft.unexpected}
                  onClick={() => patch({ unexpected: !draft.unexpected })}
                  className={choiceClass(draft.unexpected)}
                >
                  突発の作業
                </button>
                <button
                  type="button"
                  aria-pressed={draft.estimated}
                  onClick={() => patch({ estimated: !draft.estimated })}
                  className={choiceClass(draft.estimated)}
                >
                  思い出して書いた
                </button>
              </div>
              {draft.unexpected && end !== null && end - slot.start < UNEXPECTED_MIN && (
                <p className="mt-1 text-[11px] text-amber">1 時間未満の突発は、書かなくてかまいません(元の作業の時間に含めます)。</p>
              )}
              {draft.estimated && <p className="mt-1 text-[11px] text-ink-3">メモに「推定」と入ります。</p>}
            </ChoiceGroup>

            <ChoiceGroup label="メモ(付けたいときだけ押す)">
              <div className="grid grid-cols-2 gap-2">
                {memoPresets.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={draft.memoTags.includes(tag)}
                    onClick={() => toggleMemoTag(tag)}
                    className={choiceClass(draft.memoTags.includes(tag))}
                  >
                    {tag}
                  </button>
                ))}
              </div>
              <details className="mt-2">
                <summary className="flex min-h-[44px] cursor-pointer items-center text-[12px] font-bold text-blue">
                  ほかのことを文字で書く
                </summary>
                <label htmlFor="memo" className="sr-only">
                  メモ(文字で書く)
                </label>
                <input
                  id="memo"
                  type="text"
                  value={draft.memoText}
                  maxLength={100}
                  onChange={(e) => patch({ memoText: e.target.value })}
                  className="input"
                />
              </details>
            </ChoiceGroup>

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

      <button type="button" disabled={!canSubmit} onClick={() => setStage("manager")} className="btn-teal w-full py-3 text-[15px] disabled:opacity-50">
        {proxy ? `${worker.name} の分を提出する` : "提出する"}
      </button>
      {!canSubmit && (
        <p className="text-center text-[11px] text-ink-3">
          {doneCodes.includes(worker.code) ? "この人の分は、提出済みです。" : "出勤から退勤まで、すべての時間を埋めると提出できます。"}
        </p>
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
