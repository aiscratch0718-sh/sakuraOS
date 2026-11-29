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
 * - 同じ人を、時間帯の重なる 2 つの現場には入れない(2026-11-28 畠中様決定。当初の「警告のみ」から変更)。
 *   午前・午後のように時間帯が分かれていれば同じ日の掛け持ちは可。割り当ての前に findBusyProfiles で確認する。
 *   ※ 確認と保存は別の文なので、同時に 2 人が操作した場合まで完全には防げない(DB の制約は未設定)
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
  RenameColorLabelSchema,
  SetColorSchema,
  SetRequiredSchema,
  TransferSchema,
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

type Slot = { id: string; date: string; start: string | null; end: string | null };

const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

/** 時刻が入っていない予定(終日)は、その日のどの予定とも重なるものとして扱う */
function slotsOverlap(a: Slot, b: Slot): boolean {
  if (!a.start || !a.end || !b.start || !b.end) return true;
  return a.start < b.end && b.start < a.end;
}

/**
 * targets の予定に入れると、時間帯が重なってしまう人を調べる。
 * 戻り値: `${profileId}|${targetId}` の集合(その人を、その予定には入れられない)。
 * ignoreEntryIds は「これから外す予定」(移すとき)。確認に失敗したら null(= 安全側で保存しない)。
 */
async function findBusyProfiles(
  tenantId: string,
  profileIds: string[],
  targets: Slot[],
  ignoreEntryIds: string[] = [],
): Promise<Set<string> | null> {
  const busy = new Set<string>();
  if (profileIds.length === 0 || targets.length === 0) return busy;
  const supabase = await createClient();
  const dates = Array.from(new Set(targets.map((t) => t.date)));

  const sameDay = await supabase
    .from("schedule_entries")
    .select("id, work_date, start_time, end_time")
    .eq("tenant_id", tenantId)
    .in("work_date", dates)
    .neq("kind", "off");
  if (sameDay.error) return null;
  const ignore = new Set(ignoreEntryIds);
  const others = new Map<string, Slot>();
  for (const row of sameDay.data ?? []) {
    if (ignore.has(row.id as string)) continue;
    others.set(row.id as string, {
      id: row.id as string,
      date: row.work_date as string,
      start: hhmm(row.start_time as string | null),
      end: hhmm(row.end_time as string | null),
    });
  }
  if (others.size === 0) return busy;

  const assigned = await supabase
    .from("schedule_assignments")
    .select("entry_id, profile_id")
    .eq("tenant_id", tenantId)
    .in("profile_id", profileIds)
    .in("entry_id", Array.from(others.keys()));
  if (assigned.error) return null;

  for (const row of assigned.data ?? []) {
    const other = others.get(row.entry_id as string);
    if (!other) continue;
    for (const target of targets) {
      if (target.id !== other.id && target.date === other.date && slotsOverlap(target, other)) {
        busy.add(`${row.profile_id as string}|${target.id}`);
      }
    }
  }
  return busy;
}

/** 割り当て先の予定を読む(日付と時間帯)。休工には割り当てない */
async function loadSlot(tenantId: string, entryId: string): Promise<Slot | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("schedule_entries")
    .select("id, work_date, start_time, end_time, kind")
    .eq("id", entryId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (!data || data.kind === "off") return null;
  return {
    id: data.id as string,
    date: data.work_date as string,
    start: hhmm(data.start_time as string | null),
    end: hhmm(data.end_time as string | null),
  };
}

const BUSY_MESSAGE =
  "同じ時間帯に別の現場へ入っている人がいるため、割り当てできません。先にその現場から外すか、「移す」を使ってください。";
const CHECK_FAILED_MESSAGE = "ほかの現場との重なりを確認できなかったため、保存しませんでした。もう一度お試しください。";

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
      color_slot: input.colorSlot,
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
        color_slot: input.colorSlot,
        created_by: auth.session.userId,
      })),
      { onConflict: "tenant_id,project_id,work_date", ignoreDuplicates: true },
    )
    .select("id");
  if (error) return fail("予定を保存できませんでした。", error);

  const createdIds = (data ?? []).map((row) => row.id as string);

  // 職長は最初から割り当てておく(作られた日だけ。飛ばした日の予定には触らない)。
  // ただし、その時間帯に別の現場へ入っている日は割り当てない(競合を作らない)。確認できなければ割り当てない
  if (input.foremanId && !isOff && createdIds.length > 0) {
    const dateById = new Map(input.days.map((day) => [day.id, day.date]));
    const slots = createdIds.map((id) => ({
      id,
      date: dateById.get(id) ?? "",
      start: input.start || null,
      end: input.end || null,
    }));
    const busy = await findBusyProfiles(auth.session.tenantId, [input.foremanId], slots);
    const freeIds = busy ? createdIds.filter((id) => !busy.has(`${input.foremanId}|${id}`)) : [];
    if (freeIds.length > 0) await supabase.from("schedule_assignments").upsert(
      freeIds.map((entryId) => ({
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

/**
 * 予定の色ラベルを変える。
 * applyToSameTitle のときは、同じ案件・同じタイトルの予定すべてを同じ色にする
 * (予定は 1 日 1 件なので、期間で作った予定の色を 1 回で変えられるようにするため)。
 * 1 文の update で完結し、何度実行しても同じ結果になる。
 */
export async function setScheduleEntryColor(raw: unknown): Promise<ScheduleActionResult> {
  const auth = await authorize();
  if ("error" in auth) return fail(auth.error);
  const parsed = SetColorSchema.safeParse(raw);
  if (!parsed.success) return fail("色ラベルの指定が正しくありません。");
  const { entryId, colorSlot, applyToSameTitle } = parsed.data;

  const supabase = await createClient();
  const target = await supabase
    .from("schedule_entries")
    .select("id, project_id, title")
    .eq("id", entryId)
    .eq("tenant_id", auth.session.tenantId)
    .maybeSingle();
  if (target.error) return fail("色ラベルを保存できませんでした。", target.error);
  if (!target.data) return fail("対象の予定が見つかりません。");

  let query = supabase
    .from("schedule_entries")
    .update({ color_slot: colorSlot })
    .eq("tenant_id", auth.session.tenantId);
  query = applyToSameTitle
    ? query.eq("project_id", target.data.project_id as string).eq("title", target.data.title as string)
    : query.eq("id", entryId);
  const { data, error } = await query.select("id");
  if (error) return fail("色ラベルを保存できませんでした。", error);

  await audit(auth.session, "schedule.color_changed", entryId, {
    colorSlot,
    applyToSameTitle,
    updated: data?.length ?? 0,
  });
  revalidatePath(SCHEDULE_PATH);
  return { ok: true };
}

/**
 * 色ラベルの名前を付け替える(テナント全体で共通)。
 * 空の名前 = 付け替えを消して、初期の名前に戻す。upsert / delete なので何度実行しても同じ結果。
 */
export async function renameScheduleColorLabel(raw: unknown): Promise<ScheduleActionResult> {
  const auth = await authorize();
  if ("error" in auth) return fail(auth.error);
  const parsed = RenameColorLabelSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "色ラベルの名前が正しくありません。");
  const { slot, name } = parsed.data;

  const supabase = await createClient();
  const { error } =
    name === ""
      ? await supabase.from("schedule_color_labels").delete().eq("tenant_id", auth.session.tenantId).eq("slot", slot)
      : await supabase
          .from("schedule_color_labels")
          .upsert(
            { tenant_id: auth.session.tenantId, slot, name, updated_by: auth.session.userId },
            { onConflict: "tenant_id,slot" },
          );
  if (error) return fail("色ラベルの名前を保存できませんでした。", error);

  revalidatePath(SCHEDULE_PATH);
  return { ok: true };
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

  // 同じ人を、時間帯の重なる 2 つの現場には入れない
  const slot = await loadSlot(auth.session.tenantId, entryId);
  if (!slot) return fail("対象の予定が見つかりません(削除されたか、休工の予定です)。");
  const busy = await findBusyProfiles(auth.session.tenantId, profileIds, [slot]);
  if (!busy) return fail(CHECK_FAILED_MESSAGE);
  if (busy.size > 0) return fail(BUSY_MESSAGE);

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

/**
 * 人を移す: toEntryId に入れ、fromEntryIds から外す。
 * - 移した後に時間帯が重なる現場が残らないことを確認してから保存する
 * - 「入れる → 外す」の順(途中で失敗しても人が消えず、画面には競合として残るので気づける)
 * - 何度実行しても同じ結果(割り当ては on conflict do nothing、解除は対象が無ければ何もしない)
 */
export async function transferScheduleMember(raw: unknown): Promise<ScheduleActionResult> {
  const auth = await authorize();
  if ("error" in auth) return fail(auth.error);
  const parsed = TransferSchema.safeParse(raw);
  if (!parsed.success) return fail("移す内容が正しくありません。");
  const { profileId, toEntryId, fromEntryIds } = parsed.data;
  if (fromEntryIds.includes(toEntryId)) return fail("移す先と、外す現場が同じです。");

  const slot = await loadSlot(auth.session.tenantId, toEntryId);
  if (!slot) return fail("移す先の予定が見つかりません(削除されたか、休工の予定です)。");
  const busy = await findBusyProfiles(auth.session.tenantId, [profileId], [slot], fromEntryIds);
  if (!busy) return fail(CHECK_FAILED_MESSAGE);
  if (busy.size > 0) return fail(BUSY_MESSAGE);

  const supabase = await createClient();
  const added = await supabase.from("schedule_assignments").upsert(
    { tenant_id: auth.session.tenantId, entry_id: toEntryId, profile_id: profileId, created_by: auth.session.userId },
    { onConflict: "entry_id,profile_id", ignoreDuplicates: true },
  );
  if (added.error) return fail("移す先への割り当てを保存できませんでした。", added.error);

  const removed = await supabase
    .from("schedule_assignments")
    .delete()
    .eq("tenant_id", auth.session.tenantId)
    .eq("profile_id", profileId)
    .in("entry_id", fromEntryIds);
  if (removed.error) return fail("元の現場から外せませんでした(移す先には入っています)。", removed.error);

  await audit(auth.session, "schedule.member_transferred", toEntryId, { profileId, fromEntryIds });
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
