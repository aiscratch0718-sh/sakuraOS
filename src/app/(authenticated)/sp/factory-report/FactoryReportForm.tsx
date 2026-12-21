"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, CircleAlert, CircleCheck, ClipboardList, Copy, Minus, Plus, Trash2, Users } from "lucide-react";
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
  CATEGORY_MEMO_PRESETS,
  needsJobNo,
  type ReportDate,
  type Job,
  type PlanItem,
  type Process,
  type QuickRow,
  type SampleWorker,
} from "@/features/factory-report/sample-masters";
import { ManagerView, SheetView, StageSteps, type Stage } from "./FactoryReportResult";
import { PaperSheet, isPartial, paperToRows, rowsToPaper, type PaperRow } from "./PaperSheet";

/** 出勤・退勤として選べる範囲(5:00〜23:00) */
const DAY_START = 5 * 60;
const DAY_END = 23 * 60;
const DEFAULT_CLOCK_IN = 8 * 60;
const DEFAULT_CLOCK_OUT = 17 * 60;
/** 突発として書くのは 1 時間以上(手順書の決まり) */
const UNEXPECTED_MIN = 60;
/** 作業量は 0.5 きざみ(㎡ など、小数で書く単位があるため) */
const QUANTITY_HALF = 0.5;
/** 作業量のプルダウンで選べる上限 */
const QUANTITY_MAX = 200;
/** 終了の時刻を 1 回で決める近道(分) */
const DURATION_SHORTCUTS = [30, 60, 90, 120];

/** 工程No の番台(用紙とエクセルの分け方) */
const PROCESS_GROUPS = [
  { from: 100, to: 200, label: "100 番台 配管" },
  { from: 200, to: 300, label: "200 番台 サポート・架台" },
  { from: 900, to: 1000, label: "900 番台 現場に紐づかない作業(工番は書きません)" },
];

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
  /** 開始を自分で選んだとき(選ばなければ、空いている最初の時刻) */
  start: number | null;
  end: number | null;
  /** 作業量の整数の部分(空は「書かない」) */
  quantity: string;
  /** 作業量に 0.5 を足す */
  quantityHalf: boolean;
  /** 間接の行に付ける工番(用紙の記入例のように、付けたいときだけ) */
  quickJobNo: string | null;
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
  start: null,
  end: null,
  quantity: "",
  quantityHalf: false,
  quickJobNo: null,
  category: "normal",
  unexpected: false,
  estimated: false,
  memoTags: [],
  memoText: "",
};

/** 1 人ぶんの日報 */
type DayReport = { clockIn: number; clockOut: number; rows: ReportRow[] };
/** 昼休憩は、初めから入れておく(違う日は消せる) */
const LUNCH_ROW_ID = "lunch";
const LUNCH_ROW: ReportRow = {
  id: LUNCH_ROW_ID,
  start: 12 * 60,
  end: 13 * 60,
  jobNo: null,
  processNo: null,
  content: "昼休憩",
  quantity: null,
  unit: "",
  category: "break",
  unexpected: false,
  memo: "",
};
const EMPTY_REPORT: DayReport = { clockIn: DEFAULT_CLOCK_IN, clockOut: DEFAULT_CLOCK_OUT, rows: [LUNCH_ROW] };

/** 用紙の形で入れるときは、紙と同じく、何も書いていないところから始める */
const EMPTY_PAPER_REPORT: DayReport = { clockIn: DEFAULT_CLOCK_IN, clockOut: DEFAULT_CLOCK_OUT, rows: [] };

/** 入力のしかた: 用紙と同じ表のマスを押す / 朝礼の指示を押す */
type Mode = "paper" | "easy";

/** かんたん入力で、いま選んでいるもの(朝礼の指示 / 休憩・電話など) */
type Pick = { kind: "plan"; index: number } | { kind: "quick"; key: string };

/** 色の役割: 時間=橙 / 工程=青 / 工番=緑 / 作業量=紫。作業区分は CATEGORY_TONE */
type Tone = "blue" | "teal" | "amber" | "purple" | "red" | "gray";

const TONE: Record<Tone, { dot: string; text: string; box: string; on: string; tint: string }> = {
  blue: { dot: "bg-blue", text: "text-blue", box: "border-blue/30 bg-blue-bg/40", on: "border-blue bg-blue text-white", tint: "border-blue/40 bg-blue-bg text-blue" },
  teal: { dot: "bg-teal", text: "text-teal", box: "border-teal/30 bg-teal-bg/40", on: "border-teal bg-teal text-white", tint: "border-teal/40 bg-teal-bg text-teal" },
  amber: { dot: "bg-amber", text: "text-amber", box: "border-amber/30 bg-amber-bg/50", on: "border-amber bg-amber text-white", tint: "border-amber/40 bg-amber-bg text-amber" },
  purple: { dot: "bg-purple", text: "text-purple", box: "border-purple/30 bg-purple-bg/50", on: "border-purple bg-purple text-white", tint: "border-purple/40 bg-purple-bg text-purple" },
  red: { dot: "bg-red", text: "text-red", box: "border-red/30 bg-red-bg/40", on: "border-red bg-red text-white", tint: "border-red/40 bg-red-bg text-red" },
  gray: { dot: "bg-ink-2", text: "text-ink-2", box: "border-line bg-graybg", on: "border-navy bg-navy text-white", tint: "border-line bg-white text-ink-2" },
};

const CATEGORY_TONE: Record<WorkCategory, Tone> = {
  normal: "blue",
  rework: "red",
  waiting: "amber",
  indirect: "purple",
  break: "teal",
};

/** 行の左のふちと、1 日の帯の色 */
const CATEGORY_EDGE: Record<WorkCategory, string> = {
  normal: "border-l-blue",
  rework: "border-l-red",
  waiting: "border-l-amber",
  indirect: "border-l-purple",
  break: "border-l-teal",
};
const CATEGORY_BAR: Record<WorkCategory, string> = {
  normal: "bg-blue",
  rework: "bg-red",
  waiting: "bg-amber-2",
  indirect: "bg-purple",
  break: "bg-teal",
};

const CHOICE_BASE =
  "min-h-[44px] rounded-btn border px-2 py-2 text-[13px] font-bold leading-tight transition-colors motion-reduce:transition-none";
/** 選ぶボタン。選んだものは、その欄の色で塗る */
const choiceClass = (on: boolean, tone: Tone = "blue") => `${CHOICE_BASE} ${on ? TONE[tone].on : "border-line bg-white text-ink"}`;
/** 意味の色をうすく付けたボタン(作業区分・1 回で入る行) */
const tintClass = (on: boolean, tone: Tone) => `${CHOICE_BASE} ${on ? TONE[tone].on : TONE[tone].tint}`;

export function FactoryReportForm({
  dates,
  self,
  members,
  plan,
  processes,
  jobs,
  quickRows,
  memoPresets,
  sites,
}: {
  /** 選べる日付。先頭が今日 */
  dates: ReportDate[];
  /** ログインした人(自分で入れるときの作業者。代わりに入れるときの記入者) */
  self: SampleWorker;
  /** 代わりに入れるときに選べる、班のメンバー */
  members: SampleWorker[];
  /** 朝礼で指示された作業 */
  plan: PlanItem[];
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
  const [dateIndex, setDateIndex] = useState(0);
  const [mode, setMode] = useState<Mode>("paper");
  /** 用紙の形の、書きかけのマスも含めた内容(作業者ごと) */
  const [paper, setPaper] = useState<Record<string, PaperRow[]>>({});
  const [pick, setPick] = useState<Pick | null>(null);
  /** 指示の作業量を変えたとき(空は、指示の目安のまま) */
  const [planQuantity, setPlanQuantity] = useState("");
  /** 指示にない作業などを、くわしく入れる欄を開いているか */
  const [detailOpen, setDetailOpen] = useState(false);
  /** 工場長が工番を直した行 */
  const [fixedIds, setFixedIds] = useState<string[]>([]);
  const date = dates[dateIndex] ?? dates[0]!;

  const worker = (proxy ? members.find((m) => m.code === activeCode) : undefined) ?? (proxy ? members[0]! : self);
  const emptyReport = mode === "paper" ? EMPTY_PAPER_REPORT : EMPTY_REPORT;
  const report = reports[worker.code] ?? emptyReport;
  const { clockIn, clockOut, rows } = report;

  const sorted = useMemo(() => sortRows(rows), [rows]);
  const gaps = useMemo(() => findGaps(clockIn, clockOut, rows), [clockIn, clockOut, rows]);
  const slot = useMemo(() => nextSlot(clockIn, clockOut, rows), [clockIn, clockOut, rows]);
  const sum = useMemo(() => totals(rows), [rows]);
  const byJob = useMemo(() => totalsByJob(rows), [rows]);

  const process = processes.find((p) => p.no === draft.processNo) ?? null;
  const jobRequired = process ? needsJobNo(process.no) : true;
  // 選んだ終了が、いまの空き時間の外になったら選び直し
  // 開始は、空いている時間の中から選べる。選ばなければ、空いている最初の時刻
  const pickedGap = draft.start !== null ? gaps.find((g) => draft.start! >= g.start && draft.start! < g.end) : undefined;
  const start = pickedGap ? draft.start! : (slot?.start ?? clockIn);
  /** いまの開始から、続けて入れられる最後の時刻 */
  const limit = pickedGap ? pickedGap.end : (slot?.end ?? clockOut);
  const startOptions = gaps.flatMap((g) => timeOptions(g.start, g.end - STEP_MIN));
  const end = slot && draft.end !== null && draft.end > start && draft.end <= limit ? draft.end : null;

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
  const copySource =
    proxy && rows.every((r) => r.id === LUNCH_ROW_ID)
      ? members.find((m) => m.code !== worker.code && (reports[m.code]?.rows.some((r) => r.id !== LUNCH_ROW_ID) ?? false))
      : undefined;

  function updateReport(next: Partial<DayReport>) {
    setReports((all) => ({ ...all, [worker.code]: { ...(all[worker.code] ?? emptyReport), ...next } }));
    setError(null);
  }

  function patch(next: Partial<Draft>) {
    setDraft((d) => ({ ...d, ...next }));
    setError(null);
  }

  function stepQuantity(delta: number) {
    const next = Math.min(QUANTITY_MAX, Math.max(0, (Number(draft.quantity) || 0) + delta));
    patch({ quantity: next === 0 ? "" : String(next) });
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
    const quantity =
      draft.quantity === "" && !draft.quantityHalf ? null : (Number(draft.quantity) || 0) + (draft.quantityHalf ? QUANTITY_HALF : 0);
    if (quantity !== null && !Number.isFinite(quantity)) return setError("作業量を入れ直してください。");
    const unknown = jobRequired && draft.jobUnknown;
    const memo = [draft.estimated ? "推定" : "", unknown ? `現場: ${draft.site}` : "", ...draft.memoTags, draft.memoText.trim()]
      .filter(Boolean)
      .join(" / ");
    const row: ReportRow = {
      id: crypto.randomUUID(),
      start,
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
      start,
      // 終了を選んであれば、その時刻まで。選んでいなければ、決まった長さ
      end: end ?? Math.min(start + q.minutes, limit),
      // 間接の行は、工番を付けても付けなくてもよい(付けても、現場の原価には入らない)
      jobNo: q.category === "indirect" ? draft.quickJobNo : null,
      processNo: null,
      content: q.content,
      quantity: null,
      unit: "",
      category: q.category,
      unexpected: false,
      memo: "",
    };
    updateReport({ rows: [...rows, row] });
    patch({ start: null, end: null, quickJobNo: null });
  }

  /** 工場長が、空欄の工番を決める(手順書: 翌朝に管理者が確認。直した内容はメモに残す) */
  function assignJob(rowId: string, jobNo: string) {
    updateReport({
      rows: rows.map((r) => (r.id === rowId ? { ...r, jobNo, memo: [r.memo, `工場長が工番を ${jobNo} に決定`].filter(Boolean).join(" / ") } : r)),
    });
    setFixedIds((ids) => [...ids, rowId]);
    dropPaper();
  }

  /** 指示の作業量のうち、まだ入れていない分(同じ指示を 2 回に分けて入れても、二重に数えないように) */
  function planRemaining(item: PlanItem): number {
    const done = rows.filter((r) => r.jobNo === item.jobNo && r.processNo === item.processNo).reduce((sum, r) => sum + (r.quantity ?? 0), 0);
    return Math.max(0, item.quantity - done);
  }

  const paperRows = paper[worker.code] ?? rowsToPaper(sorted);
  const partialCount = mode === "paper" ? paperRows.filter(isPartial).length : 0;

  /** 用紙のマスを書いたとき: そろった行だけを、日報の行にする */
  function changePaper(next: PaperRow[]) {
    setPaper((all) => ({ ...all, [worker.code]: next }));
    updateReport({ rows: paperToRows(next, processes) });
  }

  /** 用紙の形を、いまの行から作り直す(ほかの入れ方で行を変えたとき) */
  function dropPaper() {
    setPaper((all) => Object.fromEntries(Object.entries(all).filter(([code]) => code !== worker.code)));
  }

  function switchMode(next: Mode) {
    setMode(next);
    setPaper({});
    setPick(null);
    setError(null);
  }

  /** かんたん入力: 選んだ作業を、押した時刻まで 1 行で入れる */
  function addPicked(endAt: number) {
    if (!pick) return;
    const base = { id: crypto.randomUUID(), start, end: endAt, unexpected: false, memo: "" };
    if (pick.kind === "plan") {
      const item = plan[pick.index];
      const proc = item ? processes.find((p) => p.no === item.processNo) : undefined;
      if (!item || !proc) return;
      const quantity = planQuantity === "" ? planRemaining(item) : Number(planQuantity);
      updateReport({
        rows: [...rows, { ...base, jobNo: item.jobNo, processNo: proc.no, content: proc.name, quantity: quantity > 0 ? quantity : null, unit: proc.unit, category: "normal" }],
      });
    } else {
      const q = quickRows.find((x) => x.key === pick.key);
      if (!q) return;
      updateReport({ rows: [...rows, { ...base, jobNo: null, processNo: null, content: q.content, quantity: null, unit: "", category: q.category }] });
    }
    setPick(null);
    setPlanQuantity("");
    setDraft(EMPTY_DRAFT);
  }

  function choose(next: Pick) {
    const same = pick !== null && JSON.stringify(pick) === JSON.stringify(next);
    setPick(same ? null : next);
    setPlanQuantity("");
    setError(null);
  }

  function copyFrom(source: SampleWorker) {
    const from = reports[source.code];
    if (!from) return;
    updateReport({ clockIn: from.clockIn, clockOut: from.clockOut, rows: from.rows.map((r) => ({ ...r, id: crypto.randomUUID() })) });
    dropPaper();
  }

  function switchWorker(code: string) {
    setPick(null);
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
    setPaper({});
    setFixedIds([]);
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
          today={date.label}
          jobs={jobs}
          fixedIds={fixedIds}
          onAssignJob={assignJob}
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
          dateLabel={date.short}
          fixedIds={fixedIds}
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

  const canSubmit = rows.length > 0 && gaps.length === 0 && partialCount === 0 && !doneCodes.includes(worker.code);

  return (
    <div className="space-y-4">
      <StageSteps stage={stage} />
      <p className="rounded-btn border border-amber/30 bg-amber-bg/50 px-3 py-2 text-[11px] leading-relaxed text-ink-2">
        紙の作業日報と同じ内容を、スマホから入れる見本です。入れた内容は保存されません(名前・工番・数字は見本)。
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
              proxy ? "border-navy bg-navy text-white" : "border-navy/40 bg-white text-navy"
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
                const on = worker.code === m.code;
                return (
                  <button
                    key={m.code}
                    type="button"
                    aria-pressed={on}
                    onClick={() => switchWorker(m.code)}
                    className={`${CHOICE_BASE} text-left ${
                      on ? TONE.blue.on : done ? TONE.teal.tint : count > 0 ? TONE.amber.tint : "border-line bg-white text-ink"
                    }`}
                  >
                    <span className="flex items-center gap-1">
                      {done && <Check aria-hidden className="h-3.5 w-3.5" />}
                      {m.name}
                    </span>
                    <span className="block text-[11px] font-medium opacity-90">
                      {m.code}・{done ? "提出済" : count > 0 ? `入力中 ${count} 行` : "まだ"}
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
      <section className="overflow-hidden rounded-card border border-line bg-white" aria-label="日付と出勤・退勤">
        <div className="bg-navy px-4 py-3 text-white">
          <label htmlFor="reportDate" className="mb-1 block text-[11px] font-bold opacity-80">
            日付(前の日の分も選べます)
          </label>
          <select
            id="reportDate"
            value={dateIndex}
            onChange={(e) => setDateIndex(Number(e.target.value))}
            className="min-h-[44px] w-full rounded-btn border-0 bg-white px-3 text-[16px] font-extrabold text-navy"
          >
            {dates.map((d, i) => (
              <option key={d.short} value={i}>
                {d.label}
                {i === 0 ? "(今日)" : ""}
              </option>
            ))}
          </select>
          <div className="mt-2 text-[13px]">
            氏名 <span className="font-extrabold">{worker.name}</span> / 作業者コード <span className="font-extrabold">{worker.code}</span>
          </div>
        </div>
        <div className="space-y-2 p-4">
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
        </div>
      </section>

      {/* 入れ方の切り替え */}
      <div role="group" aria-label="入れ方" className="grid grid-cols-2 gap-2">
        {(
          [
            { key: "paper", label: "用紙と同じ形", sub: "マスを押して書く" },
            { key: "easy", label: "かんたん入力", sub: "朝礼の指示を押す" },
          ] as const
        ).map((m) => (
          <button
            key={m.key}
            type="button"
            aria-pressed={mode === m.key}
            onClick={() => switchMode(m.key)}
            className={`min-h-[52px] rounded-btn border-2 px-2 py-1.5 text-center ${mode === m.key ? "border-navy bg-navy text-white" : "border-line bg-white text-ink-2"}`}
          >
            <span className="block text-[14px] font-extrabold">{m.label}</span>
            <span className="block text-[11px] opacity-80">{m.sub}</span>
          </button>
        ))}
      </div>

      {mode === "paper" ? (
        <section aria-labelledby="paper-heading" className="space-y-2">
          <h2 id="paper-heading" className="px-1 text-[13px] font-extrabold text-navy">
            {worker.name} の作業日報({rows.length} 行)
          </h2>
          <DayBar clockIn={clockIn} clockOut={clockOut} rows={sorted} gaps={gaps} />
          {copySource && (
            <button type="button" onClick={() => copyFrom(copySource)} className={`${tintClass(false, "blue")} inline-flex w-full items-center justify-center gap-1.5`}>
              <Copy aria-hidden className="h-4 w-4" />
              {copySource.name} と同じ内容にする
            </button>
          )}
          <PaperSheet
            rows={paperRows}
            onChange={changePaper}
            clockIn={clockIn}
            clockOut={clockOut}
            processes={processes}
            jobs={orderedJobs}
            quickRows={quickRows}
            memoPresets={memoPresets}
            sites={sites}
          />
          {partialCount > 0 && (
            <p role="status" className="rounded-btn bg-amber-bg px-3 py-2 text-[12px] font-bold text-amber">
              書きかけの行が {partialCount} 行あります(色の付いた行)。開始・終了・作業内容を入れてください。
            </p>
          )}
        </section>
      ) : (
        <>
      {/* 書いた行 */}
      <section aria-labelledby="rows-heading" className="space-y-2">
        <h2 id="rows-heading" className="px-1 text-[13px] font-extrabold text-navy">
          {worker.name} の今日の作業({rows.length} 行)
        </h2>
        <DayBar clockIn={clockIn} clockOut={clockOut} rows={sorted} gaps={gaps} />
        {sorted.length === 0 ? (
          <div className="panel-pad space-y-3 py-5 text-center text-[12px] text-ink-3">
            <p>まだ行がありません。下から、最初の作業を足してください。</p>
            {copySource && (
              <button
                type="button"
                onClick={() => copyFrom(copySource)}
                className={`${tintClass(false, "blue")} inline-flex w-full items-center justify-center gap-1.5`}
              >
                <Copy aria-hidden className="h-4 w-4" />
                {copySource.name} と同じ内容にする
              </button>
            )}
          </div>
        ) : (
          <ol className="space-y-2">
            {sorted.map((row, index) => (
              <li key={row.id} className={`panel flex items-start gap-3 border-l-[6px] py-3 pl-3 pr-2 ${CATEGORY_EDGE[row.category]}`}>
                <div className="w-[4.5rem] flex-shrink-0 text-[14px] font-extrabold leading-tight text-navy">
                  <span className="block text-[10px] font-bold text-ink-3">No.{index + 1}</span>
                  {formatTime(row.start)}
                  <span className="block text-[11px] font-bold text-ink-3">〜 {formatTime(row.end)}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-bold text-ink">
                    {row.processNo !== null && <span className="mr-1 text-ink-3">{row.processNo}</span>}
                    {row.content}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-2">
                    <span className={CATEGORY_PILL[row.category]}>{CATEGORY_LABEL[row.category]}</span>
                    {row.jobNo && <span className="pill-teal">工番 {row.jobNo}</span>}
                    {row.quantity !== null && (
                      <span className="font-bold text-purple">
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
        <section className="overflow-hidden rounded-card border-2 border-navy/40 bg-white" aria-labelledby="add-heading">
          <h2 id="add-heading" className="bg-navy-2 px-4 py-2.5 text-[15px] font-extrabold text-white">
            {formatTime(start)} からの作業を足す
          </h2>

          <div className="space-y-3 p-3">
            {/* かんたん入力: 朝礼の指示を押す → 終わった時刻を押す */}
            <div className="rounded-btn border border-blue/30 bg-blue-bg/40 p-3">
              <div className="mb-2 flex items-center gap-2 text-blue">
                <ClipboardList aria-hidden className="h-5 w-5" />
                <span className="text-[14px] font-extrabold">朝礼で指示された作業</span>
              </div>
              <div className="space-y-2">
                {plan.map((item, i) => {
                  const proc = processes.find((x) => x.no === item.processNo);
                  if (!proc) return null;
                  const on = pick?.kind === "plan" && pick.index === i;
                  const doneMin = rows.filter((r) => r.jobNo === item.jobNo && r.processNo === item.processNo).reduce((sum, r) => sum + (r.end - r.start), 0);
                  return (
                    <button
                      key={`${item.jobNo}-${item.processNo}`}
                      type="button"
                      aria-pressed={on}
                      onClick={() => choose({ kind: "plan", index: i })}
                      className={`flex min-h-[60px] w-full items-center gap-3 rounded-btn border px-3 py-2.5 text-left transition-colors motion-reduce:transition-none ${
                        on ? TONE.blue.on : "border-line bg-white text-ink"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-extrabold">
                          {proc.no} {proc.name}
                        </span>
                        <span className="block text-[12px] opacity-80">
                          工番 {item.jobNo} / 目安 {item.quantity} {proc.unit}
                        </span>
                      </span>
                      {doneMin > 0 && (
                        <span className={`flex-shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${on ? "bg-white text-blue" : "bg-teal-bg text-teal"}`}>
                          入力済 {formatHours(doneMin)}h
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-btn border border-line bg-graybg p-3">
              <div className="mb-2 text-[12px] font-bold text-ink-2">休憩・電話など</div>
              <div className="grid grid-cols-2 gap-2">
                {quickRows.map((q) => {
                  const on = pick?.kind === "quick" && pick.key === q.key;
                  return (
                    <button key={q.key} type="button" aria-pressed={on} onClick={() => choose({ kind: "quick", key: q.key })} className={tintClass(on, CATEGORY_TONE[q.category])}>
                      {q.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {pick && (
              <div role="group" aria-labelledby="until-head" className="rounded-btn border-2 border-amber bg-amber-bg/70 p-3">
                <div id="until-head" className="text-[15px] font-extrabold text-amber">
                  {formatTime(start)} から、何時まででしたか
                </div>
                <p className="mb-2 text-[11px] text-ink-2">時刻を押すと、そのまま 1 行入ります。</p>
                {pick.kind === "plan" && plan[pick.index] && (
                  <div className="mb-2 flex items-center gap-2">
                    <label htmlFor="planQuantity" className="text-[12px] font-bold text-ink-2">
                      作業量
                    </label>
                    <select
                      id="planQuantity"
                      value={planQuantity === "" ? planRemaining(plan[pick.index]!) : planQuantity}
                      onChange={(e) => setPlanQuantity(e.target.value)}
                      className="input min-h-[44px] w-24 text-center text-[16px] font-extrabold text-purple"
                    >
                      <option value="0">書かない</option>
                      {Array.from({ length: QUANTITY_MAX }, (_, n) => n + 1).map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                    <span className="text-[12px] text-ink-2">
                      {processes.find((x) => x.no === plan[pick.index]!.processNo)?.unit}(目安の残り。違うときだけ変える)
                    </span>
                  </div>
                )}
                <div className="grid grid-cols-4 gap-2">
                  {timeOptions(start + STEP_MIN, limit).map((t) => (
                    <button key={t} type="button" onClick={() => addPicked(t)} aria-label={`${formatTime(t)} まで`} className={`${tintClass(false, "amber")} bg-white`}>
                      <span className="block text-[15px]">{formatTime(t)}</span>
                      <span className="block text-[10px] font-medium opacity-80">{formatHours(t - start)}h</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              aria-expanded={detailOpen}
              onClick={() => {
                setDetailOpen(!detailOpen);
                setPick(null);
              }}
              className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-btn border border-line bg-white px-3 text-left text-[13px] font-bold text-ink-2"
            >
              指示にない作業・手直し・工番が分からないとき
              <ChevronDown aria-hidden className={`h-5 w-5 flex-shrink-0 transition-transform motion-reduce:transition-none ${detailOpen ? "rotate-180" : ""}`} />
            </button>

            {detailOpen && (
              <div className="space-y-3">
            <Step n={1} tone="amber" label="時間" value={end !== null ? `${formatHours(end - start)} 時間` : undefined}>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="startTime" className="mb-1 block text-[11px] font-bold text-ink-2">
                    開始
                  </label>
                  <select
                    id="startTime"
                    value={start}
                    onChange={(e) => patch({ start: Number(e.target.value), end: null })}
                    className="input min-h-[48px] text-[18px] font-extrabold text-navy"
                  >
                    {startOptions.map((t) => (
                      <option key={t} value={t}>
                        {formatTime(t)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="endTime" className="mb-1 block text-[11px] font-bold text-ink-2">
                    終了
                  </label>
                  <select
                    id="endTime"
                    value={end ?? ""}
                    onChange={(e) => patch({ end: e.target.value === "" ? null : Number(e.target.value) })}
                    className="input min-h-[48px] text-[18px] font-extrabold text-navy"
                  >
                    <option value="">選ぶ</option>
                    {timeOptions(start + STEP_MIN, limit).map((t) => (
                      <option key={t} value={t}>
                        {formatTime(t)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {DURATION_SHORTCUTS.filter((m) => start + m <= limit).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={end === start + m}
                    onClick={() => patch({ end: start + m })}
                    className={`${tintClass(end === start + m, "amber")} flex-1 whitespace-nowrap`}
                  >
                    {m < 60 ? `${m} 分` : `${formatHours(m)} 時間`}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-ink-2">
                開始は、前の行の終わりが自動で入ります(変えることもできます)。いちばん近い 30 分に丸めます(8:10 → 8:00、8:20 → 8:30)。電話などの中断は、15 分以上なら 1 行、15 分未満は前後の作業に含めます。
              </p>
            </Step>

            <div className="rounded-btn border border-line bg-graybg p-3">
              <div className="mb-2 text-[12px] font-bold text-ink-2">休憩・電話・会議など(押すと、すぐ 1 行入ります)</div>
              <div className="grid grid-cols-2 gap-2">
                {quickRows.map((q) => (
                  <button key={q.key} type="button" onClick={() => addQuickRow(q)} className={tintClass(false, CATEGORY_TONE[q.category])}>
                    {q.label}
                    <span className="ml-1 text-[11px] font-medium opacity-80">
                      {formatHours((end ?? Math.min(start + q.minutes, limit)) - start)}h
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-ink-3">長さを変えるときは、先に上の「終了」を選んでください。</p>
              <div className="mt-2 border-t border-line pt-2">
                <div className="mb-1.5 text-[11px] font-bold text-ink-2">間接の行に工番を付ける(付けたいときだけ)</div>
                <div className="flex flex-wrap gap-2" role="group" aria-label="間接の行の工番">
                  <button type="button" aria-pressed={draft.quickJobNo === null} onClick={() => patch({ quickJobNo: null })} className={`${choiceClass(draft.quickJobNo === null, "gray")} flex-1 whitespace-nowrap`}>
                    付けない
                  </button>
                  {orderedJobs.map((j) => (
                    <button
                      key={j.no}
                      type="button"
                      aria-pressed={draft.quickJobNo === j.no}
                      onClick={() => patch({ quickJobNo: j.no })}
                      aria-label={`間接に ${j.no} を付ける`}
                      className={`${choiceClass(draft.quickJobNo === j.no, "teal")} flex-1 whitespace-nowrap`}
                    >
                      {j.no}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] text-ink-3">片付けの手伝いなど。工番を付けても、その時間は現場の原価には入りません(間接として集計します)。</p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-[11px] font-bold text-ink-3">
              <span className="h-px flex-1 bg-line" />
              工番の付く作業は、下の 2 〜 5 を選ぶ
              <span className="h-px flex-1 bg-line" />
            </div>

            <Step n={2} tone="blue" label="工程" value={process ? `${process.no} ${process.name}` : undefined}>
              {PROCESS_GROUPS.map((g) => {
                const list = processes.filter((p) => p.no >= g.from && p.no < g.to);
                return (
                  <div key={g.from} className="mb-3 last:mb-0">
                    <div className="mb-1.5 text-[11px] font-bold text-ink-2">{g.label}</div>
                    {list.length === 0 ? (
                      <p className="rounded-btn border border-dashed border-line bg-white px-3 py-2.5 text-[12px] text-ink-3">
                        工程の一覧が、まだ決まっていません。一覧をいただいたら、ここに入ります。
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {list.map((p) => (
                          <button
                            key={p.no}
                            type="button"
                            aria-pressed={draft.processNo === p.no}
                            onClick={() => patch({ processNo: p.no })}
                            className={`${choiceClass(draft.processNo === p.no, "blue")} text-left`}
                          >
                            <span className={`mr-1 ${draft.processNo === p.no ? "opacity-80" : "text-blue"}`}>{p.no}</span>
                            {p.name}
                            {p.tentative && <span className="ml-1 text-[10px] font-medium opacity-80">(番号は仮)</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </Step>

            <Step
              n={3}
              tone="teal"
              label="工番"
              value={!jobRequired ? "書かない" : draft.jobUnknown ? (draft.site ?? "分からない") : (draft.jobNo ?? undefined)}
            >
              {jobRequired ? (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    {orderedJobs.map((j) => (
                      <button
                        key={j.no}
                        type="button"
                        aria-pressed={!draft.jobUnknown && draft.jobNo === j.no}
                        onClick={() => patch({ jobNo: j.no, jobUnknown: false, site: null })}
                        className={choiceClass(!draft.jobUnknown && draft.jobNo === j.no, "teal")}
                      >
                        {j.no}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-pressed={draft.jobUnknown}
                      onClick={() => patch({ jobUnknown: !draft.jobUnknown, site: null })}
                      className={`${tintClass(draft.jobUnknown, "amber")} col-span-3`}
                    >
                      工番が分からない
                    </button>
                  </div>
                  {draft.jobUnknown && (
                    <div className="mt-2">
                      <p className="mb-1.5 text-[11px] text-ink-2">工番は空欄で出します。どの現場の作業か、選んでください。</p>
                      <div className="grid grid-cols-3 gap-2" role="group" aria-label="現場">
                        {sites.map((site) => (
                          <button
                            key={site}
                            type="button"
                            aria-pressed={draft.site === site}
                            onClick={() => patch({ site })}
                            className={choiceClass(draft.site === site, "amber")}
                          >
                            {site}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-[12px] text-ink-2">900 番台の工程は、工番を書きません。</p>
              )}
            </Step>

            <Step n={4} tone={CATEGORY_TONE[draft.category]} label="作業区分" value={CATEGORY_LABEL[draft.category]}>
              <div className="grid grid-cols-3 gap-2">
                {JOB_CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={draft.category === c}
                    onClick={() =>
                      patch({ category: c, memoTags: draft.memoTags.filter((t) => !(CATEGORY_MEMO_PRESETS[draft.category] ?? []).includes(t)) })
                    }
                    className={tintClass(draft.category === c, CATEGORY_TONE[c])}
                  >
                    {CATEGORY_LABEL[c]}
                  </button>
                ))}
              </div>
              {(CATEGORY_MEMO_PRESETS[draft.category] ?? []).length > 0 && (
                <div className="mt-2">
                  <div className="mb-1.5 text-[11px] font-bold text-ink-2">
                    {draft.category === "waiting" ? "何を待ちましたか(メモに入ります)" : "何を直しましたか(メモに入ります)"}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(CATEGORY_MEMO_PRESETS[draft.category] ?? []).map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={draft.memoTags.includes(tag)}
                        onClick={() => toggleMemoTag(tag)}
                        className={`${tintClass(draft.memoTags.includes(tag), CATEGORY_TONE[draft.category])} flex-1 whitespace-nowrap`}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <p className="mt-1.5 text-[11px] text-ink-2">手直し = やり直し / 手待ち = 材料・図面・指示待ち。迷ったら「通常」にして、メモに一言。</p>
            </Step>

            {draft.category !== "waiting" && (
              <Step
                n={5}
                tone="purple"
                label="作業量"
                value={
                  draft.quantity === "" && !draft.quantityHalf
                    ? "書かない"
                    : `${(Number(draft.quantity) || 0) + (draft.quantityHalf ? QUANTITY_HALF : 0)} ${process?.unit ?? ""}`
                }
              >
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => stepQuantity(-1)} aria-label="1 減らす" className={`${tintClass(false, "purple")} flex w-12 flex-shrink-0 items-center justify-center`}>
                    <Minus aria-hidden className="h-5 w-5" />
                  </button>
                  <label htmlFor="quantity" className="sr-only">
                    作業量
                  </label>
                  <select
                    id="quantity"
                    value={draft.quantity}
                    onChange={(e) => patch({ quantity: e.target.value })}
                    className="input min-h-[48px] flex-1 text-center text-[18px] font-extrabold text-purple"
                  >
                    <option value="">書かない</option>
                    {Array.from({ length: QUANTITY_MAX }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={() => stepQuantity(1)} aria-label="1 増やす" className={`${tintClass(false, "purple")} flex w-12 flex-shrink-0 items-center justify-center`}>
                    <Plus aria-hidden className="h-5 w-5" />
                  </button>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={draft.quantityHalf}
                    onClick={() => patch({ quantityHalf: !draft.quantityHalf })}
                    className={`${tintClass(draft.quantityHalf, "purple")} whitespace-nowrap px-3`}
                  >
                    0.5 を足す
                  </button>
                  <p className="text-[11px] text-ink-2">単位: {process?.unit ?? "工程を選ぶと出ます"}。12.5 ㎡ のような半端は、12 を選んで「0.5 を足す」。</p>
                </div>
              </Step>
            )}

            <details className="rounded-btn border border-line bg-graybg">
              <summary className="flex min-h-[44px] cursor-pointer items-center px-3 text-[12px] font-bold text-ink-2">
                そのほか(突発・思い出して書いた・メモ)
                {(draft.unexpected || draft.estimated || draft.memoTags.length > 0 || draft.memoText.trim() !== "") && (
                  <span className="pill-amber ml-2">入力あり</span>
                )}
              </summary>
              <div className="space-y-3 px-3 pb-3">
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" aria-pressed={draft.unexpected} onClick={() => patch({ unexpected: !draft.unexpected })} className={tintClass(draft.unexpected, "amber")}>
                    突発の作業
                  </button>
                  <button type="button" aria-pressed={draft.estimated} onClick={() => patch({ estimated: !draft.estimated })} className={choiceClass(draft.estimated, "gray")}>
                    思い出して書いた
                  </button>
                </div>
                {draft.unexpected && end !== null && end - start < UNEXPECTED_MIN && (
                  <p className="text-[11px] text-amber">1 時間未満の突発は、書かなくてかまいません(元の作業の時間に含めます)。</p>
                )}
                {draft.estimated && <p className="text-[11px] text-ink-2">メモに「推定」と入ります。</p>}
                <div>
                  <div className="mb-1.5 text-[11px] font-bold text-ink-2">メモ(付けたいときだけ押す)</div>
                  <div className="grid grid-cols-2 gap-2">
                    {memoPresets.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={draft.memoTags.includes(tag)}
                        onClick={() => toggleMemoTag(tag)}
                        className={choiceClass(draft.memoTags.includes(tag), "gray")}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label htmlFor="memo" className="mb-1 block text-[11px] font-bold text-ink-2">
                    ほかのことを文字で書く(書かなくてかまいません)
                  </label>
                  <input id="memo" type="text" value={draft.memoText} maxLength={100} onChange={(e) => patch({ memoText: e.target.value })} className="input" />
                </div>
              </div>
            </details>

            {error && (
              <p role="alert" className="rounded-btn bg-red-bg px-3 py-2 text-[13px] font-bold text-red">
                {error}
              </p>
            )}

            <button type="button" onClick={addRow} className="btn-primary flex w-full items-center justify-center gap-1.5 py-3.5 text-[15px]">
              <Plus aria-hidden className="h-4 w-4" />
              この行を足す
            </button>
              </div>
            )}
          </div>
        </section>
      ) : (
        <div role="status" className="panel-pad flex items-start gap-3 border-teal/40 bg-teal-bg">
          <CircleCheck aria-hidden className="mt-0.5 h-5 w-5 flex-shrink-0 text-teal" />
          <p className="text-[13px] font-bold leading-relaxed text-ink">
            出勤から退勤まで、すべての時間が埋まりました。内容を確かめて提出してください。
          </p>
        </div>
      )}
        </>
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
          {doneCodes.includes(worker.code)
            ? "この人の分は、提出済みです。"
            : partialCount > 0
              ? "書きかけの行を書き終えると、提出できます。"
              : "出勤から退勤まで、すべての時間を埋めると提出できます。"}
        </p>
      )}
    </div>
  );
}

/** 番号と色の付いた、入力の 1 区切り。右に、いま選んでいる内容を出す */
function Step({ n, tone, label, value, children }: { n: number; tone: Tone; label: string; value?: string; children: React.ReactNode }) {
  const id = `step-${n}`;
  return (
    <div role="group" aria-labelledby={id} className={`rounded-btn border p-3 ${TONE[tone].box}`}>
      <div className="mb-2 flex items-center gap-2">
        <span aria-hidden className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold text-white ${TONE[tone].dot}`}>
          {n}
        </span>
        <span id={id} className={`text-[14px] font-extrabold ${TONE[tone].text}`}>
          {label}
        </span>
        {value && <span className="ml-auto truncate rounded-full bg-white px-2.5 py-0.5 text-[12px] font-bold text-ink">{value}</span>}
      </div>
      {children}
    </div>
  );
}

/** 出勤から退勤までを、作業区分の色の帯で見せる(空いている時間は白) */
function DayBar({ clockIn, clockOut, rows, gaps }: { clockIn: number; clockOut: number; rows: ReportRow[]; gaps: { start: number; end: number }[] }) {
  const total = clockOut - clockIn;
  const parts = [
    ...rows.map((r) => ({ start: Math.max(r.start, clockIn), end: Math.min(r.end, clockOut), cls: CATEGORY_BAR[r.category] })),
    ...gaps.map((g) => ({ start: g.start, end: g.end, cls: "bg-white" })),
  ]
    .filter((x) => x.end > x.start)
    .sort((a, b) => a.start - b.start);
  const used = CATEGORY_ORDER.filter((c) => rows.some((r) => r.category === c));
  return (
    <div className="panel px-3 py-2.5" aria-hidden>
      <div className="flex h-4 overflow-hidden rounded-full border border-line bg-white">
        {parts.map((x) => (
          <span key={`${x.start}-${x.end}`} className={`${x.cls} border-r border-white/70 last:border-r-0`} style={{ width: `${((x.end - x.start) / total) * 100}%` }} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] font-bold text-ink-3">
        <span>{formatTime(clockIn)}</span>
        <span>{gaps.length > 0 ? "白いところが、まだ書いていない時間" : "すべて埋まりました"}</span>
        <span>{formatTime(clockOut)}</span>
      </div>
      {used.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-2">
          {used.map((c) => (
            <span key={c} className="inline-flex items-center gap-1">
              <span className={`h-2.5 w-2.5 rounded-sm ${CATEGORY_BAR[c]}`} />
              {CATEGORY_LABEL[c]}
            </span>
          ))}
        </div>
      )}
    </div>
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
