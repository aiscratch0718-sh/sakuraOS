"use server";

/**
 * 手配表の書き込み(Server Actions)。
 *
 * 共通ルール:
 * - 権限: 現場リーダー / 事務 / 管理者 / system のみ(RLS でも同じ条件を強制)
 * - 入力は zod で検証、tenant_id は必ずセッションから付与し、更新・削除も tenant_id で絞る
 * - 冪等: 予定はクライアント採番 ID で upsert(ignoreDuplicates)、割り当ては (entry_id, profile_id) で
 *   on conflict do nothing、解除・削除・人数変更は何度実行しても同じ結果
 * - 各操作は 1 文の SQL で完結するためトランザクション不要(一括割り当ても 1 回の insert)
 * - 同じ人の同日複数現場は禁止しない(警告のみ。2026-11-28 決定)
 * - 監査ログは既存の各 action と同じく操作後に audit_log へ記録
 */

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireSession, type SessionContext } from "@/server/auth/session";
import {
  AssignSchema,
  CreateEntrySchema,
  CreatePeriodSchema,
  EntryIdSchema,
  SetRequiredSchema,
  UnassignSchema,
  type ScheduleActionResult,
} from "./schemas";

const SCHEDULE_PATH = "/pc/schedules";
const WRITE_ROLES = ["leader", "office", "ceo", "system"];

async function authorize(): Promise<{ session: SessionContext } | { error: string }> {
  const session = await requireSession();
  if (!WRITE_ROLES.includes(session.role)) {
    return { error: "手配表を編集する権限がありません。" };
  }
  return { session };
}

function fail(message: string, detail?: { message?: string } | null): ScheduleActionResult {
  if (detail?.message) console.error(`[schedules] ${message}: ${detail.message}`);
  return { ok: false, error: message };
}

async function audit(
  session: SessionContext,
  action: string,
  targetId: string,
  diff: Record<string, unknown>,
) {
  const supabase = await createClient();
  await supabase.from("audit_log").insert({
    tenant_id: session.tenantId,
    actor_id: session.userId,
    action,
    target_type: "schedule_entry",
    target_id: targetId,
    diff,
  });
}

export async function createScheduleEntry(raw: unknown): Promise<ScheduleActionResult> {
  const auth = await authorize();
  if ("error" in auth) return fail(auth.error);
  const parsed = CreateEntrySchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "入力内容を確認してください。");
  const input = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.from("schedule_entries").upsert(
    {
      id: input.id,
      tenant_id: auth.session.tenantId,
      project_id: input.projectId,
      work_date: input.date,
      kind: input.kind,
      title: input.title,
      start_time: input.start || null,
      end_time: input.end || null,
      required_count: input.kind === "off" ? 0 : input.requiredCount,
      foreman_id: input.foremanId,
      memo: input.memo || null,
      created_by: auth.session.userId,
    },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) {
    if (error.code === "23505") return fail("この現場のこの日には、すでに予定があります。");
    return fail("予定を保存できませんでした。", error);
  }

  // 職長は最初から割り当てておく(重複していても警告のみなのでそのまま入れる)
  if (input.foremanId && input.kind !== "off") {
    await supabase
      .from("schedule_assignments")
      .upsert(
        { tenant_id: auth.session.tenantId, entry_id: input.id, profile_id: input.foremanId, created_by: auth.session.userId },
        { onConflict: "entry_id,profile_id", ignoreDuplicates: true },
      );
  }

  await audit(auth.session, "schedule.entry_created", input.id, {
    projectId: input.projectId,
    date: input.date,
    title: input.title,
  });
  revalidatePath(SCHEDULE_PATH);
  return { ok: true };
}

/**
 * 期間(開始日〜終了日)の予定をまとめて作成する。
 *
 * - 各日ぶんの行を 1 回の insert で作る(1 文なので、途中まで作られて止まることはない)
 * - すでに予定がある日(同じ案件 × 同じ日)は作らずに飛ばす(on conflict do nothing)。
 *   そのため同じ内容をもう一度送っても増えない(冪等)
 * - 職長の割り当ては、実際に作られた日にだけ入れる
 * - 戻り値の created / skipped で、作った日数と飛ばした日数を画面に伝える
 */
export async function createScheduleEntriesForPeriod(
  raw: unknown,
): Promise<ScheduleActionResult & { created?: number; skipped?: number }> {
  const auth = await authorize();
  if ("error" in auth) return fail(auth.error);
  const parsed = CreatePeriodSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "入力内容を確認してください。");
  const input = parsed.data;
  const isOff = input.kind === "off";

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("schedule_entries")
    .upsert(
      input.days.map((day) => ({
        id: day.id,
        tenant_id: auth.session.tenantId,
        project_id: input.projectId,
        work_date: day.date,
        kind: input.kind,
        title: input.title,
        start_time: input.start || null,
        end_time: input.end || null,
        required_count: isOff ? 0 : input.requiredCount,
        foreman_id: input.foremanId,
        memo: input.memo || null,
        created_by: auth.session.userId,
      })),
      { onConflict: "tenant_id,project_id,work_date", ignoreDuplicates: true },
    )
    .select("id");
  if (error) return fail("予定を保存できませんでした。", error);

  const createdIds = (data ?? []).map((row) => row.id as string);

  // 職長は最初から割り当てておく(作られた日だけ。飛ばした日の予定には触らない)
  if (input.foremanId && !isOff && createdIds.length > 0) {
    await supabase.from("schedule_assignments").upsert(
      createdIds.map((entryId) => ({
        tenant_id: auth.session.tenantId,
        entry_id: entryId,
        profile_id: input.foremanId,
        created_by: auth.session.userId,
      })),
      { onConflict: "entry_id,profile_id", ignoreDuplicates: true },
    );
  }

  if (createdIds.length > 0) {
    const dates = input.days.map((day) => day.date).sort();
    await audit(auth.session, "schedule.entries_created_for_period", createdIds[0]!, {
      projectId: input.projectId,
      title: input.title,
      from: dates[0],
      to: dates[dates.length - 1],
      created: createdIds.length,
      skipped: input.days.length - createdIds.length,
    });
  }
  revalidatePath(SCHEDULE_PATH);
  return { ok: true, created: createdIds.length, skipped: input.days.length - createdIds.length };
}

export async function deleteScheduleEntry(raw: unknown): Promise<ScheduleActionResult> {
  const auth = await authorize();
  if ("error" in auth) return fail(auth.error);
  const parsed = EntryIdSchema.safeParse(raw);
  if (!parsed.success) return fail("対象の予定が正しくありません。");

  const supabase = await createClient();
  // 割り当ては外部キー on delete cascade で同時に消える(1 文で完結)
  const { error } = await supabase
    .from("schedule_entries")
    .delete()
    .eq("id", parsed.data.entryId)
    .eq("tenant_id", auth.session.tenantId);
  if (error) return fail("予定を削除できませんでした。", error);

  await audit(auth.session, "schedule.entry_deleted", parsed.data.entryId, {});
  revalidatePath(SCHEDULE_PATH);
  return { ok: true };
}

export async function setScheduleRequiredCount(raw: unknown): Promise<ScheduleActionResult> {
  const auth = await authorize();
  if ("error" in auth) return fail(auth.error);
  const parsed = SetRequiredSchema.safeParse(raw);
  if (!parsed.success) return fail("必要人数は 0〜20 名で指定してください。");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("schedule_entries")
    .update({ required_count: parsed.data.count })
    .eq("id", parsed.data.entryId)
    .eq("tenant_id", auth.session.tenantId)
    .select("id");
  if (error) return fail("必要人数を保存できませんでした。", error);
  if (!data || data.length === 0) return fail("対象の予定が見つかりません。");

  await audit(auth.session, "schedule.required_changed", parsed.data.entryId, { count: parsed.data.count });
  revalidatePath(SCHEDULE_PATH);
  return { ok: true };
}

export async function assignScheduleMembers(raw: unknown): Promise<ScheduleActionResult> {
  const auth = await authorize();
  if ("error" in auth) return fail(auth.error);
  const parsed = AssignSchema.safeParse(raw);
  if (!parsed.success) return fail("割り当てる人が正しくありません。");
  const { entryId, profileIds } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.from("schedule_assignments").upsert(
    Array.from(new Set(profileIds)).map((profileId) => ({
      tenant_id: auth.session.tenantId,
      entry_id: entryId,
      profile_id: profileId,
      created_by: auth.session.userId,
    })),
    { onConflict: "entry_id,profile_id", ignoreDuplicates: true },
  );
  if (error) {
    if (error.code === "23503") return fail("対象の予定が見つかりません(削除された可能性があります)。");
    return fail("割り当てを保存できませんでした。", error);
  }

  await audit(auth.session, "schedule.members_assigned", entryId, { profileIds });
  revalidatePath(SCHEDULE_PATH);
  return { ok: true };
}

export async function unassignScheduleMember(raw: unknown): Promise<ScheduleActionResult> {
  const auth = await authorize();
  if ("error" in auth) return fail(auth.error);
  const parsed = UnassignSchema.safeParse(raw);
  if (!parsed.success) return fail("外す人が正しくありません。");

  const supabase = await createClient();
  const { error } = await supabase
    .from("schedule_assignments")
    .delete()
    .eq("entry_id", parsed.data.entryId)
    .eq("profile_id", parsed.data.profileId)
    .eq("tenant_id", auth.session.tenantId);
  if (error) return fail("割り当てを外せませんでした。", error);

  await audit(auth.session, "schedule.member_unassigned", parsed.data.entryId, { profileId: parsed.data.profileId });
  revalidatePath(SCHEDULE_PATH);
  return { ok: true };
}
