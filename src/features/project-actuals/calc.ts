/**
 * 施工中の予実の計算。純粋関数のみ(DB・React に依存しない)。
 *
 * 出典: さくら株式会社様への提案資料「予実原価管理」の「③ 施工: 実績原価の集計・予実管理」。
 *   発生済み       = 日報 × 時給 + 仕入の請求 + 領収書(費目ごと)
 *   完成時の予想   = 発生済み + 残りの見込み
 *   予算との差     = 完成時の予想 − 実行予算(実行予算が無いときは出さない)
 *   完成時の予想粗利 = 受注金額(税抜)− 完成時の予想原価
 *
 * 時給が入っていない人の労務費は「人工(時間 ÷ 8)× 実行予算の労務単価の平均」で概算する。
 * 概算の金額と人工は、画面に必ず「概算」と出せるよう、別に返す。
 */
import Decimal from "decimal.js";
import { BUDGET_CATEGORIES, marginPct, type BudgetCategory } from "@/features/project-budgets/calc";

/** 残りの見込みのメモの長さの上限(DB も 200 文字まで) */
export const MAX_FORECAST_NOTE_LENGTH = 200;
/** 1 人工 = 8 時間 */
export const HOURS_PER_MAN_DAY = 8;

/** DB の関数 project_actual_costs が返すもの */
export type ActualFacts = {
  laborRatedYen: number;
  laborRatedHours: number;
  /** 時給が入っていない人の時間 */
  laborUnratedHours: number;
  laborUnratedPeople: number;
  subcontractYen: number;
  materialYen: number;
  /** 仕入の請求のリース・雑費 */
  expenseSupplierYen: number;
  /** 領収書 */
  expenseReceiptYen: number;
  supplierCount: number;
  receiptCount: number;
};

export type LaborActual = {
  yen: number;
  hours: number;
  manDays: number;
  /** うち概算(時給が無い人の分)。概算できないときは 0 */
  estimatedYen: number;
  estimatedManDays: number;
  /** 時給が無い人がいるのに、労務単価が分からず概算できなかった */
  cannotEstimate: boolean;
};

const d1 = (n: Decimal) => n.toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toNumber();

/**
 * 労務費の発生済み。
 * @param budgetLaborRateYen 実行予算の労務単価の平均(1 人工あたり)。実行予算が無い・労務費の行が無いときは null
 */
export function laborActual(facts: ActualFacts, budgetLaborRateYen: number | null): LaborActual {
  const unratedManDays = new Decimal(Math.max(0, facts.laborUnratedHours)).div(HOURS_PER_MAN_DAY);
  const canEstimate = budgetLaborRateYen !== null && budgetLaborRateYen > 0;
  const estimatedYen = canEstimate ? unratedManDays.mul(budgetLaborRateYen).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber() : 0;
  const hours = Math.max(0, facts.laborRatedHours) + Math.max(0, facts.laborUnratedHours);
  return {
    yen: Math.round(facts.laborRatedYen) + estimatedYen,
    hours,
    manDays: d1(new Decimal(hours).div(HOURS_PER_MAN_DAY)),
    estimatedYen,
    estimatedManDays: d1(unratedManDays),
    cannotEstimate: facts.laborUnratedHours > 0 && !canEstimate,
  };
}

/** 実行予算の労務単価の平均 = 労務費の原価合計 ÷ 数量合計(人工) */
export function averageLaborRate(lines: readonly { category: BudgetCategory; qty: number; unitCostYen: number }[]): number | null {
  let qty = new Decimal(0);
  let cost = new Decimal(0);
  for (const l of lines) {
    if (l.category !== "labor" || !(l.qty > 0)) continue;
    qty = qty.plus(l.qty);
    cost = cost.plus(new Decimal(l.qty).mul(l.unitCostYen));
  }
  return qty.gt(0) ? cost.div(qty).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber() : null;
}

export type CategoryActual = {
  /** 見積時・実行予算。実行予算が無いときは null */
  estimateYen: number | null;
  budgetYen: number | null;
  actualYen: number;
  remainingYen: number;
  /** 完成時の予想 = 発生済み + 残りの見込み */
  forecastYen: number;
  /** 完成時の予想 − 実行予算 */
  diffYen: number | null;
};

export type ActualTotals = {
  byCategory: Record<BudgetCategory, CategoryActual>;
  total: CategoryActual;
  /** 完成時の予想粗利・粗利率 */
  forecastProfitYen: number;
  forecastMarginPct: number | null;
  /** 実行予算の上での粗利率(比べる用)。実行予算が無いときは null */
  budgetMarginPct: number | null;
  /** 発生済み ÷ 実行予算(%)。実行予算が無い・0 のときは null */
  spentPct: number | null;
};

export function calcActuals(input: {
  contractYen: number;
  /** 実行予算が無いときは null */
  budget: Record<BudgetCategory, { estimateYen: number; budgetYen: number }> | null;
  actual: Record<BudgetCategory, number>;
  remaining: Record<BudgetCategory, number>;
}): ActualTotals {
  const clean = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);
  const byCategory = {} as Record<BudgetCategory, CategoryActual>;
  const total: CategoryActual = { estimateYen: input.budget ? 0 : null, budgetYen: input.budget ? 0 : null, actualYen: 0, remainingYen: 0, forecastYen: 0, diffYen: input.budget ? 0 : null };

  for (const c of BUDGET_CATEGORIES) {
    const b = input.budget?.[c] ?? null;
    const actualYen = clean(input.actual[c]);
    const remainingYen = clean(input.remaining[c]);
    const forecastYen = actualYen + remainingYen;
    byCategory[c] = {
      estimateYen: b ? b.estimateYen : null,
      budgetYen: b ? b.budgetYen : null,
      actualYen,
      remainingYen,
      forecastYen,
      diffYen: b ? forecastYen - b.budgetYen : null,
    };
    total.actualYen += actualYen;
    total.remainingYen += remainingYen;
    total.forecastYen += forecastYen;
    if (b) {
      total.estimateYen = (total.estimateYen ?? 0) + b.estimateYen;
      total.budgetYen = (total.budgetYen ?? 0) + b.budgetYen;
    }
  }
  if (total.budgetYen !== null) total.diffYen = total.forecastYen - total.budgetYen;

  const sale = clean(input.contractYen);
  const forecastProfitYen = sale - total.forecastYen;
  return {
    byCategory,
    total,
    forecastProfitYen,
    forecastMarginPct: marginPct(forecastProfitYen, sale),
    budgetMarginPct: total.budgetYen === null ? null : marginPct(sale - total.budgetYen, sale),
    spentPct: total.budgetYen && total.budgetYen > 0 ? d1(new Decimal(total.actualYen).div(total.budgetYen).mul(100)) : null,
  };
}

/** 「予算の残りを入れる」: 実行予算 − 発生済み(マイナスにはしない) */
export function remainingFromBudget(budgetYen: number | null, actualYen: number): number {
  return budgetYen === null ? 0 : Math.max(0, Math.round(budgetYen) - Math.round(actualYen));
}
