/**
 * ダッシュボードの集計ロジック。純粋関数のみ(DB・React に依存しない)。
 * 日付はタイムゾーンずれを避けるため、YYYY-MM-DD の文字列で扱う(基準は日本時間)。
 */

/** 今期の始まりの月。さくら株式会社の決算期に合わせて変える(2026-11-29 時点の前提: 4 月始まり) */
export const FISCAL_YEAR_START_MONTH = 4;
/** 承認待ちを「滞留」とみなす日数(提出からこの日数以上たったもの) */
export const STALE_APPROVAL_DAYS = 3;
/** グラフに出す月数(今月を含む) */
export const CHART_MONTHS = 6;
/** 資格の期限を「近い」とみなす日数 */
export const QUALIFICATION_WARN_DAYS = 14;

export function todayInTokyo(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(now);
}

export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** "2026-11-29" → "2026-11" */
export function monthKey(ymd: string): string {
  return ymd.slice(0, 7);
}

/** その月を n か月ずらした月の 1 日 */
export function shiftMonthStart(ymd: string, months: number): string {
  const [y, m] = ymd.split("-").map(Number) as [number, number];
  const dt = new Date(Date.UTC(y, m - 1 + months, 1));
  return dt.toISOString().slice(0, 10);
}

/** 今期の初日(例: 4 月始まりで 2026-11-29 → 2026-04-01、2027-02-10 → 2026-04-01) */
export function fiscalYearStart(today: string, startMonth: number = FISCAL_YEAR_START_MONTH): string {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const year = m >= startMonth ? y : y - 1;
  return `${year}-${String(startMonth).padStart(2, "0")}-01`;
}

/** 日付の差(日数)。to - from */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** 割合(%)を整数で。分母が 0 のときは null(「0%」と「計算できない」を区別する) */
export function ratePct(numerator: number, denominator: number): number | null {
  return denominator > 0 ? Math.round((numerator / denominator) * 100) : null;
}

/** 売上・原価の 1 件分(どちらも円) */
export type MoneyEvent = { date: string; yen: number };

export type MonthlyFinance = {
  /** "2026-11" */
  month: string;
  /** "11月" */
  label: string;
  revenueYen: number;
  costYen: number;
  profitYen: number;
};

/** today を含む直近 months か月ぶんの、月ごとの売上・原価・利益(データが無い月は 0) */
export function buildMonthlyFinance(
  today: string,
  revenue: MoneyEvent[],
  cost: MoneyEvent[],
  months: number = CHART_MONTHS,
): MonthlyFinance[] {
  const sumBy = (events: MoneyEvent[]) => {
    const map = new Map<string, number>();
    for (const e of events) map.set(monthKey(e.date), (map.get(monthKey(e.date)) ?? 0) + e.yen);
    return map;
  };
  const rev = sumBy(revenue);
  const cst = sumBy(cost);
  return Array.from({ length: months }, (_, i) => {
    const month = monthKey(shiftMonthStart(today, i - (months - 1)));
    const revenueYen = Math.round(rev.get(month) ?? 0);
    const costYen = Math.round(cst.get(month) ?? 0);
    return { month, label: `${Number(month.slice(5))}月`, revenueYen, costYen, profitYen: revenueYen - costYen };
  });
}

export type FinanceTotal = {
  revenueYen: number;
  costYen: number;
  profitYen: number;
  /** 利益率(%、小数 1 桁)。売上が 0 のときは null */
  profitRatePct: number | null;
};

/** from 以降(その日を含む)の合計 */
export function sumFinance(from: string, revenue: MoneyEvent[], cost: MoneyEvent[]): FinanceTotal {
  const total = (events: MoneyEvent[]) =>
    Math.round(events.filter((e) => e.date >= from).reduce((sum, e) => sum + e.yen, 0));
  const revenueYen = total(revenue);
  const costYen = total(cost);
  const profitYen = revenueYen - costYen;
  return {
    revenueYen,
    costYen,
    profitYen,
    profitRatePct: revenueYen > 0 ? Math.round((profitYen / revenueYen) * 1000) / 10 : null,
  };
}

/** 「3時間前」「2日前」のような経過の表記 */
export function elapsedLabel(fromIso: string, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(fromIso)) / 60_000));
  if (minutes < 60) return `${Math.max(1, minutes)}分前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}時間前`;
  return `${Math.floor(hours / 24)}日前`;
}

export function formatYen(yen: number): string {
  return `¥${Math.round(yen).toLocaleString("ja-JP")}`;
}
