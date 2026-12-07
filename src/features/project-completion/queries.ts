import "server-only";

/**
 * 完工の比較の画面のための読み込み。
 *
 * - tenant_id で絞る(読めるのは 事務 / 管理者 / system だけ。RLS でも同じ制限)
 * - 問い合わせは 8 本(確定した写し 2 本 + 予実の読み込み 6 本。並列)
 * - 確定済みなら、写した数字を見せる。まだなら、いまの数字で下書きを見せる(予実の画面と同じ計算)
 * - migration 0024 がまだ適用されていない環境では、画面にその旨を出せるように schemaMissing を返す
 */
import { createClient } from "@/lib/supabase/server";
import type { SessionContext } from "@/server/auth/session";
import { BUDGET_CATEGORIES, type BudgetCategory } from "@/features/project-budgets/calc";
import { laborActual } from "@/features/project-actuals/calc";
import { loadProjectActualsPage } from "@/features/project-actuals/queries";
import type { CompletionInput, FourPointCosts } from "./calc";

export type ProjectCompletionPage = {
  project: { id: string; name: string; customerName: string | null };
  schemaMissing: boolean;
  /** 確定済みなら、その記録。まだなら null(下の input は、いまの数字での下書き) */
  confirmed: { at: string; note: string } | null;
  input: CompletionInput;
  /** 比べている実行予算の版(無ければ null) */
  budgetVersion: number | null;
  /** 労務費の実績のうち、時給が無く概算で入れた分 */
  laborEstimatedYen: number;
  /** いまの発生済みの原価の合計(確定のあとに原価が動いたかを見るため) */
  liveFinalYen: number;
  /** いまの合意済みの追加請求(確定のあとに動いたかを見るため) */
  liveAdditionalYen: number;
  /** 追加工事の台帳で、まだ合意していない件数(売上に入っていない) */
  openChangeCount: number;
};

const isMissingSchema = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42P01" || error.code === "42703" || error.code === "PGRST205" || /does not exist|Could not find/.test(error.message ?? ""));
const isCategory = (v: unknown): v is BudgetCategory => (BUDGET_CATEGORIES as readonly string[]).includes(v as string);
const yenOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Math.round(Number(v)));

export async function loadProjectCompletionPage(session: SessionContext, projectId: string): Promise<ProjectCompletionPage | null> {
  const supabase = await createClient();
  const tenantId = session.tenantId;

  const [live, headRes, linesRes] = await Promise.all([
    loadProjectActualsPage(session, projectId),
    supabase
      .from("project_completions")
      .select("contract_yen, additional_billing_yen, budget_version, labor_estimated_yen, note, confirmed_at")
      .eq("project_id", projectId)
      .eq("tenant_id", tenantId)
      .maybeSingle(),
    supabase.from("project_completion_lines").select("category, estimate_yen, budget_yen, forecast_yen, final_yen").eq("project_id", projectId).eq("tenant_id", tenantId),
  ]);
  if (!live) return null;

  const project = { id: live.project.id, name: live.project.name, customerName: live.project.customerName };
  const labor = laborActual(live.facts, live.budget?.laborRateYen ?? null);
  const liveActual: Record<BudgetCategory, number> = {
    labor: labor.yen,
    subcontract: live.facts.subcontractYen,
    material: live.facts.materialYen,
    expense: live.facts.expenseSupplierYen + live.facts.expenseReceiptYen,
  };
  const liveInput: CompletionInput = {
    contractYen: live.budget?.contractYen ?? live.project.contractYen ?? 0,
    additionalYen: live.changes?.agreedBillingYen ?? 0,
    byCategory: Object.fromEntries(
      BUDGET_CATEGORIES.map((c): [BudgetCategory, FourPointCosts] => [
        c,
        {
          estimateYen: live.budget ? live.budget.byCategory[c].estimateYen : null,
          budgetYen: live.budget ? live.budget.byCategory[c].budgetYen : null,
          forecastYen: live.savedForecast[c],
          finalYen: liveActual[c],
        },
      ]),
    ) as Record<BudgetCategory, FourPointCosts>,
  };
  const base = {
    project,
    liveFinalYen: BUDGET_CATEGORIES.reduce((s, c) => s + Math.round(liveActual[c]), 0),
    liveAdditionalYen: liveInput.additionalYen,
    openChangeCount: live.changes ? live.changes.pendingCount + live.changes.undecidedCount : 0,
  };

  if (live.schemaMissing || isMissingSchema(headRes.error) || isMissingSchema(linesRes.error)) {
    return { ...base, schemaMissing: true, confirmed: null, input: liveInput, budgetVersion: live.budget?.version ?? null, laborEstimatedYen: labor.estimatedYen };
  }
  if (headRes.error) throw new Error(`完工の記録の読み込みに失敗しました: ${headRes.error.message}`);
  if (linesRes.error) throw new Error(`完工の記録(費目ごと)の読み込みに失敗しました: ${linesRes.error.message}`);

  const head = headRes.data;
  if (!head) {
    return { ...base, schemaMissing: false, confirmed: null, input: liveInput, budgetVersion: live.budget?.version ?? null, laborEstimatedYen: labor.estimatedYen };
  }

  const byCategory = Object.fromEntries(
    BUDGET_CATEGORIES.map((c): [BudgetCategory, FourPointCosts] => [c, { estimateYen: null, budgetYen: null, forecastYen: null, finalYen: 0 }]),
  ) as Record<BudgetCategory, FourPointCosts>;
  for (const r of linesRes.data ?? []) {
    if (!isCategory(r.category)) continue;
    byCategory[r.category] = {
      estimateYen: yenOrNull(r.estimate_yen),
      budgetYen: yenOrNull(r.budget_yen),
      forecastYen: yenOrNull(r.forecast_yen),
      finalYen: Math.round(Number(r.final_yen)),
    };
  }
  return {
    ...base,
    schemaMissing: false,
    confirmed: { at: head.confirmed_at as string, note: (head.note as string | null) ?? "" },
    input: { contractYen: Math.round(Number(head.contract_yen)), additionalYen: Math.round(Number(head.additional_billing_yen)), byCategory },
    budgetVersion: head.budget_version === null ? null : Number(head.budget_version),
    laborEstimatedYen: Math.round(Number(head.labor_estimated_yen)),
  };
}
