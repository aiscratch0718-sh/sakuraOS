"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/server/auth/session";

/**
 * REPORT3 リーダー承認 Server Action.
 *
 * leader / office / ceo / system が承認できる。確認と書き込みは DB の関数 approve_report3_entry(0027)。
 * 重複呼び出しは安全(既に承認済みなら何もしない)。
 */
export async function approveReport3(
  entryId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireSession();

  if (!["leader", "office", "ceo", "system"].includes(session.role)) {
    return { ok: false, error: "承認権限がありません。" };
  }

  const supabase = await createClient();

  // 承認の書き込みと監査ログは、DB の関数 1 つで行う(0027)。
  // 役割・テナントの確認も関数の中。表を直接 update すると、現場リーダーは RLS で
  // 1 行も書き換わらないのにエラーにならなかった(押しても何も起きない不具合)。
  const { error } = await supabase.rpc("approve_report3_entry", { p_entry_id: entryId });
  if (error) {
    if (error.code === "42501") return { ok: false, error: "承認権限がありません。" };
    if (error.code === "P0002") return { ok: false, error: "対象の日報が見つかりません。" };
    console.error("[approveReport3]", error.code, error.message);
    return { ok: false, error: "承認の保存に失敗しました。" };
  }

  revalidatePath("/pc/home");
  revalidatePath("/pc/approvals");
  revalidatePath("/sp/approvals");
  revalidatePath(`/sp/report3/${entryId}`);

  return { ok: true };
}
