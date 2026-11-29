import Link from "next/link";
import { Bell, CircleAlert } from "lucide-react";
import { requireSession } from "@/server/auth/session";
import { KpiCard } from "@/components/ui/KpiCard";
import { loadDashboard } from "@/features/dashboard/queries";
import { STALE_APPROVAL_DAYS, formatYen } from "@/features/dashboard/metrics";
import { ApprovalQueueTable } from "./_components/ApprovalQueueTable";
import { MiniDonut } from "./_components/MiniDonut";
import { NoticesPanel } from "./_components/NoticesPanel";
import { QuestBadgeSummary } from "./_components/QuestBadgeSummary";
import { QuickLinksFooter } from "./_components/QuickLinksFooter";
import { RevenueCostProfitChart } from "./_components/RevenueCostProfitChart";
import { RoleTabs } from "./_components/RoleTabs";
import { SiteActivityTable } from "./_components/SiteActivityTable";
import { TodaySitesList } from "./_components/TodaySitesList";
import { TodayTasksList } from "./_components/TodayTasksList";

export const dynamic = "force-dynamic";

/**
 * ホーム(ダッシュボード)。
 *
 * 表示する数字・一覧はすべて実データ(src/features/dashboard/queries.ts)。
 * データが無いときは 0 件・「—」・「まだありません」をそのまま出し、見本の数字では埋めない
 * (2026-11-29。それまでは未請求額・利益率・一覧などが固定の見本の値だった)。
 *
 * 役割による出し分け:
 *  - 未入金・利益率・売上のグラフ: 事務 / 管理者 / system だけ(データも読み込まない)
 *  - 現場別の稼働・本日の稼働現場: 現場リーダー以上
 */
export default async function PcHomePage() {
  const session = await requireSession();
  const data = await loadDashboard(session);

  const role = session.role;
  const isManager = role === "leader" || role === "office" || role === "ceo" || role === "system";
  const { input, approvals, finance } = data;
  const fiscalStartLabel = finance
    ? `${Number(finance.fiscalStart.slice(0, 4))}年${Number(finance.fiscalStart.slice(5, 7))}月〜`
    : "";

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-slate-50">
      <header className="dashboard-home-header sticky top-0 z-20 flex min-h-[52px] items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-6 backdrop-blur">
        <div className="min-w-0 shrink">
          <h1 className="text-[20px] font-black leading-tight tracking-normal text-slate-950">ホーム</h1>
          <p className="mt-0.5 text-[12px] text-slate-600">
            {Number(data.today.slice(5, 7))}月{Number(data.today.slice(8))}日の状況です。
          </p>
        </div>
        <div className="flex items-center gap-3">
          <RoleTabs role={role} />
          <Link
            href="/pc/notifications"
            aria-label={data.notices.unreadCount > 0 ? `通知(未読 ${data.notices.unreadCount}件)` : "通知(未読なし)"}
            className="relative flex h-10 w-10 items-center justify-center rounded-full text-slate-900 transition-colors hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <Bell className="h-5 w-5" aria-hidden />
            {data.notices.unreadCount > 0 && (
              <span className="absolute -right-0.5 top-0 rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                {data.notices.unreadCount > 99 ? "99+" : data.notices.unreadCount}
              </span>
            )}
          </Link>
        </div>
      </header>

      <main className="dashboard-home-main flex flex-1 flex-col px-6 py-2">
        {data.warnings.length > 0 && (
          <div
            role="alert"
            className="mb-2 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900"
          >
            <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            <span>
              一部のデータを読み込めませんでした({data.warnings.join("、")})。該当する欄は実際より少なく表示されている可能性があります。画面を読み込み直してください。
            </span>
          </div>
        )}

        {finance && finance.membersWithoutRate > 0 && (
          <p
            role="note"
            className="mb-2 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900"
          >
            <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            <span>
              時給が未設定のメンバーが {finance.membersWithoutRate}名います。この方々の作業時間は人件費に入っていないため、原価は実際より少なく、利益率は高く表示されています。
              <Link href="/pc/users" className="ml-1 font-bold underline">
                メンバーの設定へ
              </Link>
            </span>
          </p>
        )}

        <section
          aria-label="主要な数字"
          className={`dashboard-kpi-grid mb-1.5 grid grid-cols-1 gap-3 md:grid-cols-2 ${finance ? "lg:grid-cols-4" : ""}`}
        >
          <KpiCard
            accent="blue"
            label="本日の日報の入力率"
            value={input.ratePct ?? "—"}
            unit={input.ratePct === null ? undefined : "%"}
            subText={
              input.target > 0 ? `入力済 ${input.submitted}名 / 対象 ${input.target}名` : "対象のメンバー(現場リーダー・作業員)がいません"
            }
            trend={
              input.deltaPt === null
                ? undefined
                : {
                    dir: input.deltaPt > 0 ? "up" : input.deltaPt < 0 ? "down" : "flat",
                    value: `${input.deltaPt > 0 ? "+" : ""}${input.deltaPt}pt`,
                    comparison: "前日比",
                  }
            }
            href="/pc/reports"
            hrefLabel="日報一覧へ"
          >
            {input.ratePct !== null && (
              <MiniDonut value={input.ratePct} size={48} stroke={5} color="#2568c8" trackColor="#dbeafe" />
            )}
          </KpiCard>

          <KpiCard
            accent="p1"
            label="日報の承認待ち"
            value={approvals.count}
            unit="件"
            subText={
              approvals.count === 0
                ? "承認待ちはありません"
                : `うち ${STALE_APPROVAL_DAYS}日以上たっているもの ${approvals.staleCount}件`
            }
            href="/pc/approvals"
            hrefLabel="一覧へ"
          />

          {finance && (
            <>
              <KpiCard
                accent="p4"
                label="未入金(発行済みの請求)"
                value={formatYen(finance.unpaidYen)}
                subText={
                  finance.unpaidCount === 0
                    ? "未入金の請求はありません"
                    : `${finance.unpaidCount}件(うち期限超過 ${finance.overdueCount}件)・税込`
                }
                href="/pc/invoices"
                hrefLabel="請求一覧へ"
              />

              <KpiCard
                accent="p3"
                label={`利益率(今期 ${fiscalStartLabel}・概算)`}
                value={finance.fiscal.profitRatePct === null ? "—" : finance.fiscal.profitRatePct.toFixed(1)}
                unit={finance.fiscal.profitRatePct === null ? undefined : "%"}
                subText={
                  finance.fiscal.profitRatePct === null
                    ? "今期に発行した請求がまだありません"
                    : `利益 ${formatYen(finance.fiscal.profitYen)} / 売上 ${formatYen(finance.fiscal.revenueYen)}(税抜)`
                }
                href="/pc/cost"
                hrefLabel="原価管理へ"
              />
            </>
          )}
        </section>

        <section aria-label="今日の業務と状況" className="dashboard-panel-grid mb-1.5 grid grid-cols-12 gap-2">
          {/* 左列: 今日のやること + 現場別の稼働 */}
          <div className="col-span-12 flex flex-col gap-2 lg:col-span-3">
            <div className="h-[180px] min-h-0">
              <PanelCard title="今日のやること">
                <TodayTasksList tasks={data.tasks} />
              </PanelCard>
            </div>
            {isManager && (
              <div className="h-[260px] min-h-0">
                <PanelCard title="現場別の稼働" href="/pc/projects" hrefLabel="案件一覧へ">
                  <SiteActivityTable rows={data.sites} />
                </PanelCard>
              </div>
            )}
          </div>

          {/* 中央列: 承認待ち一覧 + クエスト・バッジ */}
          <div className="col-span-12 flex flex-col gap-2 lg:col-span-5">
            {isManager && (
              // クエスト・バッジの欄が無いとき(機能を無効にしているとき)は、承認待ちを縦いっぱいに使う
              <div className={`${data.gamification ? "h-[180px]" : "h-[448px]"} min-h-0`}>
                <PanelCard title="承認待ちの日報(古い順)" href="/pc/approvals" hrefLabel="すべて見る">
                  <ApprovalQueueTable rows={approvals.rows.slice(0, data.gamification ? 5 : 12)} total={approvals.count} />
                </PanelCard>
              </div>
            )}
            {data.gamification && (
              <div className="h-[260px] min-h-0">
                <PanelCard title="クエスト・バッジ">
                  <QuestBadgeSummary
                    quests={data.gamification.quests}
                    badgeOwned={data.gamification.badgeOwned}
                    badgeTotal={data.gamification.badgeTotal}
                  />
                </PanelCard>
              </div>
            )}
          </div>

          {/* 右列: 本日の稼働現場 + 売上・原価・利益 */}
          <div className="col-span-12 flex flex-col gap-2 lg:col-span-4">
            {isManager && (
              <div className="h-[200px] min-h-0">
                <PanelCard title="本日の稼働現場" href="/pc/schedules" hrefLabel="手配表へ">
                  <TodaySitesList rows={data.sites} />
                </PanelCard>
              </div>
            )}
            {finance && (
              <div className="h-[240px] min-h-0">
                <PanelCard title="売上・原価・利益(直近6か月・概算)" href="/pc/cost" hrefLabel="原価管理へ">
                  <RevenueCostProfitChart data={finance.monthly} hasData={finance.hasMonthlyData} />
                </PanelCard>
              </div>
            )}
          </div>
        </section>

        <section
          aria-label="お知らせとよく使うリンク"
          className="dashboard-bottom-grid grid flex-1 auto-rows-fr grid-cols-12 gap-2"
        >
          <div className="col-span-12 h-full min-h-0 lg:col-span-5">
            <PanelCard title="未読のお知らせ" compact>
              <NoticesPanel notices={data.notices.rows} unreadCount={data.notices.unreadCount} />
            </PanelCard>
          </div>
          <div className="col-span-12 h-full min-h-0 lg:col-span-7">
            <PanelCard title="よく使うリンク" compact>
              <QuickLinksFooter />
            </PanelCard>
          </div>
        </section>
      </main>
    </div>
  );
}

function PanelCard({
  title,
  href,
  hrefLabel,
  compact,
  children,
}: {
  title: string;
  href?: string;
  hrefLabel?: string;
  compact?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={`dashboard-panel ${compact ? "dashboard-panel-compact min-h-[64px]" : "min-h-0"} flex h-full flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
    >
      <header className="dashboard-panel-header flex min-h-[28px] items-center justify-between border-b border-slate-200 px-3">
        <h2 className="text-[12px] font-black tracking-normal text-slate-950">{title}</h2>
        {href && (
          <Link href={href} className="flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:text-blue-800">
            {hrefLabel ?? "すべて見る"}
            <span aria-hidden>›</span>
          </Link>
        )}
      </header>
      <div className="dashboard-panel-body flex-1 overflow-hidden p-2 text-[11px]">{children}</div>
    </section>
  );
}
