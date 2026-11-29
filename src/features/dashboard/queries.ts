/**
 * ダッシュボード(/pc/home)のデータ読み込み。
 *
 * - Server Component から直接呼ぶ(fetch 経由にしない)
 * - すべて実データ。データが無いときは 0 件・null を返す(見本の値で埋めない)
 * - tenant_id で明示的に絞る(RLS と二重の防御)
 * - 読み込みに失敗した項目は warnings に入れて返す(失敗を「0 件」に見せないため)
 * - 売上・原価は、見てよい役割(事務 / 管理者 / system)のときだけ読み込む
 *
 * 既知の課題: 問い合わせの数が多い(役割により 8〜12 本を並列。クエストを有効にすると +3 本)。
 * 件数が増えて遅くなったら、月ごとの集計を DB 側(view / RPC)に移すこと。
 */

import { createClient } from "@/lib/supabase/server";
import type { SessionContext } from "@/server/auth/session";
import { FEATURES } from "@/lib/feature-flags";
import {
  CHART_MONTHS,
  QUALIFICATION_WARN_DAYS,
  STALE_APPROVAL_DAYS,
  addDays,
  buildMonthlyFinance,
  daysBetween,
  fiscalYearStart,
  ratePct,
  shiftMonthStart,
  sumFinance,
  todayInTokyo,
  type FinanceTotal,
  type MoneyEvent,
  type MonthlyFinance,
} from "./metrics";

export type DashboardTask = {
  key: string;
  /** 必須 = すぐ対応 / 確認 = 目を通す / 対応 = 期限のあるもの */
  tag: "必須" | "確認" | "対応";
  label: string;
  count: number;
  /** 件数の単位(件 / 名) */
  unit: string;
  href: string;
};

export type ApprovalRow = {
  id: string;
  /** 提出した人 */
  applicant: string;
  projectName: string;
  /** 作業日(YYYY-MM-DD) */
  workDate: string;
  /** 提出日時(ISO) */
  submittedAt: string;
  /** 提出から STALE_APPROVAL_DAYS 日以上たっている */
  stale: boolean;
};

export type SiteActivityRow = {
  id: string;
  name: string;
  /** 今日の手配(手配表に予定がある場合)。予定が無ければ null */
  todaySchedule: { assigned: number; required: number } | null;
  /** 今日、日報を提出した人数 */
  todayReported: number;
  /** 今月の作業時間(日報の合計) */
  monthHours: number;
};

export type DashboardFinance = {
  /** 発行済みで未入金の請求(税込) */
  unpaidYen: number;
  unpaidCount: number;
  /** うち支払期限を過ぎたもの */
  overdueCount: number;
  /** 今期の初日(YYYY-MM-DD) */
  fiscalStart: string;
  /** 今期累計(売上は税抜) */
  fiscal: FinanceTotal;
  monthly: MonthlyFinance[];
  /** グラフに出せる数字が 1 つでもあるか */
  hasMonthlyData: boolean;
  /**
   * 時給が未設定の現場メンバー(現場リーダー・作業員)の人数。
   * この人たちの作業時間は人件費に入らない(= 原価が実際より少なく、利益が多く出る)ので、画面で知らせる
   */
  membersWithoutRate: number;
};

export type DashboardData = {
  today: string;
  input: {
    /** 今日、日報を提出した人数 */
    submitted: number;
    /** 対象人数(現場リーダー + 作業員) */
    target: number;
    ratePct: number | null;
    /** 前日との差(ポイント)。どちらかが計算できなければ null */
    deltaPt: number | null;
  };
  approvals: { count: number; staleCount: number; rows: ApprovalRow[] };
  tasks: DashboardTask[];
  sites: SiteActivityRow[];
  /** 売上・原価を見られない役割では null */
  finance: DashboardFinance | null;
  /** クエスト・バッジ。機能を無効にしているとき(feature-flags.ts の quests)は null で、読み込みもしない */
  gamification: {
    quests: { id: string; name: string; description: string; targetCount: number; rewardXp: number }[];
    badgeTotal: number;
    badgeOwned: number;
  } | null;
  notices: {
    unreadCount: number;
    rows: { id: string; title: string; createdAt: string; href: string | null }[];
  };
  /** 読み込めなかった項目の名前(画面に出す) */
  warnings: string[];
};

const FINANCE_ROLES = ["office", "ceo", "system"];
const MANAGER_ROLES = ["leader", "office", "ceo", "system"];
/** 一覧に出す件数 */
const APPROVAL_ROWS = 12;
const SITE_ROWS = 6;
const NOTICE_ROWS = 4;
const QUEST_ROWS = 3;

type Res<T> = { data: T[] | null; error: { message?: string } | null; count?: number | null };

export async function loadDashboard(session: SessionContext): Promise<DashboardData> {
  const supabase = await createClient();
  const tenantId = session.tenantId;
  const today = todayInTokyo();
  const yesterday = addDays(today, -1);
  const tomorrow = addDays(today, 1);
  const monthStart = `${today.slice(0, 7)}-01`;
  const fiscalStart = fiscalYearStart(today);
  const chartStart = shiftMonthStart(today, -(CHART_MONTHS - 1));
  const canSeeFinance = FINANCE_ROLES.includes(session.role);
  const isManager = MANAGER_ROLES.includes(session.role);
  // 日報は「昨日(前日比)」「今月(作業時間)」、売上を見られる役割ではさらに「今期・グラフの期間(人件費)」まで要る
  const financeStart = fiscalStart < chartStart ? fiscalStart : chartStart;
  const reportStart = [yesterday, monthStart, ...(canSeeFinance ? [financeStart] : [])].sort()[0]!;

  const warnings: string[] = [];
  const rows = <T,>(res: Res<T>, label: string): T[] => {
    if (res.error) {
      console.error(`[dashboard] ${label}: ${res.error.message ?? "unknown error"}`);
      warnings.push(label);
      return [];
    }
    return res.data ?? [];
  };

  const empty = Promise.resolve({ data: [], error: null, count: 0 });

  const [
    profilesRes,
    projectsRes,
    reportsRes,
    pendingRes,
    schedulesRes,
    noticesRes,
    qualsRes,
    incidentsRes,
    questsRes,
    badgesRes,
    myBadgesRes,
    unpaidRes,
    invoicesRes,
    supplierRes,
    receiptsRes,
  ] = await Promise.all([
    supabase.from("profiles").select("id, display_name, role, hourly_rate_cents").eq("tenant_id", tenantId),
    supabase.from("projects").select("id, name, status").eq("tenant_id", tenantId).order("name"),
    supabase
      .from("report3_entries")
      .select("user_id, project_id, work_date, report3_rows(hours)")
      .eq("tenant_id", tenantId)
      .gte("work_date", reportStart)
      .lte("work_date", today),
    supabase
      .from("report3_entries")
      .select("id, user_id, project_id, work_date, submitted_at", { count: "exact" })
      .eq("tenant_id", tenantId)
      .eq("requires_leader_approval", true)
      .is("approved_at", null)
      .is("rejected_at", null)
      .order("submitted_at", { ascending: true })
      .limit(200),
    supabase
      .from("schedule_entries")
      .select("id, project_id, work_date, kind, required_count, schedule_assignments(profile_id)")
      .eq("tenant_id", tenantId)
      .in("work_date", [today, tomorrow]),
    supabase
      .from("notifications")
      .select("id, title, link_url, created_at", { count: "exact" })
      .eq("tenant_id", tenantId)
      .eq("user_id", session.userId)
      .is("read_at", null)
      .order("created_at", { ascending: false })
      .limit(NOTICE_ROWS),
    isManager
      ? supabase
          .from("user_qualifications")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", tenantId)
          .gte("expires_at", today)
          .lte("expires_at", addDays(today, QUALIFICATION_WARN_DAYS))
      : empty,
    isManager
      ? supabase
          .from("incident_reports")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", tenantId)
          .in("severity", ["high", "critical"])
          .neq("status", "resolved")
      : empty,
    FEATURES.quests
      ? supabase
          .from("quests")
          .select("id, display_name, description, target_count, reward_xp")
          .eq("tenant_id", tenantId)
          .eq("is_active", true)
          .order("sort_order")
          .limit(QUEST_ROWS)
      : empty,
    FEATURES.quests
      ? supabase.from("badges").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId).eq("is_active", true)
      : empty,
    FEATURES.quests
      ? supabase
          .from("user_badges")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", tenantId)
          .eq("user_id", session.userId)
      : empty,
    canSeeFinance
      ? supabase
          .from("invoices")
          .select("id, status, due_date, total_cents")
          .eq("tenant_id", tenantId)
          .in("status", ["issued", "overdue"])
      : empty,
    canSeeFinance
      ? supabase
          .from("invoices")
          .select("issue_date, subtotal_cents")
          .eq("tenant_id", tenantId)
          .in("status", ["issued", "paid", "overdue"])
          .gte("issue_date", financeStart)
      : empty,
    canSeeFinance
      ? supabase
          .from("supplier_invoices")
          .select("invoice_date, amount_yen")
          .eq("tenant_id", tenantId)
          .gte("invoice_date", financeStart)
      : empty,
    canSeeFinance
      ? supabase.from("receipts").select("receipt_date, amount_yen").eq("tenant_id", tenantId).gte("receipt_date", financeStart)
      : empty,
  ]);

  const profiles = rows(profilesRes as Res<{ id: string; display_name: string; role: string; hourly_rate_cents: number | null }>, "メンバー");
  const projects = rows(projectsRes as Res<{ id: string; name: string; status: string }>, "案件");
  const reports = rows(
    reportsRes as unknown as Res<{ user_id: string; project_id: string | null; work_date: string; report3_rows: { hours: number }[] | null }>,
    "日報",
  );
  const pending = rows(
    pendingRes as Res<{ id: string; user_id: string; project_id: string | null; work_date: string; submitted_at: string }>,
    "承認待ち",
  );
  const schedules = rows(
    schedulesRes as unknown as Res<{
      id: string;
      project_id: string;
      work_date: string;
      kind: string;
      required_count: number;
      schedule_assignments: { profile_id: string }[] | null;
    }>,
    "手配表",
  );
  const noticeRows = rows(
    noticesRes as Res<{ id: string; title: string; link_url: string | null; created_at: string }>,
    "お知らせ",
  );
  rows(qualsRes as Res<unknown>, "資格");
  rows(incidentsRes as Res<unknown>, "ヒヤリハット");
  const quests = rows(
    questsRes as Res<{ id: string; display_name: string; description: string | null; target_count: number; reward_xp: number }>,
    "クエスト",
  );
  rows(badgesRes as Res<unknown>, "バッジ");
  rows(myBadgesRes as Res<unknown>, "獲得バッジ");

  const nameOf = new Map(profiles.map((p) => [p.id, p.display_name]));
  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  const hoursOf = (r: { report3_rows: { hours: number }[] | null }) =>
    (r.report3_rows ?? []).reduce((sum, row) => sum + Number(row.hours), 0);

  /* ---------- 入力率(今日の日報を出した人数 ÷ 現場リーダー + 作業員) ---------- */
  const fieldMembers = new Set(profiles.filter((p) => p.role === "leader" || p.role === "worker").map((p) => p.id));
  const submittedOn = (date: string) =>
    new Set(reports.filter((r) => r.work_date === date && fieldMembers.has(r.user_id)).map((r) => r.user_id)).size;
  const submitted = submittedOn(today);
  const todayRate = ratePct(submitted, fieldMembers.size);
  const yesterdayRate = ratePct(submittedOn(yesterday), fieldMembers.size);

  /* ---------- 承認待ち ---------- */
  const approvalRows: ApprovalRow[] = pending.map((p) => ({
    id: p.id,
    applicant: nameOf.get(p.user_id) ?? "(不明)",
    projectName: (p.project_id && projectName.get(p.project_id)) || "(案件なし)",
    workDate: p.work_date,
    submittedAt: p.submitted_at,
    stale: daysBetween(todayInTokyo(new Date(p.submitted_at)), today) >= STALE_APPROVAL_DAYS,
  }));
  const approvalCount = pendingRes.error ? 0 : pendingRes.count ?? approvalRows.length;
  const staleCount = approvalRows.filter((r) => r.stale).length;

  /* ---------- 現場別の稼働 ---------- */
  const staffable = schedules.filter((s) => s.kind !== "off");
  const sites: SiteActivityRow[] = projects
    .filter((p) => p.status === "active")
    .map((p) => {
      const schedule = staffable.find((s) => s.project_id === p.id && s.work_date === today);
      const mine = reports.filter((r) => r.project_id === p.id);
      return {
        id: p.id,
        name: p.name,
        todaySchedule: schedule
          ? { assigned: (schedule.schedule_assignments ?? []).length, required: schedule.required_count }
          : null,
        todayReported: new Set(mine.filter((r) => r.work_date === today).map((r) => r.user_id)).size,
        monthHours: mine.filter((r) => r.work_date >= monthStart).reduce((sum, r) => sum + hoursOf(r), 0),
      };
    })
    // 今日動いている現場 → 今月の作業時間が多い現場 の順
    .sort(
      (a, b) =>
        Number(!!b.todaySchedule || b.todayReported > 0) - Number(!!a.todaySchedule || a.todayReported > 0) ||
        b.monthHours - a.monthHours,
    )
    .slice(0, SITE_ROWS);

  /* ---------- 売上・原価(見られる役割だけ) ---------- */
  let finance: DashboardFinance | null = null;
  let overdueCount = 0;
  if (canSeeFinance) {
    const unpaid = rows(
      unpaidRes as Res<{ id: string; status: string; due_date: string | null; total_cents: number }>,
      "未入金の請求",
    );
    const issued = rows(invoicesRes as Res<{ issue_date: string; subtotal_cents: number }>, "請求");
    const supplier = rows(supplierRes as Res<{ invoice_date: string; amount_yen: number }>, "外注・仕入");
    const receipts = rows(receiptsRes as Res<{ receipt_date: string; amount_yen: number }>, "経費");

    const rateOf = new Map(profiles.map((p) => [p.id, p.hourly_rate_cents ?? 0]));
    const revenue: MoneyEvent[] = issued.map((i) => ({ date: i.issue_date, yen: Number(i.subtotal_cents) / 100 }));
    const cost: MoneyEvent[] = [
      // 人件費(概算)= 日報の作業時間 × 各人の時給
      ...reports
        .filter((r) => r.work_date >= financeStart)
        .map((r) => ({ date: r.work_date, yen: (hoursOf(r) * (rateOf.get(r.user_id) ?? 0)) / 100 })),
      ...supplier.map((s) => ({ date: s.invoice_date, yen: Number(s.amount_yen) })),
      ...receipts.map((r) => ({ date: r.receipt_date, yen: Number(r.amount_yen) })),
    ];
    const monthly = buildMonthlyFinance(today, revenue, cost);
    overdueCount = unpaid.filter((u) => u.status === "overdue" || (u.due_date !== null && u.due_date < today)).length;
    finance = {
      unpaidYen: Math.round(unpaid.reduce((sum, u) => sum + Number(u.total_cents), 0) / 100),
      unpaidCount: unpaid.length,
      overdueCount,
      fiscalStart,
      fiscal: sumFinance(fiscalStart, revenue, cost),
      monthly,
      hasMonthlyData: monthly.some((m) => m.revenueYen !== 0 || m.costYen !== 0),
      membersWithoutRate: profiles.filter((p) => fieldMembers.has(p.id) && !(Number(p.hourly_rate_cents) > 0)).length,
    };
  }

  /* ---------- 今日のやること(実際に対応が要るものだけ。0 件のものは出さない) ---------- */
  const tasks: DashboardTask[] = [];
  const iReportToday = reports.some((r) => r.work_date === today && r.user_id === session.userId);
  if (fieldMembers.has(session.userId) && !iReportToday) {
    tasks.push({ key: "my-report", tag: "必須", label: "今日の日報を入力する", count: 1, unit: "件", href: "/sp/report3/new" });
  }
  if (isManager) {
    if (approvalCount > 0) {
      tasks.push({ key: "approvals", tag: "確認", label: "日報の承認待ちを確認する", count: approvalCount, unit: "件", href: "/pc/approvals" });
    }
    for (const [date, label] of [
      [today, "今日"],
      [tomorrow, "明日"],
    ] as const) {
      const missing = staffable
        .filter((s) => s.work_date === date)
        .reduce((sum, s) => sum + Math.max(0, s.required_count - (s.schedule_assignments ?? []).length), 0);
      if (missing > 0) {
        tasks.push({
          key: `shortage-${date}`,
          tag: date === today ? "必須" : "対応",
          label: `${label}の手配の不足を埋める`,
          count: missing,
          unit: "名",
          href: `/pc/schedules?view=day&week=${date}&day=${date}`,
        });
      }
    }
    const incidents = incidentsRes.error ? 0 : incidentsRes.count ?? 0;
    if (incidents > 0) {
      tasks.push({ key: "incidents", tag: "必須", label: "重大なヒヤリハットに対応する", count: incidents, unit: "件", href: "/pc/incidents" });
    }
    const quals = qualsRes.error ? 0 : qualsRes.count ?? 0;
    if (quals > 0) {
      tasks.push({
        key: "qualifications",
        tag: "対応",
        label: `資格の期限(${QUALIFICATION_WARN_DAYS}日以内)を確認する`,
        count: quals,
        unit: "件",
        href: "/pc/qualifications",
      });
    }
  }
  if (overdueCount > 0) {
    tasks.push({ key: "overdue", tag: "対応", label: "支払期限を過ぎた請求を確認する", count: overdueCount, unit: "件", href: "/pc/invoices" });
  }

  // すぐ対応するもの(必須)を上に。同じ種類の中では、作った順のまま
  const TAG_ORDER: Record<DashboardTask["tag"], number> = { 必須: 0, 確認: 1, 対応: 2 };
  tasks.sort((a, b) => TAG_ORDER[a.tag] - TAG_ORDER[b.tag]);

  return {
    today,
    input: {
      submitted,
      target: fieldMembers.size,
      ratePct: todayRate,
      deltaPt: todayRate !== null && yesterdayRate !== null ? todayRate - yesterdayRate : null,
    },
    approvals: { count: approvalCount, staleCount, rows: approvalRows.slice(0, APPROVAL_ROWS) },
    tasks,
    sites,
    finance,
    gamification: !FEATURES.quests
      ? null
      : {
      quests: quests.map((q) => ({
        id: q.id,
        name: q.display_name,
        description: q.description ?? "",
        targetCount: q.target_count,
        rewardXp: q.reward_xp,
      })),
      badgeTotal: badgesRes.error ? 0 : badgesRes.count ?? 0,
      badgeOwned: myBadgesRes.error ? 0 : myBadgesRes.count ?? 0,
    },
    notices: {
      unreadCount: noticesRes.error ? 0 : noticesRes.count ?? noticeRows.length,
      rows: noticeRows.map((n) => ({ id: n.id, title: n.title, createdAt: n.created_at, href: n.link_url })),
    },
    warnings,
  };
}

/** 未読の通知の件数(サイドバー・ベルの数字用)。失敗したら 0 */
export async function countUnreadNotifications(session: SessionContext): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", session.tenantId)
    .eq("user_id", session.userId)
    .is("read_at", null);
  if (error) {
    console.error(`[dashboard] 未読の通知: ${error.message}`);
    return 0;
  }
  return count ?? 0;
}
