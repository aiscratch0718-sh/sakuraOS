import "server-only";

/**
 * 追加工事・仕様変更の台帳のための読み込み。
 *
 * - tenant_id で絞る(読めるのは 事務 / 管理者 / system だけ。RLS でも同じ制限)
 * - 台帳の画面は 問い合わせ 2 本(案件・台帳 を並列)。予実の画面からは 1 本(台帳だけ)
 * - migration 0023 がまだ適用されていない環境では、画面にその旨を出せるように schemaMissing を返す
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import type { SessionContext } from "@/server/auth/session";
import { BUDGET_CATEGORIES, type BudgetCategory } from "@/features/project-budgets/calc";
import { AGREEMENT_STATUSES, CHANGE_KINDS, type AgreementStatus, type ChangeKind, type ChangeOrder } from "./calc";

export type ProjectChangeOrdersPage = {
  project: { id: string; name: string; customerName: string | null; contractYen: number | null };
  rows: ChangeOrder[];
  schemaMissing: boolean;
};

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const isMissingSchema = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42P01" || error.code === "PGRST205" || /does not exist|Could not find/.test(error.message ?? ""));
const isCategory = (v: unknown): v is BudgetCategory => (BUDGET_CATEGORIES as readonly string[]).includes(v as string);
const isKind = (v: unknown): v is ChangeKind => (CHANGE_KINDS as readonly string[]).includes(v as string);
const isStatus = (v: unknown): v is AgreementStatus => (AGREEMENT_STATUSES as readonly string[]).includes(v as string);

const COLUMNS = "id, seq, kind, title, category, occurred_on, cost_yen, billing_yen, agreement_status, note";
/** 1 案件の台帳で読む行の上限(これを超える案件は想定していない) */
const MAX_ROWS = 500;

type Row = Record<string, unknown>;
function toChangeOrder(r: Row): ChangeOrder {
  return {
    id: r.id as string,
    seq: Number(r.seq),
    kind: isKind(r.kind) ? r.kind : "additional",
    title: (r.title as string | null) ?? "",
    category: isCategory(r.category) ? r.category : "expense",
    occurredOn: (r.occurred_on as string | null) ?? "",
    costYen: Math.round(Number(r.cost_yen)),
    billingYen: r.billing_yen === null || r.billing_yen === undefined ? null : Math.round(Number(r.billing_yen)),
    status: isStatus(r.agreement_status) ? r.agreement_status : "pending",
    note: (r.note as string | null) ?? "",
  };
}

/**
 * 案件の台帳の行を読む(番号順)。予実の画面からも使う。
 * 表がまだ無い環境では null を返す(呼ぶ側で「未適用」として扱う)。
 */
export async function loadProjectChangeOrders(supabase: SupabaseClient, tenantId: string, projectId: string): Promise<ChangeOrder[] | null> {
  const res = await supabase
    .from("project_change_orders")
    .select(COLUMNS)
    .eq("project_id", projectId)
    .eq("tenant_id", tenantId)
    .order("seq", { ascending: true })
    .limit(MAX_ROWS);
  if (isMissingSchema(res.error)) return null;
  if (res.error) throw new Error(`追加工事の台帳の読み込みに失敗しました: ${res.error.message}`);
  return (res.data ?? []).map((r) => toChangeOrder(r as Row));
}

export async function loadProjectChangeOrdersPage(session: SessionContext, projectId: string): Promise<ProjectChangeOrdersPage | null> {
  const supabase = await createClient();
  const tenantId = session.tenantId;

  const [projectRes, rows] = await Promise.all([
    supabase.from("projects").select("id, name, contract_amount_cents, customers(name)").eq("id", projectId).eq("tenant_id", tenantId).maybeSingle(),
    loadProjectChangeOrders(supabase, tenantId, projectId),
  ]);
  if (projectRes.error) throw new Error(`案件の読み込みに失敗しました: ${projectRes.error.message}`);
  const p = projectRes.data;
  if (!p) return null;

  const customer = one(p.customers as { name: string } | { name: string }[] | null);
  return {
    project: {
      id: p.id as string,
      name: p.name as string,
      customerName: customer?.name ?? null,
      contractYen: p.contract_amount_cents === null ? null : Math.round(Number(p.contract_amount_cents) / 100),
    },
    rows: rows ?? [],
    schemaMissing: rows === null,
  };
}
