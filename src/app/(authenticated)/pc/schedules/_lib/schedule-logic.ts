/**
 * 手配表のロジック(純粋関数のみ。React / DOM に依存しない)。
 *
 * - 人員不足の検出(割当人数 < 必要人数)
 * - 重複(同じ人が同じ日に複数現場)の検出
 * - 予定の編集(メンバー追加/削除、必要人数変更)を reducer で表現
 *
 * 本実装で Server Action に置き換える際も、この検出ロジックはそのまま
 * サーバー側の検証(保存前チェック)に流用できるよう分離している。
 */

import { MAX_REQUIRED_COUNT, type ScheduleEntry } from "@/features/schedules/types";

/* ============================================================
   検出
   ============================================================ */

export type Shortage = {
  entryId: string;
  projectId: string;
  date: string;
  required: number;
  assigned: number;
  /** 不足人数 */
  missing: number;
};

export type DoubleBooking = {
  memberId: string;
  date: string;
  /** 重複している予定 ID(2 件以上) */
  entryIds: string[];
};

/** 予定が「人を配置する対象」か(休工は対象外) */
export function isStaffable(e: ScheduleEntry): boolean {
  return e.kind !== "off";
}

export function findShortages(entries: ScheduleEntry[]): Shortage[] {
  return entries
    .filter((e) => isStaffable(e) && e.memberIds.length < e.requiredCount)
    .map((e) => ({
      entryId: e.id,
      projectId: e.projectId,
      date: e.date,
      required: e.requiredCount,
      assigned: e.memberIds.length,
      missing: e.requiredCount - e.memberIds.length,
    }));
}

/**
 * 同じ人が同じ日に 2 件以上の予定に入っているケースを検出する。
 * (時間帯の重なりまでは見ない:配管現場は終日拘束が基本のため、
 *  同日 2 現場は原則として要確認扱いにする)
 */
export function findDoubleBookings(entries: ScheduleEntry[]): DoubleBooking[] {
  const map = new Map<string, string[]>(); // `${memberId}|${date}` -> entryIds
  for (const e of entries) {
    if (!isStaffable(e)) continue;
    for (const m of e.memberIds) {
      const key = `${m}|${e.date}`;
      const list = map.get(key);
      if (list) list.push(e.id);
      else map.set(key, [e.id]);
    }
  }
  const result: DoubleBooking[] = [];
  for (const [key, entryIds] of map) {
    if (entryIds.length < 2) continue;
    const [memberId, date] = key.split("|") as [string, string];
    result.push({ memberId, date, entryIds });
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

/** 予定 ID → その予定に含まれる重複メンバー ID の集合 */
export function conflictMembersByEntry(bookings: DoubleBooking[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const b of bookings) {
    for (const id of b.entryIds) {
      const set = map.get(id) ?? new Set<string>();
      set.add(b.memberId);
      map.set(id, set);
    }
  }
  return map;
}

/** `${memberId}|${date}` → その人のその日の予定一覧(人別ビュー用) */
export function entriesByMemberDay(entries: ScheduleEntry[]): Map<string, ScheduleEntry[]> {
  const map = new Map<string, ScheduleEntry[]>();
  for (const e of entries) {
    if (!isStaffable(e)) continue;
    for (const m of e.memberIds) {
      const key = `${m}|${e.date}`;
      const list = map.get(key);
      if (list) list.push(e);
      else map.set(key, [e]);
    }
  }
  return map;
}

/* ============================================================
   編集(reducer)
   ============================================================ */

export const MAX_REQUIRED = MAX_REQUIRED_COUNT;

export type ScheduleAction =
  | { type: "reset"; entries: ScheduleEntry[] }
  | { type: "create"; entry: ScheduleEntry }
  | { type: "delete"; entryId: string }
  | { type: "assign"; entryId: string; memberIds: string[] }
  | { type: "unassign"; entryId: string; memberId: string }
  | { type: "setRequired"; entryId: string; count: number };

export function scheduleReducer(state: ScheduleEntry[], action: ScheduleAction): ScheduleEntry[] {
  if (action.type === "reset") return action.entries;
  if (action.type === "create") {
    // 冪等: 同じ ID・同じ現場×日がすでにあれば追加しない(DB の unique 制約と同じ扱い)
    const exists = state.some(
      (e) => e.id === action.entry.id || (e.projectId === action.entry.projectId && e.date === action.entry.date),
    );
    return exists ? state : [...state, action.entry];
  }
  if (action.type === "delete") return state.filter((e) => e.id !== action.entryId);
  return state.map((e) => {
    if (e.id !== action.entryId || !isStaffable(e)) return e;
    switch (action.type) {
      case "assign": {
        // 冪等: 既に入っている人は二重に追加しない
        const add = action.memberIds.filter((m) => !e.memberIds.includes(m));
        return add.length === 0 ? e : { ...e, memberIds: [...e.memberIds, ...add] };
      }
      case "unassign":
        // 職長(foremanId)は予定の属性なので、割り当てを外しても変えない(DB と同じ)
        return { ...e, memberIds: e.memberIds.filter((m) => m !== action.memberId) };
      case "setRequired": {
        const count = Math.max(0, Math.min(MAX_REQUIRED_COUNT, Math.round(action.count)));
        return count === e.requiredCount ? e : { ...e, requiredCount: count };
      }
    }
  });
}
