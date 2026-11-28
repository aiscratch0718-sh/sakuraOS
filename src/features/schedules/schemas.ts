import { z } from "zod";
import { ENTRY_KINDS, MAX_PERIOD_DAYS, MAX_REQUIRED_COUNT } from "./types";

export { MAX_REQUIRED_COUNT };

const uuid = z.string().uuid();
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日付の形式が正しくありません");
const hhmm = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時刻の形式が正しくありません")
  .or(z.literal(""));

export const CreateEntrySchema = z.object({
  /** クライアントで採番した ID(楽観更新と同じ ID で保存し、再送しても二重作成しない) */
  id: uuid,
  projectId: uuid,
  date: ymd,
  kind: z.enum(ENTRY_KINDS as [string, ...string[]]),
  title: z.string().trim().min(1, "工程名を入力してください").max(100),
  start: hhmm,
  end: hhmm,
  requiredCount: z.number().int().min(0).max(MAX_REQUIRED_COUNT),
  foremanId: uuid.nullable(),
  memo: z.string().trim().max(2000),
});
export type CreateEntryInput = z.infer<typeof CreateEntrySchema>;

/**
 * 期間(開始日〜終了日)でまとめて作成する。
 * 予定は「案件 × 1 日」で 1 件なので、期間の各日ぶんを 1 回の insert で作る。
 * days は画面側で決めた「作る日」と、その日の予定 ID(楽観更新と同じ ID で保存するため)。
 */
export const CreatePeriodSchema = CreateEntrySchema.omit({ id: true, date: true }).extend({
  days: z
    .array(z.object({ id: uuid, date: ymd }))
    .min(1, "作成する日がありません")
    .max(MAX_PERIOD_DAYS, `一度に作成できるのは ${MAX_PERIOD_DAYS} 日分までです`)
    .refine((days) => new Set(days.map((x) => x.date)).size === days.length, "同じ日が 2 回含まれています")
    .refine((days) => new Set(days.map((x) => x.id)).size === days.length, "予定の ID が重なっています"),
});
export type CreatePeriodInput = z.infer<typeof CreatePeriodSchema>;

export const EntryIdSchema = z.object({ entryId: uuid });

export const SetRequiredSchema = z.object({
  entryId: uuid,
  count: z.number().int().min(0).max(MAX_REQUIRED_COUNT),
});

export const AssignSchema = z.object({
  entryId: uuid,
  profileIds: z.array(uuid).min(1).max(50),
});

export const UnassignSchema = z.object({
  entryId: uuid,
  profileId: uuid,
});

/** 人を移す: toEntryId に入れ、fromEntryIds(元の現場・時間帯が重なる現場)から外す */
export const TransferSchema = z.object({
  profileId: uuid,
  toEntryId: uuid,
  fromEntryIds: z.array(uuid).min(1).max(10),
});

export type ScheduleActionResult = { ok: true } | { ok: false; error: string };
