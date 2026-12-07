"use server";

/**
 * 最終原価の確定と、その取り消し(Server Action)。
 *
 * - 使えるのは 事務 / 管理者 / system だけ(DB の関数でも同じ制限。表への直接の書き込みはできない)
 * - 受け取るのは 案件の id と 振り返りのメモだけ。確定する数字は受け取らない(DB の関数が、元のデータから数え直す)
 * - 確定・取り消しと監査ログは、DB の関数が 1 トランザクションで行う。2 回押しても結果は同じ
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/server/auth/session";
import { canUseProjectBudgets } from "@/features/project-budgets/queries";
import { MAX_COMPLETION_NOTE_LENGTH } from "./calc";

const KNOWN_DB_ERRORS = ["22023", "23503", "42501"];

const ConfirmSchema = z.object({
  projectId: z.string().uuid(),
  note: z.string().trim().max(MAX_COMPLETION_NOTE_LENGTH, `振り返りのメモは ${MAX_COMPLETION_NOTE_LENGTH} 文字までです。`),
});
const ReopenSchema = z.object({ projectId: z.string().uuid() });

export type CompletionResult = { ok: true; alreadyDone: boolean } | { ok: false; error: string };

function revalidate(projectId: string) {
  revalidatePath(`/pc/projects/${projectId}`);
  revalidatePath(`/pc/projects/${projectId}/completion`);
}

export async function confirmProjectCompletion(input: unknown): Promise<CompletionResult> {
  const session = await requireSession();
  if (!canUseProjectBudgets(session.role)) return { ok: false, error: "最終原価を確定する権限がありません。" };
  const parsed = ConfirmSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "入力に正しくない所があります。" };
  const v = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("confirm_project_completion", { p_project_id: v.projectId, p_note: v.note });
  if (error) {
    console.error(JSON.stringify({ event: "project_completion.confirm_failed", tenant_id: session.tenantId, user_id: session.userId, project_id: v.projectId, code: error.code, message: error.message }));
    return {
      ok: false,
      error: KNOWN_DB_ERRORS.includes(error.code ?? "")
        ? `${error.message}。何も変更されていません。`
        : "最終原価を確定できませんでした。何も変更されていません。もう一度お試しください。",
    };
  }
  revalidate(v.projectId);
  return { ok: true, alreadyDone: (data as { already_confirmed?: boolean } | null)?.already_confirmed === true };
}

export async function reopenProjectCompletion(input: unknown): Promise<CompletionResult> {
  const session = await requireSession();
  if (!canUseProjectBudgets(session.role)) return { ok: false, error: "確定を取り消す権限がありません。" };
  const parsed = ReopenSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "案件を特定できませんでした。画面を読み込み直してください。" };
  const v = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reopen_project_completion", { p_project_id: v.projectId });
  if (error) {
    console.error(JSON.stringify({ event: "project_completion.reopen_failed", tenant_id: session.tenantId, user_id: session.userId, project_id: v.projectId, code: error.code, message: error.message }));
    return {
      ok: false,
      error: KNOWN_DB_ERRORS.includes(error.code ?? "")
        ? `${error.message}。何も変更されていません。`
        : "確定を取り消せませんでした。何も変更されていません。もう一度お試しください。",
    };
  }
  revalidate(v.projectId);
  return { ok: true, alreadyDone: (data as { reopened?: boolean } | null)?.reopened === false };
}
