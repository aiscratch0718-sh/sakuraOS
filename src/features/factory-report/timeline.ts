/**
 * 工場の作業日報(製造部)— 時間の計算。画面から切り離した純粋な関数だけを置く。
 *
 * もとは紙の用紙「作業日報(製造部)」(2026-12-18 版 v3)。用紙の決まりをそのまま使う:
 *  - 時刻は 30 分きざみ
 *  - 作業が変わるたびに 1 行。休憩・電話対応・手伝いも 1 行
 *  - 作業区分は 通常 / 手直し / 手待ち / 間接 / 休憩 のどれか 1 つ
 *
 * 時刻は「0 時からの分」(8:00 = 480)で持つ。
 */

export const STEP_MIN = 30;

export type WorkCategory = "normal" | "rework" | "waiting" | "indirect" | "break";

export const CATEGORY_LABEL: Record<WorkCategory, string> = {
  normal: "通常",
  rework: "手直し",
  waiting: "手待ち",
  indirect: "間接",
  break: "休憩",
};

/** 用紙に並んでいる順 */
export const CATEGORY_ORDER: WorkCategory[] = ["normal", "rework", "waiting", "indirect", "break"];

export type ReportRow = {
  id: string;
  /** 開始(0 時からの分) */
  start: number;
  /** 終了(0 時からの分)。start より後 */
  end: number;
  /** 工番。間接・休憩・900 番台の工程では null */
  jobNo: string | null;
  /** 工程No。間接・休憩では null のことがある */
  processNo: number | null;
  /** 作業内容(工程を選んだときは工程の名前) */
  content: string;
  /** 作業量。分からないときは null */
  quantity: number | null;
  /** 単位(工程で決まる) */
  unit: string;
  category: WorkCategory;
  /** 突発の作業(1 時間以上のとき、工番を書いて○) */
  unexpected: boolean;
  memo: string;
};

export type Gap = { start: number; end: number };

/** 480 → "8:00" */
export function formatTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}

/** 90 → "1.5" (時間。30 分きざみなので小数 1 桁で足りる) */
export function formatHours(min: number): string {
  const h = min / 60;
  return Number.isInteger(h) ? String(h) : h.toFixed(1);
}

/** from から to まで、30 分きざみの時刻を並べる(両端を含む) */
export function timeOptions(from: number, to: number): number[] {
  const out: number[] = [];
  for (let t = from; t <= to; t += STEP_MIN) out.push(t);
  return out;
}

/** 開始の早い順に並べる(元の配列は変えない) */
export function sortRows(rows: ReportRow[]): ReportRow[] {
  return [...rows].sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * 出勤から退勤までのうち、まだ 1 行も書かれていない時間。
 * 用紙の「休憩も 1 行書く」の決まりどおり、休憩も行があれば埋まったものとして数える。
 */
export function findGaps(clockIn: number, clockOut: number, rows: ReportRow[]): Gap[] {
  const gaps: Gap[] = [];
  let cursor = clockIn;
  for (const row of sortRows(rows)) {
    if (row.end <= cursor) continue;
    if (row.start >= clockOut) break;
    if (row.start > cursor) gaps.push({ start: cursor, end: Math.min(row.start, clockOut) });
    cursor = Math.max(cursor, row.end);
    if (cursor >= clockOut) break;
  }
  if (cursor < clockOut) gaps.push({ start: cursor, end: clockOut });
  return gaps;
}

/** 出勤より前、または退勤より後にはみ出している行 */
export function rowsOutsideShift(clockIn: number, clockOut: number, rows: ReportRow[]): ReportRow[] {
  return rows.filter((r) => r.start < clockIn || r.end > clockOut);
}

export type Totals = {
  /** 区分ごとの分 */
  byCategory: Record<WorkCategory, number>;
  /** 書いた行の合計(休憩を含む) */
  written: number;
  /** 働いた時間 = 書いた行の合計 − 休憩 */
  worked: number;
  /** 工番に付く時間 = 通常 + 手直し(原価として工番に乗る分) */
  onJob: number;
};

export function totals(rows: ReportRow[]): Totals {
  const byCategory: Record<WorkCategory, number> = { normal: 0, rework: 0, waiting: 0, indirect: 0, break: 0 };
  for (const r of rows) byCategory[r.category] += r.end - r.start;
  const written = CATEGORY_ORDER.reduce((sum, c) => sum + byCategory[c], 0);
  return {
    byCategory,
    written,
    worked: written - byCategory.break,
    onJob: byCategory.normal + byCategory.rework,
  };
}

export type JobTotal = { jobNo: string; minutes: number };

/** 工番ごとの時間(通常 + 手直し)。原価管理表に写るのはこの数字 */
export function totalsByJob(rows: ReportRow[]): JobTotal[] {
  const map = new Map<string, number>();
  for (const r of rows) {
    if (!r.jobNo) continue;
    if (r.category !== "normal" && r.category !== "rework") continue;
    map.set(r.jobNo, (map.get(r.jobNo) ?? 0) + (r.end - r.start));
  }
  return [...map.entries()].map(([jobNo, minutes]) => ({ jobNo, minutes })).sort((a, b) => b.minutes - a.minutes);
}

/**
 * 次に書く行の開始と、終了として選べるいちばん遅い時刻。
 * 空いている時間があれば、いちばん早い空きを先に埋める。空きが無ければ null。
 */
export function nextSlot(clockIn: number, clockOut: number, rows: ReportRow[]): Gap | null {
  return findGaps(clockIn, clockOut, rows)[0] ?? null;
}
