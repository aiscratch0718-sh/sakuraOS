/**
 * 見積の計算(原価・上乗せ率 → 見積単価・金額・粗利)。純粋関数のみ(DB・React に依存しない)。
 * 画面(入力中の表示)とサーバー(保存前の計算し直し)の両方がこれを使うので、数字が食い違わない。
 *
 * 出典: お客様のデモ「SAKURA OS 見積・入金デモ」の「2. 見積作成」。式はデモと同じ:
 *   見積単価 = 原価単価 ×(1 + 上乗せ率 ÷ 100)を 10 円単位に切り上げ
 *   金額     = 見積単価 × 数量(円未満は四捨五入)
 *   現場経費 = 1 日あたりの見積単価 × 工期の日数(着工予定日〜完工予定日。両端を含む。最小 1 日)
 *   税抜合計 = 材料 + 人工 + 現場経費 − 値引き
 *   消費税   = 税抜合計 × 税率(円未満は切り捨て)
 *   粗利     = 税抜合計 − 原価合計、粗利率 = 粗利 ÷ 税抜合計
 *
 * 金額の計算は decimal.js で行う(小数の誤差で 10 円ずれるのを防ぐ。
 * 例: 1000 円 × 1.3 は、ふつうの小数計算だと 1300.0000000000002 になり、切り上げで 1310 円になってしまう)。
 */
import Decimal from "decimal.js";

/** 見積単価を丸める単位(円) */
export const PRICE_ROUND_UNIT_YEN = 10;
export const DEFAULT_TAX_RATE = 0.1;
export const DEFAULT_TARGET_MARGIN_PCT = 25;
export const DEFAULT_MATERIAL_MARKUP_PCT = 30;
export const DEFAULT_LABOR_MARKUP_PCT = 25;
export const DEFAULT_SITE_COST_PER_DAY_YEN = 3500;
export const DEFAULT_SITE_MARKUP_PCT = 20;
/** 明細の行数の上限(材料 + 人工。DB の関数は 300 行まで) */
export const MAX_LINES = 200;

export type MaterialLine = {
  /** 画面の中だけで使う行の ID */
  key: string;
  /** 原価表の材料(cost_items.id)。手入力の行は null */
  costItemId: string | null;
  code: string;
  name: string;
  spec: string;
  unit: string;
  unitCostYen: number;
  qty: number;
  markupPct: number;
};

export type LaborLine = {
  key: string;
  /** 職種 */
  name: string;
  /** 1 人工あたりの原価 */
  unitCostYen: number;
  /** 人工数 */
  qty: number;
  markupPct: number;
};

export type SiteExpense = {
  /** 現場経費の原価(1 日あたり) */
  costPerDayYen: number;
  markupPct: number;
};

export type EstimateDraft = {
  materials: MaterialLine[];
  labor: LaborLine[];
  site: SiteExpense;
  /** 値引き(税抜・円) */
  discountYen: number;
  /** 着工予定日・完工予定日(YYYY-MM-DD。未入力は "") */
  workStart: string;
  workEnd: string;
  taxRate: number;
  targetMarginPct: number;
};

export type LineResult = {
  /** 見積単価 */
  unitPriceYen: number;
  /** 金額 = 見積単価 × 数量 */
  amountYen: number;
  /** 原価 = 原価単価 × 数量 */
  costYen: number;
  profitYen: number;
};

export type EstimateTotals = {
  materials: LineResult[];
  labor: LineResult[];
  site: LineResult & { days: number };
  materialSaleYen: number;
  materialCostYen: number;
  laborSaleYen: number;
  laborCostYen: number;
  /** 税抜合計(値引き後) */
  saleYen: number;
  costYen: number;
  profitYen: number;
  /** 粗利率(%)。税抜合計が 0 以下のときは null */
  marginPct: number | null;
  taxYen: number;
  totalYen: number;
  /** 目標粗利率に届くまでに、あといくら見積金額が必要か(届いていれば 0) */
  gapToTargetYen: number;
  /** 原価に対する平均の上乗せ率(%)。原価が 0 のときは null */
  averageMarkupPct: number | null;
};

const num = (n: number) => (Number.isFinite(n) ? n : 0);

/** 見積単価 = 原価 ×(1 + 上乗せ率)を 10 円単位に切り上げ */
export function priceFromCost(unitCostYen: number, markupPct: number): number {
  const price = new Decimal(num(unitCostYen)).mul(new Decimal(100).plus(num(markupPct))).div(100);
  return Math.max(0, price.div(PRICE_ROUND_UNIT_YEN).ceil().mul(PRICE_ROUND_UNIT_YEN).toNumber());
}

function lineResult(unitCostYen: number, markupPct: number, qty: number): LineResult {
  const unitPriceYen = priceFromCost(unitCostYen, markupPct);
  const q = new Decimal(Math.max(0, num(qty)));
  const amountYen = q.mul(unitPriceYen).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  const costYen = q.mul(num(unitCostYen)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  return { unitPriceYen, amountYen, costYen, profitYen: amountYen - costYen };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 工期の日数(両端を含む)。どちらかが未入力・順序が逆のときは 0 */
export function workDays(start: string, end: string): number {
  if (!DATE_RE.test(start) || !DATE_RE.test(end)) return 0;
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
  return days >= 1 ? days : 0;
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const round1 = (d: Decimal) => d.toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toNumber();

export function calcEstimate(draft: EstimateDraft): EstimateTotals {
  const materials = draft.materials.map((l) => lineResult(l.unitCostYen, l.markupPct, l.qty));
  const labor = draft.labor.map((l) => lineResult(l.unitCostYen, l.markupPct, l.qty));
  const days = workDays(draft.workStart, draft.workEnd);
  const site = { ...lineResult(draft.site.costPerDayYen, draft.site.markupPct, days), days };

  const materialSaleYen = sum(materials.map((m) => m.amountYen));
  const materialCostYen = sum(materials.map((m) => m.costYen));
  const laborSaleYen = sum(labor.map((l) => l.amountYen));
  const laborCostYen = sum(labor.map((l) => l.costYen));
  const discountYen = Math.max(0, Math.round(num(draft.discountYen)));

  const saleYen = materialSaleYen + laborSaleYen + site.amountYen - discountYen;
  const costYen = materialCostYen + laborCostYen + site.costYen;
  const profitYen = saleYen - costYen;
  const taxYen = saleYen > 0 ? new Decimal(saleYen).mul(num(draft.taxRate)).floor().toNumber() : 0;

  const target = Math.min(90, Math.max(0, num(draft.targetMarginPct)));
  // 目標粗利率 t に届く見積金額 = 原価 ÷(1 − t)
  const needed = new Decimal(costYen).div(new Decimal(100).minus(target).div(100));
  const gap = needed.minus(saleYen).ceil().toNumber();

  return {
    materials,
    labor,
    site,
    materialSaleYen,
    materialCostYen,
    laborSaleYen,
    laborCostYen,
    saleYen,
    costYen,
    profitYen,
    marginPct: saleYen > 0 ? round1(new Decimal(profitYen).div(saleYen).mul(100)) : null,
    taxYen,
    totalYen: saleYen + taxYen,
    gapToTargetYen: Math.max(0, gap),
    averageMarkupPct: costYen > 0 ? round1(new Decimal(profitYen).div(costYen).mul(100)) : null,
  };
}

/** DB の関数 save_estimate に渡す明細 1 行 */
export type EstimateItemPayload = {
  kind: "material" | "labor" | "site" | "discount";
  name: string;
  spec: string;
  quantity: number;
  unit: string;
  unit_price_yen: number;
  unit_cost_yen: number | null;
  markup_pct: number | null;
  cost_item_id: string | null;
  cost_code: string | null;
};

export const SITE_ITEM_NAME = "現場経費";
export const SITE_ITEM_SPEC = "車両・駐車場・消耗品";
export const DISCOUNT_ITEM_NAME = "出精値引き";
export const LABOR_UNIT = "人工";

/**
 * 入力の内容を、保存する明細の並び(材料 → 人工 → 現場経費 → 値引き)にする。
 * 現場経費は工期が 1 日以上のとき、値引きは 1 円以上のときだけ行を作る。
 */
export function toItemPayloads(draft: EstimateDraft): EstimateItemPayload[] {
  const totals = calcEstimate(draft);
  const items: EstimateItemPayload[] = [];
  draft.materials.forEach((l, i) =>
    items.push({
      kind: "material",
      name: l.name.trim(),
      spec: l.spec.trim(),
      quantity: l.qty,
      unit: l.unit.trim(),
      unit_price_yen: totals.materials[i]!.unitPriceYen,
      unit_cost_yen: l.unitCostYen,
      markup_pct: l.markupPct,
      cost_item_id: l.costItemId,
      cost_code: l.code.trim() || null,
    }),
  );
  draft.labor.forEach((l, i) =>
    items.push({
      kind: "labor",
      name: l.name.trim(),
      spec: "",
      quantity: l.qty,
      unit: LABOR_UNIT,
      unit_price_yen: totals.labor[i]!.unitPriceYen,
      unit_cost_yen: l.unitCostYen,
      markup_pct: l.markupPct,
      cost_item_id: null,
      cost_code: null,
    }),
  );
  if (totals.site.days > 0 && (draft.site.costPerDayYen > 0 || totals.site.unitPriceYen > 0)) {
    items.push({
      kind: "site",
      name: SITE_ITEM_NAME,
      spec: SITE_ITEM_SPEC,
      quantity: totals.site.days,
      unit: "日",
      unit_price_yen: totals.site.unitPriceYen,
      unit_cost_yen: draft.site.costPerDayYen,
      markup_pct: draft.site.markupPct,
      cost_item_id: null,
      cost_code: null,
    });
  }
  const discountYen = Math.max(0, Math.round(num(draft.discountYen)));
  if (discountYen > 0) {
    items.push({
      kind: "discount",
      name: DISCOUNT_ITEM_NAME,
      spec: "",
      quantity: 1,
      unit: "",
      unit_price_yen: -discountYen,
      unit_cost_yen: null,
      markup_pct: null,
      cost_item_id: null,
      cost_code: null,
    });
  }
  return items;
}

export function formatYen(yen: number): string {
  return `${yen < 0 ? "−" : ""}¥${Math.abs(Math.round(yen)).toLocaleString("ja-JP")}`;
}
