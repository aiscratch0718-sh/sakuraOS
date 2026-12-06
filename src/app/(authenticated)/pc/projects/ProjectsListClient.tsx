"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Briefcase, CheckCircle2, CircleAlert, FileText, Plus, Search, Wallet } from "lucide-react";
import { MetricCard, PageHeader } from "@/components/ui";
import { setProjectStatus } from "@/features/projects/actions";
import {
  PROJECT_STATUSES,
  PROJECT_STATUS_LABEL,
  summarizeProjects,
  type ProjectListRow,
  type ProjectStatus,
} from "@/features/projects/metrics";

type ViewMode = "detail" | "simple";
type StatusFilter = "open" | "all" | ProjectStatus;
type SortKey = "updatedAt" | "name" | "endedAt" | "contractYen" | "profitYen";

const PAGE_SIZES = [20, 50, 100] as const;

const yen = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `¥${n.toLocaleString("ja-JP")}`);
const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n.toFixed(1)}%`);
const ymd = (d: string | null) => (d ? d.replaceAll("-", "/") : "—");
const dateTime = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const STATUS_STYLE: Record<ProjectStatus, string> = {
  estimate: "border-amber-300 bg-amber-50 text-amber-900",
  active: "border-blue-300 bg-blue-50 text-blue-800",
  completed: "border-emerald-300 bg-emerald-50 text-emerald-800",
  archived: "border-slate-300 bg-slate-100 text-slate-600",
};

export function ProjectsListClient({
  rows,
  canEdit,
  canSeeFinance,
  warnings,
}: {
  rows: ProjectListRow[];
  canEdit: boolean;
  canSeeFinance: boolean;
  warnings: string[];
}) {
  const router = useRouter();
  const [view, setView] = useState<ViewMode>(canSeeFinance ? "detail" : "simple");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("open");
  const [managerFilter, setManagerFilter] = useState<string>("all");
  const [sortKey, setSortKey] = useState<SortKey>("updatedAt");
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [page, setPage] = useState(1);

  // ステータス変更: 押した直後に画面へ反映し、保存に失敗したら元に戻して知らせる
  const [pendingStatus, setPendingStatus] = useState<Record<string, ProjectStatus>>({});
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const shown = useMemo(() => rows.map((r) => (pendingStatus[r.id] ? { ...r, status: pendingStatus[r.id]! } : r)), [rows, pendingStatus]);
  const summary = useMemo(() => summarizeProjects(shown), [shown]);
  // 絞り込みに出す責任者(いずれかの案件の責任者になっている人だけ)
  const managers = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rows) if (r.managerId && r.managerName) map.set(r.managerId, r.managerName);
    return [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "ja"));
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = shown.filter((r) => {
      if (statusFilter === "open" && r.status === "archived") return false;
      if (statusFilter !== "open" && statusFilter !== "all" && r.status !== statusFilter) return false;
      if (managerFilter === "none" && r.managerId) return false;
      if (managerFilter !== "all" && managerFilter !== "none" && r.managerId !== managerFilter) return false;
      if (!q) return true;
      return [r.name, r.customerName ?? "", r.code ?? "", r.siteName ?? "", r.managerName ?? ""].some((s) => s.toLowerCase().includes(q));
    });
    const value = (r: ProjectListRow): string | number => {
      switch (sortKey) {
        case "name":
          return r.name;
        case "endedAt":
          return r.endedAt ?? "9999-12-31";
        case "contractYen":
          return -(r.contractYen ?? -1);
        case "profitYen":
          return -(r.finance?.profitYen ?? Number.NEGATIVE_INFINITY);
        default:
          return r.updatedAt;
      }
    };
    return [...list].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      if (sortKey === "updatedAt") return va < vb ? 1 : va > vb ? -1 : 0; // 新しい順
      if (typeof va === "string" && typeof vb === "string") return va.localeCompare(vb, "ja");
      return va < vb ? -1 : va > vb ? 1 : 0;
    });
  }, [shown, search, statusFilter, managerFilter, sortKey]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  function changeStatus(row: ProjectListRow, next: ProjectStatus) {
    if (next === row.status) return;
    setError(null);
    setPendingStatus((p) => ({ ...p, [row.id]: next }));
    startTransition(async () => {
      const res = await setProjectStatus({ projectId: row.id, status: next });
      if (!res.ok) {
        setError(`「${row.name}」: ${res.error}`);
      } else {
        router.refresh();
      }
      setPendingStatus((p) => {
        const rest = { ...p };
        delete rest[row.id];
        return rest;
      });
    });
  }

  const showFinance = canSeeFinance && view === "detail";
  const colCount = showFinance ? 17 : 7;

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-slate-50">
      <main className="flex flex-1 flex-col gap-3 px-4 py-3">
        <PageHeader
          breadcrumbs={[{ label: "ホーム", href: "/pc/home" }, { label: "案件一覧" }]}
          icon={Briefcase}
          title="案件一覧"
          subtitle="案件ごとの状況と、日報・請求・外注・経費から集計した数字を確認できます。"
          actions={
            canEdit && (
              <Link
                href="/pc/projects/new"
                className="flex items-center gap-1 rounded-md bg-blue-700 px-3 py-1.5 text-[12px] font-bold text-white shadow-sm hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
              >
                <Plus className="h-4 w-4" aria-hidden />
                新規案件追加
              </Link>
            )
          }
        />

        {warnings.length > 0 && (
          <p role="alert" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
            <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            <span>
              一部のデータを読み込めませんでした({warnings.join("、")})。該当する数字は実際より少なく表示されている可能性があります。画面を読み込み直してください。
            </span>
          </p>
        )}
        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-[12px] font-bold text-rose-800">
            <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            <span>{error}</span>
          </p>
        )}

        <div className={`grid grid-cols-1 gap-3 md:grid-cols-2 ${canSeeFinance ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
          <MetricCard
            icon={FileText}
            accent="border-l-amber-500"
            iconColor="text-amber-600"
            label="見積"
            value={`${summary.estimateCount} 件`}
            subText={summary.estimateOverdueCount > 0 ? `見積期限を過ぎたもの ${summary.estimateOverdueCount} 件` : "期限を過ぎたものはありません"}
          />
          <MetricCard
            icon={Briefcase}
            accent="border-l-blue-500"
            iconColor="text-blue-600"
            label="受注・工事中"
            value={`${summary.activeCount} 件`}
            subText={rows.length === 0 ? "まだ案件がありません" : `全 ${rows.length} 件中`}
          />
          {canSeeFinance && (
            <MetricCard
              icon={Wallet}
              accent="border-l-violet-500"
              iconColor="text-violet-600"
              label="工事中の請負金額(税抜)"
              value={yen(summary.activeContractYen)}
              subText={summary.activeWithoutContract > 0 ? `請負金額が未入力 ${summary.activeWithoutContract} 件` : "すべて入力済み"}
            />
          )}
          <MetricCard
            icon={AlertTriangle}
            accent="border-l-rose-500"
            iconColor="text-rose-600"
            label="終了予定日を過ぎた工事中"
            value={`${summary.overdueCount} 件`}
            subText={summary.overdueCount > 0 ? "完工にするか、終了予定日を見直してください" : "ありません"}
          />
          <MetricCard
            icon={CheckCircle2}
            accent="border-l-emerald-500"
            iconColor="text-emerald-600"
            label="完工"
            value={`${summary.completedCount} 件`}
            subText="累計"
          />
        </div>

        <section className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          {canSeeFinance && (
            <div role="tablist" aria-label="表示の切り替え" className="flex overflow-hidden rounded-md border border-slate-300">
              {(
                [
                  ["detail", "詳細"],
                  ["simple", "簡易"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={view === key}
                  onClick={() => setView(key)}
                  className={`px-3 py-1 text-[12px] font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
                    view === key ? "bg-blue-700 text-white" : "bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              aria-label="案件名・元請け・現場名・責任者・コードで検索"
              placeholder="案件名 / 元請け / 現場名 / 責任者 / コード"
              className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-7 pr-2 text-[12px] focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <FilterSelect
            label="ステータス"
            value={statusFilter}
            onChange={(v) => {
              setStatusFilter(v as StatusFilter);
              setPage(1);
            }}
            options={[
              { value: "open", label: "保管以外" },
              ...PROJECT_STATUSES.map((s) => ({ value: s, label: PROJECT_STATUS_LABEL[s] })),
              { value: "all", label: "すべて" },
            ]}
          />
          <FilterSelect
            label="案件責任者"
            value={managerFilter}
            onChange={(v) => {
              setManagerFilter(v);
              setPage(1);
            }}
            options={[
              { value: "all", label: "すべて" },
              ...managers.map((m) => ({ value: m.id, label: m.name })),
              { value: "none", label: "未設定" },
            ]}
          />
          <FilterSelect
            label="並び替え"
            value={sortKey}
            onChange={(v) => setSortKey(v as SortKey)}
            options={[
              { value: "updatedAt", label: "更新が新しい順" },
              { value: "name", label: "案件名 あ→ん" },
              { value: "endedAt", label: "終了予定が近い順" },
              ...(canSeeFinance
                ? [
                    { value: "contractYen", label: "請負金額が高い順" },
                    { value: "profitYen", label: "粗利が高い順" },
                  ]
                : []),
            ]}
          />
          <FilterSelect
            label="表示数"
            value={String(pageSize)}
            onChange={(v) => {
              setPageSize(Number(v));
              setPage(1);
            }}
            options={PAGE_SIZES.map((n) => ({ value: String(n), label: `${n} 件` }))}
          />
        </section>

        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <caption className="sr-only">案件一覧({showFinance ? "詳細" : "簡易"})</caption>
              <thead className="bg-slate-50 text-[11px] text-slate-600">
                <tr>
                  <Th>ステータス</Th>
                  <Th className="min-w-[200px]">案件名</Th>
                  <Th>案件責任者</Th>
                  <Th>元請け</Th>
                  <Th>工期</Th>
                  {showFinance && (
                    <>
                      <Th>見積期限</Th>
                      <Th right>想定人工</Th>
                    </>
                  )}
                  <Th right>実際人工</Th>
                  {showFinance && <Th right>人工進捗</Th>}
                  {showFinance && (
                    <>
                      <Th right>請負金額</Th>
                      <Th right>売上</Th>
                      <Th right>原価合計</Th>
                      <Th right>粗利</Th>
                      <Th right>粗利率</Th>
                      <Th right>概算労務費</Th>
                      <Th right>外注・仕入</Th>
                      <Th right>経費</Th>
                    </>
                  )}
                  {!showFinance && <Th>更新日時</Th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageRows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-2 py-1.5">
                      {canEdit ? (
                        <select
                          value={r.status}
                          onChange={(e) => changeStatus(r, e.target.value as ProjectStatus)}
                          disabled={!!pendingStatus[r.id]}
                          aria-label={`「${r.name}」のステータス`}
                          className={`rounded-md border px-1.5 py-1 text-[11px] font-bold focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:opacity-60 ${STATUS_STYLE[r.status]}`}
                        >
                          {PROJECT_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {PROJECT_STATUS_LABEL[s]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className={`inline-block rounded-md border px-1.5 py-0.5 text-[11px] font-bold ${STATUS_STYLE[r.status]}`}>
                          {PROJECT_STATUS_LABEL[r.status]}
                        </span>
                      )}
                    </td>
                    <td className="max-w-[280px] px-2 py-1.5">
                      {canEdit ? (
                        <Link href={`/pc/projects/${r.id}`} className="font-bold text-blue-800 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                          {r.name}
                        </Link>
                      ) : (
                        <span className="font-bold text-slate-900">{r.name}</span>
                      )}
                      {r.code && <span className="ml-1.5 font-mono text-[10px] text-slate-500">{r.code}</span>}
                    </td>
                    <td className="max-w-[120px] truncate px-2 py-1.5 text-slate-700">{r.managerName ?? "—"}</td>
                    <td className="max-w-[180px] truncate px-2 py-1.5 text-slate-700">{r.customerName ?? "—"}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-slate-700">
                      {r.startedAt || r.endedAt ? `${ymd(r.startedAt)} 〜 ${ymd(r.endedAt)}` : "—"}
                      {r.overdue && (
                        <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-rose-100 px-1 py-0.5 text-[10px] font-bold text-rose-800">
                          <AlertTriangle className="h-3 w-3" aria-hidden />
                          予定超過
                        </span>
                      )}
                    </td>
                    {showFinance && (
                      <>
                        <td className="whitespace-nowrap px-2 py-1.5 text-slate-700">
                          {ymd(r.estimateDueDate)}
                          {r.estimateOverdue && (
                            <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-rose-100 px-1 py-0.5 text-[10px] font-bold text-rose-800">
                              <AlertTriangle className="h-3 w-3" aria-hidden />
                              期限超過
                            </span>
                          )}
                        </td>
                        <Td right>{r.plannedManDays === null ? "—" : r.plannedManDays.toFixed(1)}</Td>
                      </>
                    )}
                    <Td right title={`${r.hours.toFixed(1)} 時間`}>
                      {r.manDays.toFixed(1)}
                    </Td>
                    {showFinance && (
                      <Td
                        right
                        className={
                          r.manDayProgressPct !== null && r.manDayProgressPct > 100 ? "font-bold text-rose-700" : "text-slate-800"
                        }
                        title={r.manDayProgressPct !== null && r.manDayProgressPct > 100 ? "想定人工を超えています" : undefined}
                      >
                        {r.manDayProgressPct === null ? "—" : `${r.manDayProgressPct}%`}
                        {r.manDayProgressPct !== null && r.manDayProgressPct > 100 && <span className="sr-only">(想定人工を超えています)</span>}
                      </Td>
                    )}
                    {showFinance && r.finance && (
                      <>
                        <Td right>{yen(r.contractYen)}</Td>
                        <Td right>{yen(r.finance.revenueYen)}</Td>
                        <Td right title={r.finance.costToContractPct === null ? undefined : `請負金額の ${pct(r.finance.costToContractPct)}`}>
                          {yen(r.finance.costYen)}
                        </Td>
                        <Td right className={r.finance.profitYen < 0 ? "font-bold text-rose-700" : "font-bold text-slate-900"}>
                          {yen(r.finance.profitYen)}
                        </Td>
                        <Td right>{pct(r.finance.profitRatePct)}</Td>
                        <Td right>{yen(r.finance.laborYen)}</Td>
                        <Td right>{yen(r.finance.supplierYen)}</Td>
                        <Td right>{yen(r.finance.expenseYen)}</Td>
                      </>
                    )}
                    {!showFinance && <td className="whitespace-nowrap px-2 py-1.5 text-slate-600">{dateTime.format(new Date(r.updatedAt))}</td>}
                  </tr>
                ))}
                {pageRows.length === 0 && (
                  <tr>
                    <td colSpan={colCount} className="px-2 py-10 text-center text-[12px] text-slate-500">
                      {rows.length === 0
                        ? canEdit
                          ? "まだ案件がありません。右上の「新規案件追加」から登録してください。"
                          : "まだ案件がありません。"
                        : "条件に合う案件がありません。検索やステータスの条件を変えてください。"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 text-[11px] text-slate-600">
            <span aria-live="polite">
              {filtered.length === 0
                ? "0 件"
                : `${(currentPage - 1) * pageSize + 1}〜${Math.min(currentPage * pageSize, filtered.length)} 件 / 全 ${filtered.length} 件`}
            </span>
            {showFinance && (
              <span className="text-slate-500">
                売上 = 発行済みの請求(税抜)/ 原価 = 概算労務費(日報の時間 × 時給)+ 外注・仕入 + 経費 / 人工 = 日報の時間 ÷ 8 / 人工進捗 = 実際人工 ÷ 想定人工
              </span>
            )}
            <nav aria-label="ページの移動" className="flex items-center gap-1">
              <PageButton disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>
                前へ
              </PageButton>
              <span className="px-1 tabular-nums">
                {currentPage} / {pageCount}
              </span>
              <PageButton disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>
                次へ
              </PageButton>
            </nav>
          </footer>
        </section>
      </main>
    </div>
  );
}

function Th({ children, right, className }: { children: React.ReactNode; right?: boolean; className?: string }) {
  return (
    <th scope="col" className={`whitespace-nowrap px-2 py-2 font-bold ${right ? "text-right" : "text-left"} ${className ?? ""}`}>
      {children}
    </th>
  );
}

function Td({ children, right, title, className }: { children: React.ReactNode; right?: boolean; title?: string; className?: string }) {
  return (
    <td title={title} className={`whitespace-nowrap px-2 py-1.5 tabular-nums ${right ? "text-right" : ""} ${className ?? "text-slate-800"}`}>
      {children}
    </td>
  );
}

function PageButton({ children, disabled, onClick }: { children: React.ReactNode; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="rounded-md border border-slate-300 bg-white px-2 py-1 font-bold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function FilterSelect({
  value,
  onChange,
  label,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="flex items-center gap-1 text-[11px] text-slate-600">
      <span>{label}:</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
