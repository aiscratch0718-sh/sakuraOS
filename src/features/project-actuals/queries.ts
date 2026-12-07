import "server-only";

/**
 * 施工中の予実の画面のための読み込み。
 *
 * - tenant_id で絞る(読めるのは 事務 / 管理者 / system だけ。RLS・DB の関数でも同じ制限)
 * - 問い合わせは 6 本(案件・実行予算の版・残りの見込み・発生済みの集計・追加工事の台帳 を並列 → 実行予算の明細)
 * - 発生済みの原価は DB の関数 project_actual_costs が 1 回でまとめて返す
 * - migration 0021 / 0022 / 0024 がまだ適用されていない環境では、画面にその旨を出せるように schemaMissing を返す
 */
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { SessionContext } from "@/server/auth/session";
import { BUDGET_CATEGORIES, calcBudget, type BudgetCategory, type BudgetLine } from "@/features/project-budgets/calc";
import { summarizeChangeOrders, type ChangeOrderSummary } from "@/features/project-change-orders/calc";
import { loadProjectChangeOrders } from "@/features/project-change-orders/queries";
import { averageLaborRate, type ActualFacts } from "./calc";

export type ProjectActualsPage = {
  project: { id: string; name: string; customerName: string | null; contractYen: number | null };
  /** 比べる実行予算(確定した最新の版。無ければ作成中の版。どちらも無ければ null) */
  budget: {
    version: number;
    status: "draft" | "confirmed";
    contractYen: number;
    byCategory: Record<BudgetCategory, { estimateYen: number; budgetYen: number }>;
    /** 労務単価の平均(1 人工あたり)。労務費の行が無ければ null */
    laborRateYen: number | null;
  } | null;
  facts: ActualFacts;
  remaining: Record<BudgetCategory, { yen: number; note: string }>;
  /** 残りの見込みを保存した時点の「完成時の予想」(完工の比較の「施工中の見込み」)。まだ無ければ null */
  savedForecast: Record<BudgetCategory, number | null>;
  /** 残りの見込みを最後に保存した日時(まだ無ければ null) */
  forecastUpdatedAt: string | null;
  /** 追加工事・仕様変更の台帳のまとめ(台帳の表がまだ無い環境では null) */
  changes: ChangeOrderSummary | null;
  schemaMissing: boolean;
};

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const isMissingSchema = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42P01" || error.code === "42703" || error.code === "42883" || error.code === "PGRST205" || error.code === "PGRST202" || /does not exist|Could not find/.test(error.message ?? ""));
const isCategory = (v: unknown): v is BudgetCategory => (BUDGET_CATEGORIES as readonly string[]).includes(v as string);

const n = z.coerce.number().finite().catch(0);
const FactsSchema = z.object({
  labor_rated_yen: n,
  labor_rated_hours: n,
  labor_unrated_hours: n,
  labor_unrated_people: n,
  subcontract_yen: n,
  material_yen: n,
  expense_supplier_yen: n,
  expense_receipt_yen: n,
  supplier_count: n,
  receipt_count: n,
});

const EMPTY_FACTS: ActualFacts = {
  laborRatedYen: 0,
  laborRatedHours: 0,
  laborUnratedHours: 0,
  laborUnratedPeople: 0,
  subcontractYen: 0,
  materialYen: 0,
  expenseSupplierYen: 0,
  expenseReceiptYen: 0,
  supplierCount: 0,
  receiptCount: 0,
};

export async function loadProjectActualsPage(session: SessionContext, projectId: string): Promise<ProjectActualsPage | null> {
  const supabase = await createClient();
  const tenantId = session.tenantId;

  const [projectRes, budgetsRes, forecastRes, factsRes, changeRows] = await Promise.all([
    supabase.from("projects").select("id, name, contract_amount_cents, customers(name)").eq("id", projectId).eq("tenant_id", tenantId).maybeSingle(),
    supabase
      .from("project_budgets")
      .select("id, version, status, contract_amount_yen")
      .eq("project_id", projectId)
      .eq("tenant_id", tenantId)
      .order("version", { ascending: false }),
    supabase.from("project_cost_forecasts").select("category, remaining_yen, forecast_yen, note, updated_at").eq("project_id", projectId).eq("tenant_id", tenantId),
    supabase.rpc("project_actual_costs", { p_project_id: projectId }),
    loadProjectChangeOrders(supabase, tenantId, projectId),
  ]);
  if (projectRes.error) throw new Error(`案件の読み込みに失敗しました: ${projectRes.error.message}`);
  const p = projectRes.data;
  if (!p) return null;

  const customer = one(p.customers as { name: string } | { name: string }[] | null);
  const project = {
    id: p.id as string,
    name: p.name as string,
    customerName: customer?.name ?? null,
    contractYen: p.contract_amount_cents === null ? null : Math.round(Number(p.contract_amount_cents) / 100),
  };
  const emptyRemaining = Object.fromEntries(BUDGET_CATEGORIES.map((c) => [c, { yen: 0, note: "" }])) as ProjectActualsPage["remaining"];
  const savedForecast = Object.fromEntries(BUDGET_CATEGORIES.map((c) => [c, null])) as ProjectActualsPage["savedForecast"];

  if (isMissingSchema(budgetsRes.error) || isMissingSchema(forecastRes.error) || isMissingSchema(factsRes.error)) {
    return { project, budget: null, facts: EMPTY_FACTS, remaining: emptyRemaining, savedForecast, forecastUpdatedAt: null, changes: null, schemaMissing: true };
  }
  if (budgetsRes.error) throw new Error(`実行予算の読み込みに失敗しました: ${budgetsRes.error.message}`);
  if (forecastRes.error) throw new Error(`残りの見込みの読み込みに失敗しました: ${forecastRes.error.message}`);
  if (factsRes.error) throw new Error(`発生済みの原価の集計に失敗しました: ${factsRes.error.message}`);

  const f = FactsSchema.parse(factsRes.data ?? {});
  const facts: ActualFacts = {
    laborRatedYen: f.labor_rated_yen,
    laborRatedHours: f.labor_rated_hours,
    laborUnratedHours: f.labor_unrated_hours,
    laborUnratedPeople: f.labor_unrated_people,
    subcontractYen: f.subcontract_yen,
    materialYen: f.material_yen,
    expenseSupplierYen: f.expense_supplier_yen,
    expenseReceiptYen: f.expense_receipt_yen,
    supplierCount: f.supplier_count,
    receiptCount: f.receipt_count,
  };

  const remaining = emptyRemaining;
  let forecastUpdatedAt: string | null = null;
  for (const r of forecastRes.data ?? []) {
    if (!isCategory(r.category)) continue;
    remaining[r.category] = { yen: Math.round(Number(r.remaining_yen)), note: (r.note as string | null) ?? "" };
    savedForecast[r.category] = r.forecast_yen === null || r.forecast_yen === undefined ? null : Math.round(Number(r.forecast_yen));
    const at = r.updated_at as string | null;
    if (at && (!forecastUpdatedAt || at > forecastUpdatedAt)) forecastUpdatedAt = at;
  }

  const versions = budgetsRes.data ?? [];
  const chosen = versions.find((v) => v.status === "confirmed") ?? versions[0] ?? null;
  let budget: ProjectActualsPage["budget"] = null;
  if (chosen) {
    const linesRes = await supabase
      .from("project_budget_lines")
      .select("line_key, category, estimate_qty, estimate_unit_cost_yen, qty, unit_cost_yen")
      .eq("budget_id", chosen.id as string)
      .eq("tenant_id", tenantId)
      .limit(500);
    if (linesRes.error) throw new Error(`実行予算の明細の読み込みに失敗しました: ${linesRes.error.message}`);
    const lines: BudgetLine[] = (linesRes.data ?? []).map((r) => ({
      lineKey: r.line_key as string,
      category: isCategory(r.category) ? r.category : "expense",
      name: "",
      spec: "",
      unit: "",
      estimateQty: r.estimate_qty === null ? null : Number(r.estimate_qty),
      estimateUnitCostYen: r.estimate_unit_cost_yen === null ? null : Number(r.estimate_unit_cost_yen),
      qty: Number(r.qty),
      unitCostYen: Number(r.unit_cost_yen),
      reason: "",
    }));
    const contractYen = Math.round(Number(chosen.contract_amount_yen));
    const totals = calcBudget(lines, contractYen);
    budget = {
      version: Number(chosen.version),
      status: chosen.status === "confirmed" ? "confirmed" : "draft",
      contractYen,
      byCategory: Object.fromEntries(
        BUDGET_CATEGORIES.map((c) => [c, { estimateYen: totals.byCategory[c].estimateYen, budgetYen: totals.byCategory[c].budgetYen }]),
      ) as Record<BudgetCategory, { estimateYen: number; budgetYen: number }>,
      laborRateYen: averageLaborRate(lines),
    };
  }

  const changes = changeRows === null ? null : summarizeChangeOrders(changeRows);
  return { project, budget, facts, remaining, savedForecast, forecastUpdatedAt, changes, schemaMissing: false };
}
