/**
 * 工場の作業日報 — 原価管理表に入る数字の計算。純粋な関数だけを置く。
 *
 * 考え方は、お客様のエクセル「製造部 工程別原価管理表」(2026-12 版)の「作業日報」シートに合わせる:
 *  - 作業時間(h)      = 終了 − 開始
 *  - 標準時間換算(h)  = 作業量 × 原単位(分/単位) ÷ 60   ※ 通常の作業で、作業量があるときだけ
 *  - 実際原価(円)     = 作業時間 × 等級別の単価          ※ 休憩は就業時間・原価に含めない
 *  - 能率             = 標準時間換算 ÷ 実績時間(通常の作業のみ)。100% で標準どおり
 *  - 稼働率           = 通常の作業 ÷ 就業時間(休憩を除く)
 */
import type { ReportRow, WorkCategory } from "./timeline";

/** エクセルの「作業区分」の書き方(用紙の「間接」は、エクセルでは「間接作業」) */
export const SHEET_CATEGORY_LABEL: Record<WorkCategory, string> = {
  normal: "通常",
  rework: "手直し",
  waiting: "手待ち",
  indirect: "間接作業",
  break: "休憩",
};

export type SheetRow = {
  id: string;
  jobNo: string;
  processNo: number | null;
  processName: string;
  category: WorkCategory;
  /** 作業時間(h) */
  hours: number;
  quantity: number | null;
  unit: string;
  /** 標準時間換算(h)。出せないときは null */
  standardHours: number | null;
  /** 単価(円/h)。休憩は null */
  rateYen: number | null;
  /** 実際原価(円)。休憩は 0 */
  costYen: number;
  memo: string;
  unexpected: boolean;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * 日報の 1 行を、原価管理表の 1 行にする。
 * @param stdMinutes 工程No → 原単位(分/単位)。一覧に無い工程は標準時間を出さない
 */
export function toSheetRow(row: ReportRow, stdMinutes: ReadonlyMap<number, number>, rateYen: number): SheetRow {
  const hours = (row.end - row.start) / 60;
  const std = row.processNo !== null ? stdMinutes.get(row.processNo) : undefined;
  const standardHours =
    row.category === "normal" && row.quantity !== null && std !== undefined ? round1((row.quantity * std) / 60) : null;
  const isBreak = row.category === "break";
  return {
    id: row.id,
    jobNo: row.jobNo ?? "",
    processNo: row.processNo,
    processName: row.content,
    category: row.category,
    hours,
    quantity: row.quantity,
    unit: row.unit,
    standardHours,
    rateYen: isBreak ? null : rateYen,
    costYen: isBreak ? 0 : Math.round(hours * rateYen),
    memo: row.memo,
    unexpected: row.unexpected,
  };
}

export type JobSummary = {
  jobNo: string;
  /** その工番に付いた時間(通常 + 手直し + 手待ち) */
  hours: number;
  costYen: number;
  /** 能率を出せる行(通常・作業量あり)の実績時間と標準時間 */
  measuredHours: number;
  standardHours: number;
  /** 能率(0〜)。出せないときは null */
  efficiency: number | null;
};

/** 工番ごとの時間・原価・能率。工番の無い行(間接・休憩・900 番台)は入らない */
export function summarizeByJob(rows: SheetRow[]): JobSummary[] {
  const map = new Map<string, JobSummary>();
  for (const r of rows) {
    if (!r.jobNo || r.category === "break" || r.category === "indirect") continue;
    const s = map.get(r.jobNo) ?? { jobNo: r.jobNo, hours: 0, costYen: 0, measuredHours: 0, standardHours: 0, efficiency: null };
    s.hours += r.hours;
    s.costYen += r.costYen;
    if (r.standardHours !== null) {
      s.measuredHours += r.hours;
      s.standardHours += r.standardHours;
    }
    map.set(r.jobNo, s);
  }
  return [...map.values()]
    .map((s) => ({ ...s, standardHours: round1(s.standardHours), efficiency: s.measuredHours > 0 ? s.standardHours / s.measuredHours : null }))
    .sort((a, b) => b.hours - a.hours);
}

export type DaySummary = {
  /** 就業時間(休憩を除く) */
  workedHours: number;
  normalHours: number;
  /** 稼働率 = 通常 ÷ 就業。就業が 0 のときは null */
  utilization: number | null;
  costYen: number;
};

export function summarizeDay(rows: SheetRow[]): DaySummary {
  let workedHours = 0;
  let normalHours = 0;
  let costYen = 0;
  for (const r of rows) {
    if (r.category === "break") continue;
    workedHours += r.hours;
    costYen += r.costYen;
    if (r.category === "normal") normalHours += r.hours;
  }
  return { workedHours, normalHours, utilization: workedHours > 0 ? normalHours / workedHours : null, costYen };
}

/** 0.923 → "92%" */
export function formatPercent(ratio: number | null): string {
  return ratio === null ? "—" : `${Math.round(ratio * 100)}%`;
}

export function formatYen(yen: number): string {
  return `${yen.toLocaleString("ja-JP")} 円`;
}

/**
 * 画面が自動で確かめること。紙の手順では、AI が「要確認」にしていた項目にあたる。
 * 画面からは選ぶだけなので、番号の読み違い・30 分きざみでない時刻は起きない。
 */
export type AutoCheck = { key: string; label: string; ok: boolean; detail: string };

export function autoChecks(input: {
  rows: ReportRow[];
  gapCount: number;
  knownProcessNos: ReadonlySet<number>;
  knownJobNos: ReadonlySet<string>;
}): AutoCheck[] {
  const { rows, gapCount, knownProcessNos, knownJobNos } = input;
  const unknownNo = rows.filter(
    (r) => (r.processNo !== null && !knownProcessNos.has(r.processNo)) || (r.jobNo !== null && !knownJobNos.has(r.jobNo)),
  ).length;
  const offStep = rows.filter((r) => r.start % 30 !== 0 || r.end % 30 !== 0).length;
  const noJob = rows.filter((r) => r.jobNo === null && r.processNo !== null && r.processNo < 900).length;
  return [
    {
      key: "gap",
      label: "出勤から退勤まで、空いている時間がない",
      ok: gapCount === 0,
      detail: gapCount === 0 ? "すべて埋まっています" : `${gapCount} か所、空いています`,
    },
    {
      key: "master",
      label: "工番・工程No が、すべて一覧にある",
      ok: unknownNo === 0,
      detail: unknownNo === 0 ? "一覧から選ぶので、読み違いが起きません" : `${unknownNo} 行、一覧に無い番号です`,
    },
    {
      key: "step",
      label: "時刻が 30 分きざみ",
      ok: offStep === 0,
      detail: offStep === 0 ? "選べる時刻が 30 分きざみだけです" : `${offStep} 行、30 分きざみではありません`,
    },
    {
      key: "job",
      label: "工番が空欄の行",
      ok: noJob === 0,
      detail: noJob === 0 ? "ありません" : `${noJob} 行あります。メモの現場名を見て、工番を決めてください`,
    },
  ];
}
