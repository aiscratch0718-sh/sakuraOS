"use server";

/**
 * 実行予算の作成・保存・確定(Server Action)。
 *
 * - 使えるのは 事務 / 管理者 / system だけ(DB の関数でも同じ制限。表への直接の書き込みはできない)
 * - 画面から届いた内容は zod で検証する。金額(原価・差額・合計)は受け取らない(数量と原価単価から計算し直すもの)
 * - 明細の保存・確定・監査ログは、DB の関数が 1 トランザクションで行う(途中で失敗したら全部取り消される)
 * - 作成は 2 回押しても版は 1 つ。確定も 2 回押して 2 回分にはならない
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/server/auth/session";
import { BUDGET_CATEGORIES, MAX_BUDGET_LINES, MAX_REASON_LENGTH } from "./calc";
import { canUseProjectBudgets } from "./queries";

/** DB の関数が、利用者に見せてよい文で返すエラー(権限・見つからない・入力) */
const KNOWN_DB_ERRORS = ["22023", "23503", "42501"];

export type CreateBudgetResult = { ok: true; version: number; created: boolean } | { ok: false; error: string };

export async function createProjectBudget(input: unknown): Promise<CreateBudgetResult> {
  const session = await requireSession();
  if (!canUseProjectBudgets(session.role)) return { ok: false, error: "実行予算を作る権限がありません。" };
  const parsed = z.object({ projectId: z.string().uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "案件が正しくありません。" };
  const { projectId } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_project_budget", { p_project_id: projectId });
  if (error) {
    console.error(JSON.stringify({ event: "project_budget.create_failed", tenant_id: session.tenantId, user_id: session.userId, project_id: projectId, code: error.code, message: error.message }));
    return {
      ok: false,
      error: KNOWN_DB_ERRORS.includes(error.code ?? "")
        ? `${error.message}。何も変更されていません。`
        : "実行予算を作れませんでした。何も変更されていません。もう一度お試しください。",
    };
  }
  const result = z.object({ version: z.number().int(), created: z.boolean() }).safeParse(data);
  revalidatePath(`/pc/projects/${projectId}`);
  revalidatePath(`/pc/projects/${projectId}/budget`);
  if (!result.success) return { ok: false, error: "実行予算は作られましたが、結果を読み取れませんでした。画面を読み込み直してください。" };
  return { ok: true, version: result.data.version, created: result.data.created };
}

const LineSchema = z.object({
  lineKey: z.string().uuid(),
  category: z.enum(BUDGET_CATEGORIES),
  name: z.string().trim().min(1, "項目名を入れてください。").max(120, "項目名は 120 文字までです。"),
  spec: z.string().trim().max(120),
  unit: z.string().trim().max(20),
  qty: z.number().finite().min(0, "数量は 0 以上の数字を入れてください。").max(1_000_000),
  unitCostYen: z.number().finite().min(0, "原価単価は 0 以上の数字を入れてください。").max(9_999_999_999),
  reason: z.string().trim().max(MAX_REASON_LENGTH, `理由は ${MAX_REASON_LENGTH} 文字までです。`),
});

const SaveSchema = z.object({
  projectId: z.string().uuid(),
  budgetId: z.string().uuid(),
  confirm: z.boolean(),
  lines: z.array(LineSchema).max(MAX_BUDGET_LINES, `明細は ${MAX_BUDGET_LINES} 行までです。`),
});

export type SaveBudgetResult =
  | { ok: true; version: number; confirmed: boolean }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function saveProjectBudget(input: unknown): Promise<SaveBudgetResult> {
  const session = await requireSession();
  if (!canUseProjectBudgets(session.role)) return { ok: false, error: "実行予算を保存する権限がありません。" };
  const parsed = SaveSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join(".");
      if (!(path in fieldErrors)) fieldErrors[path] = issue.message;
    }
    return { ok: false, error: "入力に正しくない所があります。赤い表示の行を直してください。", fieldErrors };
  }
  const v = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_project_budget", {
    p_budget_id: v.budgetId,
    p_confirm: v.confirm,
    p_lines: v.lines.map((l) => ({
      line_key: l.lineKey,
      category: l.category,
      name: l.name,
      spec: l.spec,
      unit: l.unit,
      qty: l.qty,
      unit_cost_yen: l.unitCostYen,
      reason: l.reason,
    })),
  });
  if (error) {
    console.error(JSON.stringify({ event: "project_budget.save_failed", tenant_id: session.tenantId, user_id: session.userId, budget_id: v.budgetId, confirm: v.confirm, code: error.code, message: error.message }));
    return {
      ok: false,
      error: KNOWN_DB_ERRORS.includes(error.code ?? "")
        ? `${error.message}。何も変更されていません。`
        : "実行予算を保存できませんでした。何も変更されていません。もう一度お試しください。",
    };
  }
  const result = z.object({ version: z.number().int(), status: z.enum(["draft", "confirmed"]) }).safeParse(data);
  revalidatePath(`/pc/projects/${v.projectId}`);
  revalidatePath(`/pc/projects/${v.projectId}/budget`);
  if (!result.success) return { ok: false, error: "保存はされましたが、結果を読み取れませんでした。画面を読み込み直してください。" };
  return { ok: true, version: result.data.version, confirmed: result.data.status === "confirmed" };
}
