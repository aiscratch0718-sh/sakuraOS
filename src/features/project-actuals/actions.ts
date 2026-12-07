"use server";

/**
 * 施工中の「残りの見込み」の保存(Server Action)。
 *
 * - 使えるのは 事務 / 管理者 / system だけ(DB の関数でも同じ制限。表への直接の書き込みはできない)
 * - 受け取るのは 費目ごとの 残りの見込み(円)とメモだけ。発生済み・予想・粗利は受け取らない(元のデータから数え直すもの)
 * - 保存と監査ログは、DB の関数 save_project_forecast が 1 トランザクションで行う
 * - 費目ごとの上書きなので、同じ内容を 2 回保存しても結果は同じ
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/server/auth/session";
import { BUDGET_CATEGORIES } from "@/features/project-budgets/calc";
import { canUseProjectBudgets } from "@/features/project-budgets/queries";
import { MAX_FORECAST_NOTE_LENGTH } from "./calc";

const KNOWN_DB_ERRORS = ["22023", "23503", "42501"];

const Schema = z.object({
  projectId: z.string().uuid(),
  rows: z
    .array(
      z.object({
        category: z.enum(BUDGET_CATEGORIES),
        remainingYen: z.number().finite().min(0, "残りの見込みは 0 以上の数字を入れてください。").max(99_999_999_999),
        note: z.string().trim().max(MAX_FORECAST_NOTE_LENGTH, `メモは ${MAX_FORECAST_NOTE_LENGTH} 文字までです。`),
      }),
    )
    .length(BUDGET_CATEGORIES.length),
});

export type SaveForecastResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function saveProjectForecast(input: unknown): Promise<SaveForecastResult> {
  const session = await requireSession();
  if (!canUseProjectBudgets(session.role)) return { ok: false, error: "見込みを保存する権限がありません。" };
  const parsed = Schema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join(".");
      if (!(path in fieldErrors)) fieldErrors[path] = issue.message;
    }
    return { ok: false, error: "入力に正しくない所があります。赤い表示の欄を直してください。", fieldErrors };
  }
  const v = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_project_forecast", {
    p_project_id: v.projectId,
    p_rows: v.rows.map((r) => ({ category: r.category, remaining_yen: Math.round(r.remainingYen), note: r.note })),
  });
  if (error) {
    console.error(JSON.stringify({ event: "project_forecast.save_failed", tenant_id: session.tenantId, user_id: session.userId, project_id: v.projectId, code: error.code, message: error.message }));
    return {
      ok: false,
      error: KNOWN_DB_ERRORS.includes(error.code ?? "")
        ? `${error.message}。何も変更されていません。`
        : "残りの見込みを保存できませんでした。何も変更されていません。もう一度お試しください。",
    };
  }
  revalidatePath(`/pc/projects/${v.projectId}`);
  revalidatePath(`/pc/projects/${v.projectId}/actuals`);
  return { ok: true };
}
