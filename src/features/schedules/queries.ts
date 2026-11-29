/**
 * 手配表の読み込み(Server Component から直接呼ぶ。fetch 経由にしない)。
 *
 * - 1 週間分の予定 + 割り当てを 1 クエリ(埋め込み select)で取得し N+1 を避ける
 * - 案件・メンバーと合わせて 3 クエリを並列実行
 * - すべて tenant_id で明示的に絞る(RLS と二重の防御)
 * - schedule_entries テーブルが未作成の環境では null を返し、呼び出し側が見本データに切り替える
 */

import { createClient } from "@/lib/supabase/server";
import type { SessionContext } from "@/server/auth/session";
import type { EntryKind, EntryStatus, Member, ScheduleEntry, Site } from "./types";
import { isColorSlot, type ColorLabelNames } from "./color-labels";

type EntryRow = {
  id: string;
  project_id: string;
  work_date: string;
  kind: EntryKind;
  title: string;
  start_time: string | null;
  end_time: string | null;
  required_count: number;
  foreman_id: string | null;
  status: EntryStatus;
  address: string | null;
  memo: string | null;
  color_slot?: number | null;
  schedule_assignments: { profile_id: string }[] | null;
};

export type ScheduleWeekData = {
  sites: Site[];
  members: Member[];
  entries: ScheduleEntry[];
  /** 付け替えた色ラベルの名前(番号 → 名前) */
  labelNames: ColorLabelNames;
};

/** PostgREST / Postgres の「テーブルが無い」エラーか */
function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /schedule_entries/.test(error.message ?? "") && /does not exist|schema cache/.test(error.message ?? "")
  );
}

export async function loadScheduleWeek(
  session: SessionContext,
  weekStart: string,
  weekEnd: string,
): Promise<ScheduleWeekData | null> {
  const supabase = await createClient();

  const ENTRY_COLUMNS =
    "id, project_id, work_date, kind, title, start_time, end_time, required_count, foreman_id, status, address, memo, schedule_assignments(profile_id)";
  const selectEntries = (columns: string) =>
    supabase
      .from("schedule_entries")
      .select(columns)
      .eq("tenant_id", session.tenantId)
      .gte("work_date", weekStart)
      .lte("work_date", weekEnd)
      .order("work_date");

  const [entriesWithColor, projectsRes, membersRes, labelsRes] = await Promise.all([
    selectEntries(`${ENTRY_COLUMNS}, color_slot`),
    supabase
      .from("projects")
      .select("id, name, status, site_address")
      .eq("tenant_id", session.tenantId)
      // 手配できるのは 受注・工事中 と 完工 の案件だけ(「見積」と「保管」は出さない。2026-11-29 畠中様)
      .in("status", ["active", "completed"])
      .order("name"),
    supabase
      .from("profiles")
      .select("id, display_name, role")
      .eq("tenant_id", session.tenantId)
      .in("role", ["leader", "worker"])
      .order("display_name"),
    supabase.from("schedule_color_labels").select("slot, name").eq("tenant_id", session.tenantId),
  ]);

  // migration 0015(色ラベル)がまだ適用されていない環境でも画面が開くように、
  // color_slot 列が無いというエラーのときだけ、色ラベルなしで読み直す
  const entriesRes =
    entriesWithColor.error && /color_slot/.test(entriesWithColor.error.message ?? "")
      ? await selectEntries(ENTRY_COLUMNS)
      : entriesWithColor;

  if (isMissingTable(entriesRes.error)) return null;
  if (entriesRes.error) throw new Error(`予定の読み込みに失敗しました: ${entriesRes.error.message}`);
  if (projectsRes.error) throw new Error(`案件の読み込みに失敗しました: ${projectsRes.error.message}`);
  if (membersRes.error) throw new Error(`メンバーの読み込みに失敗しました: ${membersRes.error.message}`);

  const members: Member[] = (membersRes.data ?? []).map((p) => ({
    id: p.id as string,
    name: p.display_name as string,
    role: p.role === "leader" ? "職長" : "作業員",
    team: p.role === "leader" ? "現場リーダー" : "作業員",
    isForeman: p.role === "leader",
  }));
  const memberName = new Map(members.map((m) => [m.id, m.name]));

  const rows = (entriesRes.data ?? []) as unknown as EntryRow[];
  const entries: ScheduleEntry[] = rows.map((r) => ({
    id: r.id,
    projectId: r.project_id,
    date: r.work_date,
    kind: r.kind,
    title: r.title,
    start: r.start_time?.slice(0, 5) ?? "",
    end: r.end_time?.slice(0, 5) ?? "",
    requiredCount: r.required_count,
    foremanId: r.foreman_id,
    memberIds: (r.schedule_assignments ?? []).map((a) => a.profile_id),
    status: r.status,
    memo: r.memo ?? "",
    colorSlot: isColorSlot(r.color_slot) ? r.color_slot : null,
  }));

  // 住所は、予定に書かれた住所 → 案件の現場住所(0016)の順で使う。職長は「その週の予定」から拾う
  const sites: Site[] = (projectsRes.data ?? []).map((p) => {
    const own = rows.filter((r) => r.project_id === p.id);
    const foremanId = own.find((r) => r.foreman_id)?.foreman_id;
    return {
      id: p.id as string,
      name: p.name as string,
      address: own.find((r) => r.address)?.address ?? ((p as { site_address?: string | null }).site_address ?? ""),
      workType: "",
      leader: foremanId ? memberName.get(foremanId) ?? "" : "",
    };
  });

  // 色ラベルの名前。表がまだ無い(0015 未適用)ときはエラーになるが、初期の名前で表示できるので無視する
  const labelNames: ColorLabelNames = {};
  for (const row of labelsRes.error ? [] : labelsRes.data ?? []) {
    if (isColorSlot(row.slot)) labelNames[row.slot] = row.name as string;
  }

  return { sites, members, entries, labelNames };
}
