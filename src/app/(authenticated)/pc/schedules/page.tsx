import { requireSession } from "@/server/auth/session";
import { loadScheduleWeek } from "@/features/schedules/queries";
import { SchedulesClient, type ViewMode } from "./SchedulesClient";
import { calendarGridStart, calendarWeeks, isValidMonth, mondayOf } from "./_lib/calendar-logic";
import { MOCK_PROJECTS } from "../projects/_data/mock-projects";
import {
  addDays,
  buildMockEntries,
  DEMO_TODAY,
  DEMO_WEEK_START,
  MOCK_MEMBERS,
  toMockSites,
} from "./_data/mock-schedules";

export const dynamic = "force-dynamic";

/** 手配表を編集できるロール(Server Action・RLS と同じ条件) */
const EDIT_ROLES = ["leader", "office", "ceo", "system"];

/**
 * スケジュール管理(PC desktop 版)。構成はクラフトバンクオフィスの「スケジュール管理」と同じタブ 3 つ
 * (2026-11-28 に実画面を確認。docs/rebuild/CRAFTBANK-PARITY.md 末尾)。
 *
 *  - カレンダー:     月のカレンダー。案件ごとの予定を、日をまたぐ帯で表示
 *  - ホワイトボード: 人 × 日(1 週間)。一括割り当て
 *  - 手配表:         現場 × 日(週表示)/ 1 日分の人員割当(日表示)。不足・競合の警告
 *
 * データ:
 *  - schedule_entries / schedule_assignments(migration 0014)があれば、表示範囲の分を読み込み、
 *    編集は src/features/schedules/actions.ts の Server Action で保存する(mode = "live")
 *  - テーブル未作成の環境では見本データで表示する(mode = "demo"、画面内のみ・保存なし)
 *
 * URL: ?view=calendar&month=YYYY-MM / ?view=whiteboard&week=YYYY-MM-DD /
 *      ?week=YYYY-MM-DD(手配表・週)/ ?view=day&week=…&day=YYYY-MM-DD(手配表・日 = 人員割当)
 */
export default async function SchedulesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; week?: string; month?: string; day?: string }>;
}) {
  const session = await requireSession();
  const { view, week, month, day } = await searchParams;
  const initialView: ViewMode =
    view === "calendar" ? "calendar" : view === "whiteboard" || view === "member" ? "member" : view === "day" ? "board" : "site";
  const canEdit = EDIT_ROLES.includes(session.role);

  // 日本時間の今日(Vercel は UTC で動くため timeZone を明示)
  const todayJst = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
  const requestedWeek = parseWeek(week);

  const liveWeekStart = requestedWeek ?? mondayOf(todayJst);
  const liveMonth = isValidMonth(month) ? month : todayJst.slice(0, 7);
  // カレンダーは月の表示範囲(前後の月の端を含む)、それ以外は 1 週間分だけ読み込む
  const [rangeStart, rangeEnd] =
    initialView === "calendar" ? calendarRange(liveMonth) : [liveWeekStart, addDays(liveWeekStart, 6)];
  const live = await loadScheduleWeek(session, rangeStart, rangeEnd);

  if (live) {
    return (
      <SchedulesClient
        mode="live"
        canEdit={canEdit}
        weekStart={liveWeekStart}
        month={liveMonth}
        initialDay={validDay(day, liveWeekStart)}
        today={todayJst}
        sites={live.sites}
        members={live.members}
        initialEntries={live.entries}
        labelNames={live.labelNames}
        initialView={initialView}
      />
    );
  }

  // テーブル未作成 → 見本データ(デモ週)
  const demoWeekStart = requestedWeek ?? DEMO_WEEK_START;
  return (
    <SchedulesClient
      mode="demo"
      canEdit
      weekStart={demoWeekStart}
      month={isValidMonth(month) ? month : DEMO_TODAY.slice(0, 7)}
      initialDay={validDay(day, demoWeekStart)}
      today={DEMO_TODAY}
      sites={toMockSites(MOCK_PROJECTS)}
      members={MOCK_MEMBERS}
      initialEntries={buildMockEntries(MOCK_PROJECTS)}
      labelNames={{}}
      initialView={initialView}
    />
  );
}

/** ?week= を検証し、その週の月曜(YYYY-MM-DD)に丸める。不正なら null */
function parseWeek(value: string | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return mondayOf(value);
}

/** カレンダーの表示範囲(左上の日曜 〜 最後の週の土曜) */
function calendarRange(month: string): [string, string] {
  const start = calendarGridStart(month);
  return [start, addDays(start, calendarWeeks(month) * 7 - 1)];
}

/** ?day= がその週の中の日付なら返す(人員割当で最初に開く日) */
function validDay(value: string | undefined, weekStart: string): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  return value >= weekStart && value <= addDays(weekStart, 6) ? value : undefined;
}
