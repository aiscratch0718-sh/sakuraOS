"use server";

/**
 * 案件一覧からのステータス変更(Server Action)。
 *
 * - 変更できるのは 事務 / 管理者 / system だけ(RLS と二重の防御)
 * - 入力は zod で検証。tenant_id でも絞る
 * - 何度実行しても同じ結果(状態を上書きするだけ)。同じ値への変更は何もせず成功を返す
 * - 変更は監査ログに残す(変更前 → 変更後)
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/server/auth/session";
import { PROJECT_STATUSES } from "./metrics";
import { canSeeProjectFinance } from "./queries";

type Result = { ok: true } | { ok: false; error: string };

const SetStatusSchema = z.object({
  projectId: z.string().uuid(),
  status: z.enum(PROJECT_STATUSES),
});

export async function setProjectStatus(input: { projectId: string; status: string }): Promise<Result> {
  const session = await requireSession();
  // 案件を編集できる役割は、金額を見られる役割と同じ(事務 / 管理者 / system)
  if (!canSeeProjectFinance(session.role)) return { ok: false, error: "案件のステータスを変える権限がありません。" };

  const parsed = SetStatusSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "ステータスの指定が正しくありません。" };
  const { projectId, status } = parsed.data;

  const supabase = await createClient();
  const { data: current, error: readError } = await supabase
    .from("projects")
    .select("id, status")
    .eq("id", projectId)
    .eq("tenant_id", session.tenantId)
    .maybeSingle();
  if (readError) {
    console.error(JSON.stringify({ event: "project.status_read_failed", tenant_id: session.tenantId, message: readError.message }));
    return { ok: false, error: "案件を読み込めませんでした。" };
  }
  if (!current) return { ok: false, error: "対象の案件が見つかりません。" };
  if (current.status === status) return { ok: true };

  const { data: updated, error } = await supabase
    .from("projects")
    .update({ status })
    .eq("id", projectId)
    .eq("tenant_id", session.tenantId)
    .select("id");
  if (error || !updated || updated.length === 0) {
    console.error(
      JSON.stringify({ event: "project.status_update_failed", tenant_id: session.tenantId, user_id: session.userId, message: error?.message ?? "0 rows" }),
    );
    return { ok: false, error: "ステータスを保存できませんでした。" };
  }

  const { error: auditError } = await supabase.from("audit_log").insert({
    tenant_id: session.tenantId,
    actor_id: session.userId,
    action: "project.status_changed",
    target_type: "project",
    target_id: projectId,
    diff: { from: current.status, to: status },
  });
  if (auditError) {
    console.error(JSON.stringify({ event: "project.audit_failed", tenant_id: session.tenantId, message: auditError.message }));
  }

  revalidatePath("/pc/projects");
  revalidatePath("/pc/home");
  return { ok: true };
}
