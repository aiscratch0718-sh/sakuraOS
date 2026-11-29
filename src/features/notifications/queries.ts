/**
 * 通知の読み込み(Server Component から直接呼ぶ)。
 * 自分あての通知だけを、tenant_id と user_id の両方で絞って読む(RLS と二重の防御)。
 */

import { createClient } from "@/lib/supabase/server";
import type { SessionContext } from "@/server/auth/session";

/** 一覧に読み込む件数の上限(新しい順) */
export const NOTIFICATION_LIST_LIMIT = 100;

export type NotificationItem = {
  id: string;
  /** 通知の種類(作成した処理が付ける文字列。例: approval / incident) */
  category: string;
  title: string;
  body: string;
  /** 関連する画面への行き先(無いこともある) */
  linkUrl: string | null;
  /** 既読にした日時(ISO)。未読は null */
  readAt: string | null;
  /** 受信日時(ISO) */
  createdAt: string;
};

export type MyNotifications = {
  items: NotificationItem[];
  /** 自分あての通知の総数(items は上限までなので、これより少ないことがある) */
  total: number;
  /** 読み込みに失敗したか(失敗を「0 件」に見せないため) */
  failed: boolean;
};

export async function loadMyNotifications(session: SessionContext): Promise<MyNotifications> {
  const supabase = await createClient();
  const { data, count, error } = await supabase
    .from("notifications")
    .select("id, category, title, body, link_url, read_at, created_at", { count: "exact" })
    .eq("tenant_id", session.tenantId)
    .eq("user_id", session.userId)
    .order("created_at", { ascending: false })
    .limit(NOTIFICATION_LIST_LIMIT);

  if (error) {
    console.error(`[notifications] 読み込みに失敗: ${error.message}`);
    return { items: [], total: 0, failed: true };
  }
  const items: NotificationItem[] = (data ?? []).map((n) => ({
    id: n.id as string,
    category: (n.category as string | null) ?? "",
    title: n.title as string,
    body: (n.body as string | null) ?? "",
    linkUrl: (n.link_url as string | null) ?? null,
    readAt: (n.read_at as string | null) ?? null,
    createdAt: n.created_at as string,
  }));
  return { items, total: count ?? items.length, failed: false };
}
