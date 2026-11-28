import { z } from "zod";
import { ENTRY_KINDS, MAX_REQUIRED_COUNT } from "./types";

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

export type ScheduleActionResult = { ok: true } | { ok: false; error: string };
