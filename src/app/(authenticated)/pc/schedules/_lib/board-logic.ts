/**
 * 配置盤(1 日分の手配)のロジック。純粋関数のみで、React / DOM に依存しない。
 *
 * - その日の集計(必要人数 / 割当人数 / 不足 / 重複)
 * - 現場の列(不足 → 重複 → 充足 → 休工・予定なし の順)
 * - 待機中の人
 * - 「やること」リスト(不足と重複を、押すだけで解決できる形に並べる)
 *
 * 不足・重複の判定そのものは schedule-logic.ts と同じ基準(isStaffable)を使う。
 */

import type { Member, ScheduleEntry, Site } from "@/features/schedules/types";
import { isStaffable } from "./schedule-logic";

/** 「やること」1 件に出す候補者の上限(多いと選べなくなるため) */
export const MAX_CANDIDATES = 3;

/** メンバー ID → その日に入っている予定(休工は除く) */
export function entriesByMember(dayEntries: ScheduleEntry[]): Map<string, ScheduleEntry[]> {
  const map = new Map<string, ScheduleEntry[]>();
  for (const e of dayEntries) {
    if (!isStaffable(e)) continue;
    for (const m of e.memberIds) {
      const list = map.get(m);
      if (list) list.push(e);
      else map.set(m, [e]);
    }
  }
  return map;
}

export type DaySummary = {
  /** 必要人数の合計 */
  required: number;
  /** 割当人数の合計(延べ) */
  assigned: number;
  /** 不足人数の合計(現場ごとの不足を足したもの。余っている現場とは相殺しない) */
  missing: number;
  /** 同じ日に 2 現場以上へ入っている人数 */
  duplicates: number;
};

export function summarizeDay(dayEntries: ScheduleEntry[]): DaySummary {
  let required = 0;
  let assigned = 0;
  let missing = 0;
  for (const e of dayEntries) {
    if (!isStaffable(e)) continue;
    required += e.requiredCount;
    assigned += e.memberIds.length;
    missing += Math.max(0, e.requiredCount - e.memberIds.length);
  }
  let duplicates = 0;
  for (const list of entriesByMember(dayEntries).values()) {
    if (list.length > 1) duplicates += 1;
  }
  return { required, assigned, missing, duplicates };
}

/** その日どの現場にも入っていない人(渡された並び順を保つ) */
export function idleMembers(members: Member[], byMember: Map<string, ScheduleEntry[]>): Member[] {
  return members.filter((m) => !byMember.has(m.id));
}

/** short=人が足りない / conflict=重複している人がいる / ok=そろっている / off=休工 / none=予定なし */
export type LaneState = "short" | "conflict" | "ok" | "off" | "none";

export type Lane = {
  site: Site;
  entry: ScheduleEntry | null;
  state: LaneState;
  /** 空いている枠の数 */
  open: number;
};

const LANE_RANK: Record<LaneState, number> = { short: 0, conflict: 1, ok: 2, off: 3, none: 4 };

/**
 * 現場の列を作る。対応が必要な現場が左(スマホでは上)に来るように並べる。
 * 同じ状態どうしは渡された順(= 現場名順)のまま。
 */
export function buildLanes(
  sites: Site[],
  dayEntries: ScheduleEntry[],
  byMember: Map<string, ScheduleEntry[]>,
): Lane[] {
  const entryBySite = new Map(dayEntries.map((e) => [e.projectId, e]));
  const lanes = sites.map((site): Lane => {
    const entry = entryBySite.get(site.id) ?? null;
    if (!entry) return { site, entry, state: "none", open: 0 };
    if (!isStaffable(entry)) return { site, entry, state: "off", open: 0 };
    const open = Math.max(0, entry.requiredCount - entry.memberIds.length);
    if (open > 0) return { site, entry, state: "short", open };
    const hasConflict = entry.memberIds.some((m) => (byMember.get(m)?.length ?? 0) > 1);
    return { site, entry, state: hasConflict ? "conflict" : "ok", open };
  });
  return lanes
    .map((lane, index) => ({ lane, index }))
    .sort((a, b) => LANE_RANK[a.lane.state] - LANE_RANK[b.lane.state] || a.index - b.index)
    .map((x) => x.lane);
}

export type TodoItem =
  | {
      kind: "shortage";
      entry: ScheduleEntry;
      site: Site;
      missing: number;
      /** そのまま入れられる人(その日どこにも入っていない人) */
      candidates: Member[];
    }
  | {
      kind: "duplicate";
      member: Member;
      /** 重複して入っている現場(2 件以上) */
      places: { entry: ScheduleEntry; site: Site }[];
    };

/** 「やること」= 不足(列の並び順)→ 重複(メンバーの並び順) */
export function buildTodo(
  lanes: Lane[],
  members: Member[],
  byMember: Map<string, ScheduleEntry[]>,
): TodoItem[] {
  const siteById = new Map(lanes.map((l) => [l.site.id, l.site]));
  const candidates = idleMembers(members, byMember).slice(0, MAX_CANDIDATES);
  const items: TodoItem[] = [];

  for (const lane of lanes) {
    if (lane.state !== "short" || !lane.entry) continue;
    items.push({ kind: "shortage", entry: lane.entry, site: lane.site, missing: lane.open, candidates });
  }
  for (const member of members) {
    const list = byMember.get(member.id);
    if (!list || list.length < 2) continue;
    const places = list.flatMap((entry) => {
      const site = siteById.get(entry.projectId);
      return site ? [{ entry, site }] : [];
    });
    if (places.length >= 2) items.push({ kind: "duplicate", member, places });
  }
  return items;
}

/** 「佐藤 健司」→「佐藤」(姓と名が空白で区切られていない場合はそのまま) */
export function familyName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
