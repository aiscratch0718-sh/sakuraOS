/**
 * 実行予算の計算。純粋関数のみ(DB・React に依存しない)。
 * 画面(入力中の表示)と読み込み(一覧の合計)の両方がこれを使うので、数字が食い違わない。
 *
 * 出典: さくら株式会社様への提案資料「予実原価管理」の「② 受注: 実行予算の策定」。
 *   原価     = 数量 × 原価単価(円未満は四捨五入。見積の計算と同じ)
 *   差額     = 実行予算の原価 − 見積時の原価(実行予算で足した行は、見積時を 0 として扱う)
 *   粗利     = 受注金額(税抜)− 原価合計、粗利率 = 粗利 ÷ 受注金額
 *
 * 金額の計算は decimal.js で行う(小数の誤差を防ぐ)。
 */
import Decimal from "decimal.js";

export const BUDGET_CATEGORIES = ["labor", "subcontract", "material", "expense"] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

export const BUDGET_CATEGORY_LABEL: Record<BudgetCategory, string> = {
  labor: "労務費",
  subcontract: "外注費",
  material: "材料費",
  expense: "諸経費",
};

/** 明細の行数の上限(DB の関数も 300 行まで) */
export const MAX_BUDGET_LINES = 300;
export const MAX_REASON_LENGTH = 200;

export type BudgetLine = {
  /** 版をまたいで同じ行を見分けるキー(UUID) */
  lineKey: string;
  category: BudgetCategory;
  name: string;
  spec: string;
  unit: string;
  /** 見積時の数量・原価単価(写し)。実行予算で足した行は null */
  estimateQty: number | null;
  estimateUnitCostYen: number | null;
  qty: number;
  unitCostYen: number;
  /** 見積時から変えた理由 */
  reason: string;
};

export type BudgetLineResult = {
  /** 見積時の原価。実行予算で足した行は null */
  estimateCostYen: number | null;
  budgetCostYen: number;
  /** 実行予算 − 見積時(足した行は、実行予算の原価そのもの) */
  diffYen: number;
};

export type CategoryTotal = { estimateYen: number; budgetYen: number; diffYen: number };

export type BudgetTotals = {
  lines: BudgetLineResult[];
  byCategory: Record<BudgetCategory, CategoryTotal>;
  estimateCostYen: number;
  budgetCostYen: number;
  diffYen: number;
  estimateProfitYen: number;
  budgetProfitYen: number;
  /** 粗利率(%)。受注金額が 0 以下のときは null */
  estimateMarginPct: number | null;
  budgetMarginPct: number | null;
};

const num = (n: number) => (Number.isFinite(n) ? n : 0);

/** 原価 = 数量 × 原価単価(円未満は四捨五入) */
export function lineCostYen(qty: number, unitCostYen: number): number {
  return new Decimal(Math.max(0, num(qty))).mul(Math.max(0, num(unitCostYen))).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/** 粗利率(%・小数 1 桁)。売上が 0 以下のときは null */
export function marginPct(profitYen: number, saleYen: number): number | null {
  if (!(saleYen > 0)) return null;
  return new Decimal(profitYen).div(saleYen).mul(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toNumber();
}

export function calcBudget(lines: readonly BudgetLine[], contractYen: number): BudgetTotals {
  const byCategory = Object.fromEntries(
    BUDGET_CATEGORIES.map((c) => [c, { estimateYen: 0, budgetYen: 0, diffYen: 0 }]),
  ) as Record<BudgetCategory, CategoryTotal>;

  const results = lines.map((l): BudgetLineResult => {
    const estimateCostYen =
      l.estimateQty === null || l.estimateUnitCostYen === null ? null : lineCostYen(l.estimateQty, l.estimateUnitCostYen);
    const budgetCostYen = lineCostYen(l.qty, l.unitCostYen);
    const diffYen = budgetCostYen - (estimateCostYen ?? 0);
    const cat = byCategory[l.category];
    cat.estimateYen += estimateCostYen ?? 0;
    cat.budgetYen += budgetCostYen;
    cat.diffYen += diffYen;
    return { estimateCostYen, budgetCostYen, diffYen };
  });

  const estimateCostYen = BUDGET_CATEGORIES.reduce((s, c) => s + byCategory[c].estimateYen, 0);
  const budgetCostYen = BUDGET_CATEGORIES.reduce((s, c) => s + byCategory[c].budgetYen, 0);
  const sale = Math.max(0, Math.round(num(contractYen)));
  const estimateProfitYen = sale - estimateCostYen;
  const budgetProfitYen = sale - budgetCostYen;

  return {
    lines: results,
    byCategory,
    estimateCostYen,
    budgetCostYen,
    diffYen: budgetCostYen - estimateCostYen,
    estimateProfitYen,
    budgetProfitYen,
    estimateMarginPct: marginPct(estimateProfitYen, sale),
    budgetMarginPct: marginPct(budgetProfitYen, sale),
  };
}

/** 見積時から数量か原価単価が変わった行か(足した行は「変わった」扱い) */
export function isChanged(l: BudgetLine): boolean {
  return l.estimateQty === null || l.estimateUnitCostYen === null || l.qty !== l.estimateQty || l.unitCostYen !== l.estimateUnitCostYen;
}

/** 差額の表示: 「+12,000」「−8,000」「±0」(色だけに頼らないよう、必ず符号を付ける) */
export function signedYen(n: number): string {
  if (n === 0) return "±0";
  return `${n > 0 ? "+" : "−"}${Math.abs(n).toLocaleString("ja-JP")}`;
}
