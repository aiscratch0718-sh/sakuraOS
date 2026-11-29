/**
 * カレンダー(月表示)と日付まわりのロジック。純粋関数のみ(React / DOM に依存しない)。
 * 日付はタイムゾーンずれを避けるため、すべて YYYY-MM-DD の文字列で扱う。
 */

import type { ScheduleEntry } from "@/features/schedules/types";
import { isStaffable } from "./schedule-logic";

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function shiftDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toYmd(d);
}

/** その日を含む週の月曜(手配表・ホワイトボードは月曜はじまり) */
export function mondayOf(ymd: string): string {
  const dow = new Date(`${ymd}T00:00:00`).getDay(); // 0=日
  return shiftDays(ymd, dow === 0 ? -6 : 1 - dow);
}

/** カレンダーの左上のマス = その月の 1 日を含む週の日曜(カレンダーは日曜はじまり) */
export function calendarGridStart(month: string): string {
  const first = `${month}-01`;
  return shiftDays(first, -new Date(`${first}T00:00:00`).getDay());
}

/** カレンダーに並べる週数(その月の最終日が入るまで。4〜6 週) */
export function calendarWeeks(month: string): number {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const daysInMonth = new Date(y, m, 0).getDate();
  const offset = new Date(`${month}-01T00:00:00`).getDay();
  return Math.ceil((offset + daysInMonth) / 7);
}

/** "2026-11" を n か月ずらす */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function isValidMonth(value: string | undefined): value is string {
  return !!value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** 1 週間の中で、同じ現場・同じ内容が続く日をつないだ帯 */
export type CalendarBar = {
  key: string;
  projectId: string;
  title: string;
  /** 0〜6(週の何列目から何列目まで) */
  startCol: number;
  endCol: number;
  /** 上から何段目か(0 はじまり) */
  lane: number;
  /** 押したときに開く予定(帯の最初の日) */
  entryId: string;
  /** 色ラベルの番号(null = 未設定) */
  colorSlot: number | null;
};

/**
 * 1 週間分の予定を帯にまとめ、重ならないよう段に割り振る。
 * maxLanes を超えた分は帯にせず、日ごとの「+N」の件数として返す。
 */
export function buildWeekBars(
  weekDates: string[],
  entries: ScheduleEntry[],
  maxLanes: number,
): { bars: CalendarBar[]; overflow: number[] } {
  const col = new Map(weekDates.map((d, i) => [d, i]));
  const byProject = new Map<string, ScheduleEntry[]>();
  for (const e of entries) {
    if (!isStaffable(e) || !col.has(e.date)) continue;
    const list = byProject.get(e.projectId);
    if (list) list.push(e);
    else byProject.set(e.projectId, [e]);
  }

  type Run = Omit<CalendarBar, "lane">;
  const runs: Run[] = [];
  for (const [projectId, list] of byProject) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    let current: Run | null = null;
    for (const e of list) {
      const c = col.get(e.date)!;
      if (current && current.endCol === c - 1 && current.title === e.title && current.colorSlot === e.colorSlot) {
        current.endCol = c;
      } else {
        current = { key: `${projectId}|${e.date}`, projectId, title: e.title, startCol: c, endCol: c, entryId: e.id, colorSlot: e.colorSlot };
        runs.push(current);
      }
    }
  }
  // 早く始まる帯・長い帯を上の段へ
  runs.sort((a, b) => a.startCol - b.startCol || b.endCol - a.endCol || a.projectId.localeCompare(b.projectId));

  const laneEnds: number[] = [];
  const bars: CalendarBar[] = [];
  const overflow = weekDates.map(() => 0);
  for (const run of runs) {
    let lane = laneEnds.findIndex((end) => end < run.startCol);
    if (lane === -1) lane = laneEnds.length;
    if (lane >= maxLanes) {
      for (let c = run.startCol; c <= run.endCol; c++) overflow[c]! += 1;
      continue;
    }
    laneEnds[lane] = run.endCol;
    bars.push({ ...run, lane });
  }
  return { bars, overflow };
}
