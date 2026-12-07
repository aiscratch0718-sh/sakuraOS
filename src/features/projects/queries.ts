import "server-only";

/**
 * 案件一覧・案件詳細のための読み込み。
 *
 * - すべて tenant_id で絞る(RLS に加えて、問い合わせ側でも明示する)
 * - 金額(請求・外注・経費・人件費)は 事務 / 管理者 / system のときだけ読む
 * - 問い合わせは最大 5 本を並列(案件 + 人工 + 請求 + 外注 + 経費)。案件ごとに問い合わせを繰り返さない
 * - どれかの読み込みに失敗したら、0 として黙って続けず warnings で画面に知らせる
 *
 * 人工と人件費は project_cost_aggregates(集計表)から読む。
 * この表は、日報・日報の行・時給が変わるたびに、DB のトリガーが日報から数え直す(migration 0025)。
 * 差し戻された日報は数えない(施工中の予実と同じ数え方)。
 *
 * 既知の課題: 請求・外注・経費は「案件に紐づく全期間ぶん」を読んで足している。
 * 件数が数千を超えたら、DB 側で集計する(ビューか RPC)形に変える。
 */
import { createClient } from "@/lib/supabase/server";
import type { SessionContext } from "@/server/auth/session";
import { todayInTokyo } from "@/features/dashboard/metrics";
import { buildProjectRows, type ProjectBase, type ProjectFacts, type ProjectListRow } from "./metrics";

/** 一度に読む案件の上限。超えたら画面に知らせる */
const PROJECT_LIMIT = 1000;
const FACT_LIMIT = 5000;

export function canSeeProjectFinance(role: SessionContext["role"]): boolean {
  return role === "office" || role === "ceo" || role === "system";
}

export type ProjectListData = {
  today: string;
  rows: ProjectListRow[];
  canSeeFinance: boolean;
  warnings: string[];
};

type Res<T> = { data: T[] | null; error: { message: string } | null };

/**
 * 案件の一覧(projectId を渡すと、その 1 件だけ)。
 */
export async function loadProjectList(session: SessionContext, projectId?: string): Promise<ProjectListData> {
  const supabase = await createClient();
  const tenantId = session.tenantId;
  const canSeeFinance = canSeeProjectFinance(session.role);
  const today = todayInTokyo();
  const warnings: string[] = [];

  const rows = <T>(res: Res<T>, label: string, limit?: number): T[] => {
    if (res.error) {
      console.error(JSON.stringify({ event: "projects.load_failed", part: label, tenant_id: tenantId, message: res.error.message }));
      warnings.push(label);
      return [];
    }
    const data = res.data ?? [];
    if (limit && data.length >= limit) warnings.push(`${label}(件数が多く、一部だけ集計しています)`);
    return data;
  };

  const empty = Promise.resolve({ data: [], error: null });

  let projectsQuery = supabase
    .from("projects")
    .select(
      "id, code, name, status, started_at, ended_at, contract_amount_cents, updated_at, manager_id, site_name, site_address, estimate_due_date, planned_man_days, customers(name), manager:profiles!projects_manager_id_fkey(display_name)",
    )
    .eq("tenant_id", tenantId)
    .order("updated_at", { ascending: false })
    .limit(PROJECT_LIMIT);
  if (projectId) projectsQuery = projectsQuery.eq("id", projectId);

  let laborQuery = supabase
    .from("project_cost_aggregates")
    .select("project_id, total_hours, total_labor_cost_cents")
    .eq("tenant_id", tenantId)
    .limit(PROJECT_LIMIT);
  if (projectId) laborQuery = laborQuery.eq("project_id", projectId);

  let invoicesQuery = supabase
    .from("invoices")
    .select("project_id, subtotal_cents")
    .eq("tenant_id", tenantId)
    .in("status", ["issued", "paid", "overdue"])
    .not("project_id", "is", null)
    .limit(FACT_LIMIT);
  if (projectId) invoicesQuery = invoicesQuery.eq("project_id", projectId);

  let supplierQuery = supabase
    .from("supplier_invoices")
    .select("project_id, amount_yen")
    .eq("tenant_id", tenantId)
    .not("project_id", "is", null)
    .limit(FACT_LIMIT);
  if (projectId) supplierQuery = supplierQuery.eq("project_id", projectId);

  let receiptsQuery = supabase
    .from("receipts")
    .select("project_id, amount_yen")
    .eq("tenant_id", tenantId)
    .not("project_id", "is", null)
    .limit(FACT_LIMIT);
  if (projectId) receiptsQuery = receiptsQuery.eq("project_id", projectId);

  const [projectsRes, laborRes, invoicesRes, supplierRes, receiptsRes] = await Promise.all([
    projectsQuery,
    laborQuery,
    canSeeFinance ? invoicesQuery : empty,
    canSeeFinance ? supplierQuery : empty,
    canSeeFinance ? receiptsQuery : empty,
  ]);

  const projects = rows(
    projectsRes as unknown as Res<{
      id: string;
      code: string | null;
      name: string;
      status: string;
      started_at: string | null;
      ended_at: string | null;
      contract_amount_cents: number | null;
      updated_at: string;
      manager_id: string | null;
      site_name: string | null;
      site_address: string | null;
      estimate_due_date: string | null;
      planned_man_days: number | null;
      customers: { name: string } | { name: string }[] | null;
      manager: { display_name: string } | { display_name: string }[] | null;
    }>,
    "案件",
    projectId ? undefined : PROJECT_LIMIT,
  );
  const labor = rows(
    laborRes as Res<{ project_id: string; total_hours: number | null; total_labor_cost_cents: number | null }>,
    "日報の作業時間",
  );
  const invoices = rows(invoicesRes as Res<{ project_id: string; subtotal_cents: number }>, "請求", FACT_LIMIT);
  const supplier = rows(supplierRes as Res<{ project_id: string; amount_yen: number }>, "外注・仕入", FACT_LIMIT);
  const receipts = rows(receiptsRes as Res<{ project_id: string; amount_yen: number }>, "経費", FACT_LIMIT);

  const base: ProjectBase[] = projects.map((p) => {
    const customer = Array.isArray(p.customers) ? p.customers[0] : p.customers;
    const manager = Array.isArray(p.manager) ? p.manager[0] : p.manager;
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      status: p.status,
      customerName: customer?.name ?? null,
      startedAt: p.started_at,
      endedAt: p.ended_at,
      contractYen: p.contract_amount_cents === null ? null : Math.round(Number(p.contract_amount_cents) / 100),
      updatedAt: p.updated_at,
      managerId: p.manager_id,
      managerName: manager?.display_name ?? null,
      siteName: p.site_name,
      siteAddress: p.site_address,
      estimateDueDate: p.estimate_due_date,
      plannedManDays: p.planned_man_days === null ? null : Number(p.planned_man_days),
    };
  });

  const facts: ProjectFacts = {
    labor: labor.map((l) => ({
      projectId: l.project_id,
      hours: Number(l.total_hours ?? 0),
      laborYen: Number(l.total_labor_cost_cents ?? 0) / 100,
    })),
    revenue: invoices.map((i) => ({ projectId: i.project_id, yen: Number(i.subtotal_cents) / 100 })),
    supplier: supplier.map((s) => ({ projectId: s.project_id, yen: Number(s.amount_yen) })),
    expense: receipts.map((r) => ({ projectId: r.project_id, yen: Number(r.amount_yen) })),
  };

  return { today, rows: buildProjectRows(base, facts, today, canSeeFinance), canSeeFinance, warnings };
}
