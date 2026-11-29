import "server-only";

/**
 * 見積作成の画面のための読み込み。
 *
 * - 開けるのは 事務 / 管理者 / system だけ(原価を扱うため。RLS でも同じ制限)
 * - すべて tenant_id で絞る
 * - 問い合わせは 5 本(新規)または 6 本(編集)を並列。明細と原価は 1 本で一緒に読む
 * - migration 0018 がまだ適用されていない環境では、画面にその旨を出せるように schemaMissing を返す
 */
import { createClient } from "@/lib/supabase/server";
import type { SessionContext } from "@/server/auth/session";
import { todayInTokyo, addDays } from "@/features/dashboard/metrics";
import {
  DEFAULT_LABOR_MARKUP_PCT,
  DEFAULT_SITE_COST_PER_DAY_YEN,
  DEFAULT_SITE_MARKUP_PCT,
  DEFAULT_TARGET_MARGIN_PCT,
  DEFAULT_TAX_RATE,
  type LaborLine,
  type MaterialLine,
} from "./calc";
import { ESTIMATE_STATUSES, type EstimateStatus } from "./status";

export function canUseEstimates(role: SessionContext["role"]): boolean {
  return role === "office" || role === "ceo" || role === "system";
}

/** 見積の有効期限(発行日からの日数)。デモと同じ 30 日 */
const EXPIRY_DAYS = 30;

export type CostItemOption = {
  id: string;
  code: string;
  name: string;
  spec: string;
  unit: string;
  costYen: number;
  category: string;
  supplier: string;
};

export type LaborRateOption = { id: string; name: string; costPerDayYen: number };

/** 画面が持つ見積 1 件ぶんの内容 */
export type EstimateFormState = {
  id: string;
  isNew: boolean;
  estimateNo: string | null;
  status: EstimateStatus;
  customerId: string;
  projectId: string;
  title: string;
  staffId: string;
  siteAddress: string;
  issueDate: string;
  expiryDate: string;
  workStart: string;
  workEnd: string;
  note: string;
  taxRate: number;
  targetMarginPct: number;
  materials: MaterialLine[];
  labor: LaborLine[];
  siteCostPerDayYen: number;
  siteMarkupPct: number;
  discountYen: number;
};

export type EstimateBuilderData = {
  initial: EstimateFormState;
  customers: { id: string; name: string }[];
  projects: { id: string; name: string }[];
  members: { id: string; name: string }[];
  costItems: CostItemOption[];
  laborRates: LaborRateOption[];
  schemaMissing: boolean;
};

type CostEmbed = { unit_cost_yen: number; markup_pct: number; cost_item_id: string | null; cost_code: string | null };

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const isMissingSchema = (error: { code?: string; message?: string } | null) =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "42703" ||
    error.code === "PGRST205" ||
    error.code === "PGRST204" ||
    error.code === "PGRST200" ||
    /does not exist|Could not find/.test(error.message ?? ""));

/**
 * 見積作成の画面に必要なものを読む。
 * estimateId を渡すと編集(見つからなければ null)。渡さなければ新規で、newId をその見積の ID にする。
 */
export async function loadEstimateBuilder(
  session: SessionContext,
  opts: { estimateId: string } | { newId: string },
): Promise<EstimateBuilderData | null> {
  const supabase = await createClient();
  const tenantId = session.tenantId;
  const today = todayInTokyo();

  const [customersRes, projectsRes, membersRes, costRes, laborRes] = await Promise.all([
    supabase.from("customers").select("id, name").eq("tenant_id", tenantId).eq("is_active", true).order("name"),
    supabase.from("projects").select("id, name").eq("tenant_id", tenantId).neq("status", "archived").order("name"),
    supabase.from("profiles").select("id, display_name").eq("tenant_id", tenantId).order("display_name"),
    supabase
      .from("cost_items")
      .select("id, code, name, spec, unit, cost_yen, category, supplier")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("category")
      .order("code")
      .limit(10000),
    supabase.from("labor_rates").select("id, name, cost_per_day_yen").eq("tenant_id", tenantId).eq("is_active", true).order("sort_order"),
  ]);

  let schemaMissing = isMissingSchema(costRes.error) || isMissingSchema(laborRes.error);
  for (const [label, res] of [
    ["お客様", customersRes],
    ["案件", projectsRes],
    ["メンバー", membersRes],
  ] as const) {
    if (res.error) throw new Error(`${label}の読み込みに失敗しました: ${res.error.message}`);
  }
  if (!schemaMissing && costRes.error) throw new Error(`原価表の読み込みに失敗しました: ${costRes.error.message}`);
  if (!schemaMissing && laborRes.error) throw new Error(`人工の単価の読み込みに失敗しました: ${laborRes.error.message}`);

  const laborRates: LaborRateOption[] = (laborRes.data ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    costPerDayYen: Number(r.cost_per_day_yen),
  }));

  let initial: EstimateFormState;
  if ("newId" in opts) {
    const first = laborRates[0];
    initial = {
      id: opts.newId,
      isNew: true,
      estimateNo: null,
      status: "draft",
      customerId: "",
      projectId: "",
      title: "",
      staffId: session.userId,
      siteAddress: "",
      issueDate: today,
      expiryDate: addDays(today, EXPIRY_DAYS),
      workStart: "",
      workEnd: "",
      note: "",
      taxRate: DEFAULT_TAX_RATE,
      targetMarginPct: DEFAULT_TARGET_MARGIN_PCT,
      materials: [],
      labor: first ? [{ key: "l0", name: first.name, unitCostYen: first.costPerDayYen, qty: 1, markupPct: DEFAULT_LABOR_MARKUP_PCT }] : [],
      siteCostPerDayYen: DEFAULT_SITE_COST_PER_DAY_YEN,
      siteMarkupPct: DEFAULT_SITE_MARKUP_PCT,
      discountYen: 0,
    };
  } else {
    const { data: est, error } = await supabase
      .from("estimates")
      .select(
        "id, estimate_no, status, customer_id, project_id, title, staff_id, site_address, issue_date, expiry_date, work_start_date, work_end_date, note, tax_rate, estimate_costs(target_margin_pct), estimate_items(id, display_order, kind, name, spec, quantity, unit, unit_price_cents, estimate_item_costs(unit_cost_yen, markup_pct, cost_item_id, cost_code))",
      )
      .eq("id", opts.estimateId)
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (isMissingSchema(error)) {
      schemaMissing = true;
      return null;
    }
    if (error) throw new Error(`見積の読み込みに失敗しました: ${error.message}`);
    if (!est) return null;

    type ItemRow = {
      id: string;
      display_order: number;
      kind: string;
      name: string;
      spec: string | null;
      quantity: number;
      unit: string | null;
      unit_price_cents: number;
      estimate_item_costs: CostEmbed | CostEmbed[] | null;
    };
    const items = ((est.estimate_items ?? []) as unknown as ItemRow[]).slice().sort((a, b) => a.display_order - b.display_order);
    const materials: MaterialLine[] = [];
    const labor: LaborLine[] = [];
    let siteCostPerDayYen = DEFAULT_SITE_COST_PER_DAY_YEN;
    let siteMarkupPct = DEFAULT_SITE_MARKUP_PCT;
    let hasSite = false;
    let discountYen = 0;
    for (const it of items) {
      const cost = one(it.estimate_item_costs);
      const priceYen = Math.round(Number(it.unit_price_cents) / 100);
      if (it.kind === "discount") discountYen += Math.max(0, -priceYen * Number(it.quantity));
      else if (it.kind === "site") {
        hasSite = true;
        siteCostPerDayYen = cost ? Number(cost.unit_cost_yen) : priceYen;
        siteMarkupPct = cost ? Number(cost.markup_pct) : 0;
      } else if (it.kind === "labor") {
        labor.push({ key: it.id, name: it.name, unitCostYen: cost ? Number(cost.unit_cost_yen) : priceYen, qty: Number(it.quantity), markupPct: cost ? Number(cost.markup_pct) : 0 });
      } else {
        // 材料。原価の行が無い明細(0018 より前に作られたもの)は、単価をそのまま原価として扱う(上乗せ 0%)
        materials.push({
          key: it.id,
          costItemId: cost?.cost_item_id ?? null,
          code: cost?.cost_code ?? "",
          name: it.name,
          spec: it.spec ?? "",
          unit: it.unit ?? "",
          unitCostYen: cost ? Number(cost.unit_cost_yen) : priceYen,
          qty: Number(it.quantity),
          markupPct: cost ? Number(cost.markup_pct) : 0,
        });
      }
    }
    const settings = one(est.estimate_costs as { target_margin_pct: number } | { target_margin_pct: number }[] | null);
    const status = (ESTIMATE_STATUSES as readonly string[]).includes(est.status as string) ? (est.status as EstimateStatus) : "draft";
    initial = {
      id: est.id as string,
      isNew: false,
      estimateNo: (est.estimate_no as string | null) ?? null,
      status,
      customerId: (est.customer_id as string) ?? "",
      projectId: (est.project_id as string | null) ?? "",
      title: est.title as string,
      staffId: (est.staff_id as string | null) ?? "",
      siteAddress: (est.site_address as string | null) ?? "",
      issueDate: est.issue_date as string,
      expiryDate: (est.expiry_date as string | null) ?? "",
      workStart: (est.work_start_date as string | null) ?? "",
      workEnd: (est.work_end_date as string | null) ?? "",
      note: (est.note as string | null) ?? "",
      taxRate: Number(est.tax_rate),
      targetMarginPct: settings ? Number(settings.target_margin_pct) : DEFAULT_TARGET_MARGIN_PCT,
      materials,
      labor,
      // 現場経費の行が無い見積(工期が未入力だった等)は、原価 0 から始める
      siteCostPerDayYen: hasSite ? siteCostPerDayYen : items.length > 0 ? 0 : DEFAULT_SITE_COST_PER_DAY_YEN,
      siteMarkupPct,
      discountYen,
    };
  }

  return {
    initial,
    customers: (customersRes.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string })),
    projects: (projectsRes.data ?? []).map((p) => ({ id: p.id as string, name: p.name as string })),
    members: (membersRes.data ?? []).map((m) => ({ id: m.id as string, name: m.display_name as string })),
    costItems: (costRes.data ?? []).map((c) => ({
      id: c.id as string,
      code: c.code as string,
      name: c.name as string,
      spec: (c.spec as string) ?? "",
      unit: c.unit as string,
      costYen: Number(c.cost_yen),
      category: c.category as string,
      supplier: (c.supplier as string) ?? "",
    })),
    laborRates,
    schemaMissing,
  };
}
