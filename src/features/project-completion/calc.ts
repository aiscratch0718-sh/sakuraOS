/**
 * 完工の比較の計算。純粋関数のみ(DB・React に依存しない)。
 *
 * 出典: さくら株式会社様への提案資料「予実原価管理」の「④ 完工: 最終原価と実績粗利 / 4 時点の比較 / 粗利率の動き」。
 *   4 時点      = 見積時 → 実行予算 → 施工中の見込み → 実績(最終原価)
 *   売上        = 見積時・実行予算は 受注金額、施工中の見込み・実績は 受注金額 + 合意済みの追加請求
 *   粗利・粗利率 = 売上 − 原価、粗利 ÷ 売上
 *   差が出た所   = 実績 − 実行予算(実行予算が無ければ出さない)
 */
import Decimal from "decimal.js";
import { BUDGET_CATEGORIES, marginPct, type BudgetCategory } from "@/features/project-budgets/calc";

/** 振り返りのメモの長さの上限(DB も 500 文字まで) */
export const MAX_COMPLETION_NOTE_LENGTH = 500;

export const COMPLETION_POINTS = ["estimate", "budget", "forecast", "final"] as const;
export type CompletionPoint = (typeof COMPLETION_POINTS)[number];
export const COMPLETION_POINT_LABEL: Record<CompletionPoint, string> = {
  estimate: "見積時",
  budget: "実行予算",
  forecast: "施工中の見込み",
  final: "実績",
};

/** 費目ごとの 4 時点の原価。無い時点は null(実行予算を作っていない・見込みを保存していない) */
export type FourPointCosts = {
  estimateYen: number | null;
  budgetYen: number | null;
  forecastYen: number | null;
  finalYen: number;
};

export type CompletionInput = {
  /** 受注金額(税抜) */
  contractYen: number;
  /** 合意済みの追加請求(税抜) */
  additionalYen: number;
  byCategory: Record<BudgetCategory, FourPointCosts>;
};

export type PointSummary = {
  point: CompletionPoint;
  saleYen: number;
  /** その時点の原価合計。数字が無い時点は null */
  costYen: number | null;
  profitYen: number | null;
  marginPct: number | null;
  /** 1 つ前の(数字がある)時点からの粗利率の動き(ポイント)。最初の時点・比べられないときは null */
  marginDeltaPt: number | null;
};

export type CategoryGap = {
  category: BudgetCategory;
  /** 実績 − 実行予算 */
  vsBudgetYen: number | null;
  /** 実績 − 見積時 */
  vsEstimateYen: number | null;
};

export type CompletionTotals = {
  total: FourPointCosts;
  points: PointSummary[];
  /** points と同じ中身を、時点の名前で引けるようにしたもの */
  byPoint: Record<CompletionPoint, PointSummary>;
  gaps: Record<BudgetCategory, CategoryGap>;
  totalGap: Omit<CategoryGap, "category">;
  /** 実行予算から差が出た費目(差の大きい順。差が 0 の費目は入らない) */
  gapRanking: CategoryGap[];
};

const clean = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);
const cleanOrNull = (n: number | null) => (n === null ? null : clean(n));

/** 4 つの費目すべてに数字があるときだけ合計する(1 つでも無ければ null) */
function sumOrNull(values: (number | null)[]): number | null {
  let sum = 0;
  for (const v of values) {
    if (v === null) return null;
    sum += v;
  }
  return sum;
}

export function calcCompletion(input: CompletionInput): CompletionTotals {
  const rows = Object.fromEntries(
    BUDGET_CATEGORIES.map((c) => {
      const r = input.byCategory[c];
      return [c, { estimateYen: cleanOrNull(r.estimateYen), budgetYen: cleanOrNull(r.budgetYen), forecastYen: cleanOrNull(r.forecastYen), finalYen: clean(r.finalYen) }];
    }),
  ) as Record<BudgetCategory, FourPointCosts>;
  const list = BUDGET_CATEGORIES.map((c) => rows[c]);

  const total: FourPointCosts = {
    estimateYen: sumOrNull(list.map((r) => r.estimateYen)),
    budgetYen: sumOrNull(list.map((r) => r.budgetYen)),
    forecastYen: sumOrNull(list.map((r) => r.forecastYen)),
    finalYen: list.reduce((s, r) => s + r.finalYen, 0),
  };

  const contract = clean(input.contractYen);
  const withAdditional = contract + clean(input.additionalYen);
  const costOf: Record<CompletionPoint, number | null> = { estimate: total.estimateYen, budget: total.budgetYen, forecast: total.forecastYen, final: total.finalYen };
  const saleOf: Record<CompletionPoint, number> = { estimate: contract, budget: contract, forecast: withAdditional, final: withAdditional };

  let previousMargin: number | null = null;
  const points = COMPLETION_POINTS.map((point): PointSummary => {
    const costYen = costOf[point];
    const saleYen = saleOf[point];
    const profitYen = costYen === null ? null : saleYen - costYen;
    const margin = profitYen === null ? null : marginPct(profitYen, saleYen);
    const marginDeltaPt =
      margin === null || previousMargin === null ? null : new Decimal(margin).minus(previousMargin).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toNumber();
    if (margin !== null) previousMargin = margin;
    return { point, saleYen, costYen, profitYen, marginPct: margin, marginDeltaPt };
  });

  const gapOf = (r: FourPointCosts) => ({
    vsBudgetYen: r.budgetYen === null ? null : r.finalYen - r.budgetYen,
    vsEstimateYen: r.estimateYen === null ? null : r.finalYen - r.estimateYen,
  });
  const gaps = Object.fromEntries(BUDGET_CATEGORIES.map((c) => [c, { category: c, ...gapOf(rows[c]) }])) as Record<BudgetCategory, CategoryGap>;
  const gapRanking = BUDGET_CATEGORIES.map((c) => gaps[c])
    .filter((g) => g.vsBudgetYen !== null && g.vsBudgetYen !== 0)
    .sort((a, b) => Math.abs(b.vsBudgetYen ?? 0) - Math.abs(a.vsBudgetYen ?? 0));

  const byPoint = Object.fromEntries(points.map((p) => [p.point, p])) as Record<CompletionPoint, PointSummary>;
  return { total, points, byPoint, gaps, totalGap: gapOf(total), gapRanking };
}

/** 粗利率の動きの表示: 「+1.2pt」「−3.4pt」「±0.0pt」(色だけに頼らないよう、必ず符号を付ける) */
export function signedPt(n: number): string {
  if (n === 0) return "±0.0pt";
  return `${n > 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}pt`;
}
