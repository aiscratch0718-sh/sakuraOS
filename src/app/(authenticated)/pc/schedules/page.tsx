import { requireSession } from "@/server/auth/session";
import { loadScheduleWeek } from "@/features/schedules/queries";
import { SchedulesClient, type ViewMode } from "./SchedulesClient";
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
 * スケジュール画面(PC desktop 版)= 配置盤 + 週間表 + 人別の表。
 *
 * 初期表示は「配置盤」(1 日ずつ、人を駒として現場へ置く。DESIGN.md §9・§10 の案A)。
 * 週間表・人別の表は表示切替で開く(予定の一覧・印刷・CSV 出力はこちら)。
 *
 * 参照画像「スケジュール.png」準拠:
 *  - 上部: 週ナビ + 絞り込み(案件 / 職長 / 工程タイプ / 警告のみ)+ 表示切替
 *  - 中央: 現場 × 日(手配表)/ 人 × 日(ホワイトボード)
 *  - 右:   本日のスケジュール + 未解決の競合・課題(人員不足 / ダブルブッキング)
 *
 * データ:
 *  - schedule_entries / schedule_assignments(migration 0014)があれば、そこから 1 週間分を読み込み、
 *    編集は src/features/schedules/actions.ts の Server Action で保存する(mode = "live")
 *  - テーブル未作成の環境では見本データで表示する(mode = "demo"、画面内のみ・保存なし)
 *
 * URL: ?week=YYYY-MM-DD(その週の月曜に丸める)&view=site(週間表)/ view=member(人別の表)。指定なしは配置盤
 */
export default async function SchedulesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; week?: string }>;
}) {
  const session = await requireSession();
  const { view, week } = await searchParams;
  const initialView: ViewMode = view === "member" ? "member" : view === "site" ? "site" : "board";
  const canEdit = EDIT_ROLES.includes(session.role);

  // 日本時間の今日(Vercel は UTC で動くため timeZone を明示)
  const todayJst = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
  const requestedWeek = parseWeek(week);

  const liveWeekStart = requestedWeek ?? mondayOf(todayJst);
  const live = await loadScheduleWeek(session, liveWeekStart, addDays(liveWeekStart, 6));

  if (live) {
    return (
      <SchedulesClient
        mode="live"
        canEdit={canEdit}
        weekStart={liveWeekStart}
        today={todayJst}
        sites={live.sites}
        members={live.members}
        initialEntries={live.entries}
        initialView={initialView}
      />
    );
  }

  // テーブル未作成 → 見本データ(デモ週)
  return (
    <SchedulesClient
      mode="demo"
      canEdit
      weekStart={requestedWeek ?? DEMO_WEEK_START}
      today={DEMO_TODAY}
      sites={toMockSites(MOCK_PROJECTS)}
      members={MOCK_MEMBERS}
      initialEntries={buildMockEntries(MOCK_PROJECTS)}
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

function mondayOf(ymd: string): string {
  const dow = new Date(`${ymd}T00:00:00`).getDay(); // 0=日
  return addDays(ymd, dow === 0 ? -6 : 1 - dow);
}
