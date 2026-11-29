"use server";

/**
 * 通知の既読・未読(Server Actions)。
 *
 * - 自分あての通知だけを変えられる(tenant_id と user_id の両方で絞る。RLS と二重の防御)
 * - 入力(通知 ID)は zod で検証
 * - 何度実行しても同じ結果(既読にする / 未読に戻す は状態を上書きするだけ)
 * - 件数の表示(サイドバー・ホームのベル)も更新するため、PC の layout ごと再検証する
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/server/auth/session";

type Result = { ok: true } | { ok: false; error: string };

const IdSchema = z.string().uuid();

function revalidateNotificationViews() {
  revalidatePath("/sp/notifications");
  // サイドバーの未読件数は pc/layout.tsx が出しているので、PC 全体を再検証する
  revalidatePath("/pc", "layout");
}

async function setRead(id: unknown, read: boolean): Promise<Result> {
  const session = await requireSession();
  const parsed = IdSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "通知の指定が正しくありません。" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notifications")
    .update({ read_at: read ? new Date().toISOString() : null })
    .eq("id", parsed.data)
    .eq("tenant_id", session.tenantId)
    .eq("user_id", session.userId)
    .select("id");
  if (error) {
    console.error(`[notifications] 既読の更新に失敗: ${error.message}`);
    return { ok: false, error: "通知の状態を保存できませんでした。" };
  }
  if (!data || data.length === 0) return { ok: false, error: "対象の通知が見つかりません。" };
  revalidateNotificationViews();
  return { ok: true };
}

export async function markNotificationRead(id: string): Promise<Result> {
  return setRead(id, true);
}

export async function markNotificationUnread(id: string): Promise<Result> {
  return setRead(id, false);
}

export async function markAllNotificationsRead(): Promise<Result> {
  const session = await requireSession();
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("tenant_id", session.tenantId)
    .eq("user_id", session.userId)
    .is("read_at", null);
  if (error) {
    console.error(`[notifications] 一括既読に失敗: ${error.message}`);
    return { ok: false, error: "通知をまとめて既読にできませんでした。" };
  }
  revalidateNotificationViews();
  return { ok: true };
}
