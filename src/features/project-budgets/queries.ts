import "server-only";

/**
 * 実行予算の画面のための読み込み。
 *
 * - tenant_id で絞る(RLS でも同じ制限。読めるのは 事務 / 管理者 / system だけ)
 * - 問い合わせは 4 本(案件・版の一覧・受注した見積 を並列 → 表示する版と 1 つ前の版の明細を 1 本で)
 * - migration 0021 がまだ適用されていない環境では、画面にその旨を出せるように schemaMissing を返す
 */
import { createClient } from "@/lib/supabase/server";
import type { SessionContext } from "@/server/auth/session";
import { BUDGET_CATEGORIES, type BudgetCategory, type BudgetLine } from "./calc";

export function canUseProjectBudgets(role: SessionContext["role"]): boolean {
  return role === "office" || role === "ceo" || role === "system";
}

export type BudgetVersion = {
  id: string;
  version: number;
  status: "draft" | "confirmed";
  contractYen: number;
  confirmedAt: string | null;
};

export type ProjectBudgetPage = {
  project: { id: string; name: string; customerName: string | null; contractYen: number | null };
  versions: BudgetVersion[];
  /** 表示する版(版が 1 つも無ければ null) */
  current: BudgetVersion | null;
  lines: BudgetLine[];
  /** 1 つ前の版の、行ごとの原価(行のキー → 原価)。前の版が無ければ null */
  previous: { version: number; costByLineKey: Record<string, number> } | null;
  /** 第 1 版の元になる、受注した見積(無ければ null) */
  sourceEstimate: { id: string; estimateNo: string | null; title: string } | null;
  schemaMissing: boolean;
};

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const isMissingSchema = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42P01" || error.code === "PGRST205" || /does not exist|Could not find/.test(error.message ?? ""));
const isCategory = (v: unknown): v is BudgetCategory => (BUDGET_CATEGORIES as readonly string[]).includes(v as string);

export async function loadProjectBudgetPage(
  session: SessionContext,
  projectId: string,
  wantedVersion: number | null,
): Promise<ProjectBudgetPage | null> {
  const supabase = await createClient();
  const tenantId = session.tenantId;

  const [projectRes, budgetsRes, estimateRes] = await Promise.all([
    supabase.from("projects").select("id, name, contract_amount_cents, customers(name)").eq("id", projectId).eq("tenant_id", tenantId).maybeSingle(),
    supabase
      .from("project_budgets")
      .select("id, version, status, contract_amount_yen, confirmed_at")
      .eq("project_id", projectId)
      .eq("tenant_id", tenantId)
      .order("version", { ascending: false }),
    supabase
      .from("estimates")
      .select("id, estimate_no, title")
      .eq("project_id", projectId)
      .eq("tenant_id", tenantId)
      .eq("status", "accepted")
      .order("contract_date", { ascending: false, nullsFirst: false })
      .limit(1),
  ]);
  if (projectRes.error) throw new Error(`案件の読み込みに失敗しました: ${projectRes.error.message}`);
  if (estimateRes.error) throw new Error(`見積の読み込みに失敗しました: ${estimateRes.error.message}`);
  const p = projectRes.data;
  if (!p) return null;

  const customer = one(p.customers as { name: string } | { name: string }[] | null);
  const project = {
    id: p.id as string,
    name: p.name as string,
    customerName: customer?.name ?? null,
    contractYen: p.contract_amount_cents === null ? null : Math.round(Number(p.contract_amount_cents) / 100),
  };
  const est = estimateRes.data?.[0];
  const sourceEstimate = est ? { id: est.id as string, estimateNo: (est.estimate_no as string | null) ?? null, title: est.title as string } : null;

  if (isMissingSchema(budgetsRes.error)) {
    return { project, versions: [], current: null, lines: [], previous: null, sourceEstimate, schemaMissing: true };
  }
  if (budgetsRes.error) throw new Error(`実行予算の読み込みに失敗しました: ${budgetsRes.error.message}`);

  const versions: BudgetVersion[] = (budgetsRes.data ?? []).map((b) => ({
    id: b.id as string,
    version: Number(b.version),
    status: b.status === "confirmed" ? "confirmed" : "draft",
    contractYen: Math.round(Number(b.contract_amount_yen)),
    confirmedAt: (b.confirmed_at as string | null) ?? null,
  }));
  const current = versions.find((v) => v.version === wantedVersion) ?? versions[0] ?? null;
  if (!current) return { project, versions, current: null, lines: [], previous: null, sourceEstimate, schemaMissing: false };

  const prev = versions.find((v) => v.version === current.version - 1) ?? null;
  const linesRes = await supabase
    .from("project_budget_lines")
    .select("budget_id, line_key, category, name, spec, unit, estimate_qty, estimate_unit_cost_yen, qty, unit_cost_yen, reason, display_order")
    .in("budget_id", prev ? [current.id, prev.id] : [current.id])
    .eq("tenant_id", tenantId)
    .order("display_order")
    .limit(1000);
  if (linesRes.error) throw new Error(`実行予算の明細の読み込みに失敗しました: ${linesRes.error.message}`);

  const lines: BudgetLine[] = [];
  const costByLineKey: Record<string, number> = {};
  for (const r of linesRes.data ?? []) {
    if (r.budget_id === current.id) {
      lines.push({
        lineKey: r.line_key as string,
        category: isCategory(r.category) ? r.category : "expense",
        name: r.name as string,
        spec: (r.spec as string | null) ?? "",
        unit: (r.unit as string | null) ?? "",
        estimateQty: r.estimate_qty === null ? null : Number(r.estimate_qty),
        estimateUnitCostYen: r.estimate_unit_cost_yen === null ? null : Number(r.estimate_unit_cost_yen),
        qty: Number(r.qty),
        unitCostYen: Number(r.unit_cost_yen),
        reason: (r.reason as string | null) ?? "",
      });
    } else {
      costByLineKey[r.line_key as string] = Math.round(Number(r.qty) * Number(r.unit_cost_yen));
    }
  }

  return {
    project,
    versions,
    current,
    lines,
    previous: prev ? { version: prev.version, costByLineKey } : null,
    sourceEstimate,
    schemaMissing: false,
  };
}
