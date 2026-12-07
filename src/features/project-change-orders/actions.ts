"use server";

/**
 * 追加工事・仕様変更の台帳の保存と削除(Server Action)。
 *
 * - 使えるのは 事務 / 管理者 / system だけ(DB の関数でも同じ制限。表への直接の書き込みはできない)
 * - 保存と監査ログは、DB の関数 save_project_change_order / delete_project_change_order が 1 トランザクションで行う
 * - 行の id は画面で先に決めたものを受け取る。同じ id で 2 回保存しても 1 行のまま(2 回目は上書き)
 * - 差額・合計は受け取らない(保存した行から数え直すもの)
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/server/auth/session";
import { BUDGET_CATEGORIES } from "@/features/project-budgets/calc";
import { canUseProjectBudgets } from "@/features/project-budgets/queries";
import { AGREEMENT_STATUSES, CHANGE_KINDS, MAX_CHANGE_NOTE_LENGTH, MAX_CHANGE_TITLE_LENGTH, MAX_CHANGE_YEN } from "./calc";

const KNOWN_DB_ERRORS = ["22023", "23503", "42501"];

const yenField = (label: string) =>
  z.number({ message: `${label}を数字で入れてください。` }).finite().int(`${label}は 1 円単位で入れてください。`).min(0, `${label}は 0 以上の数字を入れてください。`).max(MAX_CHANGE_YEN);

const SaveSchema = z
  .object({
    projectId: z.string().uuid(),
    id: z.string().uuid(),
    kind: z.enum(CHANGE_KINDS),
    title: z.string().trim().min(1, "件名を入れてください。").max(MAX_CHANGE_TITLE_LENGTH, `件名は ${MAX_CHANGE_TITLE_LENGTH} 文字までです。`),
    category: z.enum(BUDGET_CATEGORIES),
    occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "発生日を入れてください。"),
    costYen: yenField("追加原価"),
    billingYen: yenField("追加請求額").nullable(),
    status: z.enum(AGREEMENT_STATUSES),
    note: z.string().trim().max(MAX_CHANGE_NOTE_LENGTH, `メモは ${MAX_CHANGE_NOTE_LENGTH} 文字までです。`),
  })
  .superRefine((v, ctx) => {
    if (v.status === "agreed" && v.billingYen === null) {
      ctx.addIssue({ code: "custom", path: ["billingYen"], message: "合意済みにするには、追加請求額を入れてください。" });
    }
  });

const DeleteSchema = z.object({ projectId: z.string().uuid(), id: z.string().uuid() });

export type ChangeOrderResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };

function revalidate(projectId: string) {
  revalidatePath(`/pc/projects/${projectId}`);
  revalidatePath(`/pc/projects/${projectId}/changes`);
  revalidatePath(`/pc/projects/${projectId}/actuals`);
}

export async function saveProjectChangeOrder(input: unknown): Promise<ChangeOrderResult> {
  const session = await requireSession();
  if (!canUseProjectBudgets(session.role)) return { ok: false, error: "台帳を保存する権限がありません。" };
  const parsed = SaveSchema.safeParse(input);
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
  const { error } = await supabase.rpc("save_project_change_order", {
    p_project_id: v.projectId,
    p_id: v.id,
    p_data: {
      kind: v.kind,
      title: v.title,
      category: v.category,
      occurred_on: v.occurredOn,
      cost_yen: v.costYen,
      // 請求しない(自社負担)は 0 円(DB の関数でも同じにする)
      billing_yen: v.status === "declined" ? 0 : v.billingYen,
      agreement_status: v.status,
      note: v.note,
    },
  });
  if (error) {
    console.error(JSON.stringify({ event: "project_change_order.save_failed", tenant_id: session.tenantId, user_id: session.userId, project_id: v.projectId, code: error.code, message: error.message }));
    return {
      ok: false,
      error: KNOWN_DB_ERRORS.includes(error.code ?? "")
        ? `${error.message}。何も変更されていません。`
        : "台帳を保存できませんでした。何も変更されていません。もう一度お試しください。",
    };
  }
  revalidate(v.projectId);
  return { ok: true };
}

export async function deleteProjectChangeOrder(input: unknown): Promise<ChangeOrderResult> {
  const session = await requireSession();
  if (!canUseProjectBudgets(session.role)) return { ok: false, error: "台帳の行を消す権限がありません。" };
  const parsed = DeleteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "消す行を特定できませんでした。画面を読み込み直してください。" };
  const v = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_project_change_order", { p_id: v.id });
  if (error) {
    console.error(JSON.stringify({ event: "project_change_order.delete_failed", tenant_id: session.tenantId, user_id: session.userId, project_id: v.projectId, code: error.code, message: error.message }));
    return {
      ok: false,
      error: KNOWN_DB_ERRORS.includes(error.code ?? "")
        ? `${error.message}。何も変更されていません。`
        : "台帳の行を消せませんでした。何も変更されていません。もう一度お試しください。",
    };
  }
  revalidate(v.projectId);
  return { ok: true };
}
