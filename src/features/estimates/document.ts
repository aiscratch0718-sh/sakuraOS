import "server-only";

/**
 * 見積書(紙の形)のための読み込み。画面の見積書と PDF の両方がこれを使い、内容をそろえる。
 *
 * - tenant_id で絞る
 * - 原価(estimate_item_costs)は withCosts のときだけ読む(社内用。事務 / 管理者 / system だけ。RLS でも同じ制限)
 * - 問い合わせは 4 本(見積 + 明細 + 印鑑の一覧 + 自社情報)を並列
 */
import { createClient } from "@/lib/supabase/server";
import { loadCompanyProfile } from "@/features/company-profile/queries";
import type { CompanyProfile } from "@/features/company-profile/schema";
import { ESTIMATE_STATUSES, type EstimateStatus } from "./status";

export type DocumentLine = {
  kind: string;
  name: string;
  spec: string;
  quantity: number;
  unit: string;
  unitPriceYen: number;
  amountYen: number;
  /** 社内用だけ。原価の行が無い明細(値引き・0018 より前の行)は null */
  costYen: number | null;
};

export type StampOption = {
  key: string;
  name: string;
  roleName: string;
  imagePath: string;
  isCompanyStamp: boolean;
};

export type EstimateDocument = {
  id: string;
  estimateNo: string | null;
  status: EstimateStatus;
  title: string;
  customerName: string;
  customerAddress: string;
  siteAddress: string;
  issueDate: string;
  expiryDate: string | null;
  workStart: string | null;
  workEnd: string | null;
  staffName: string | null;
  note: string;
  subtotalYen: number;
  taxRate: number;
  taxYen: number;
  totalYen: number;
  lines: DocumentLine[];
  /** 社内用だけ */
  costYen: number | null;
  stamps: Record<string, boolean>;
  printCompanyStamp: boolean;
  printStaffInfo: boolean;
  printCompanyContact: boolean;
  stampOptions: StampOption[];
  company: CompanyProfile;
  companyIsSet: boolean;
};

type CostEmbed = { unit_cost_yen: number };
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

export async function loadEstimateDocument(
  tenantId: string,
  estimateId: string,
  opts: { withCosts: boolean },
): Promise<EstimateDocument | null> {
  const supabase = await createClient();
  const itemColumns = opts.withCosts
    ? "kind, name, spec, quantity, unit, unit_price_cents, amount_cents, display_order, estimate_item_costs(unit_cost_yen)"
    : "kind, name, spec, quantity, unit, unit_price_cents, amount_cents, display_order";

  const [estRes, itemsRes, stampsRes, company] = await Promise.all([
    supabase
      .from("estimates")
      .select(
        "id, estimate_no, status, title, issue_date, expiry_date, site_address, work_start_date, work_end_date, note, subtotal_cents, tax_rate, tax_cents, total_cents, stamps, print_company_stamp, print_staff_info, print_company_contact, customers(name, address), staff:profiles!estimates_staff_id_fkey(display_name)",
      )
      .eq("id", estimateId)
      .eq("tenant_id", tenantId)
      .maybeSingle(),
    supabase.from("estimate_items").select(itemColumns).eq("estimate_id", estimateId).order("display_order"),
    supabase
      .from("approval_stamps")
      .select("stamp_key, display_name, role_name, image_path, is_company_stamp")
      .eq("is_active", true)
      .order("sort_order"),
    loadCompanyProfile(tenantId),
  ]);
  if (estRes.error) throw new Error(`見積の読み込みに失敗しました: ${estRes.error.message}`);
  if (itemsRes.error) throw new Error(`明細の読み込みに失敗しました: ${itemsRes.error.message}`);
  if (stampsRes.error) throw new Error(`印鑑の読み込みに失敗しました: ${stampsRes.error.message}`);
  const e = estRes.data;
  if (!e) return null;

  type ItemRow = {
    kind: string;
    name: string;
    spec: string | null;
    quantity: number;
    unit: string | null;
    unit_price_cents: number;
    amount_cents: number;
    estimate_item_costs?: CostEmbed | CostEmbed[] | null;
  };
  const lines: DocumentLine[] = ((itemsRes.data ?? []) as unknown as ItemRow[]).map((r) => {
    const cost = opts.withCosts ? one(r.estimate_item_costs) : null;
    const quantity = Number(r.quantity);
    return {
      kind: r.kind,
      name: r.name,
      spec: r.spec ?? "",
      quantity,
      unit: r.unit ?? "",
      unitPriceYen: Math.round(Number(r.unit_price_cents) / 100),
      amountYen: Math.round(Number(r.amount_cents) / 100),
      costYen: cost ? Math.round(Number(cost.unit_cost_yen) * quantity) : null,
    };
  });

  const customer = one(e.customers as { name: string; address: string | null } | { name: string; address: string | null }[] | null);
  const staff = one(e.staff as { display_name: string } | { display_name: string }[] | null);
  const status = (ESTIMATE_STATUSES as readonly string[]).includes(e.status as string) ? (e.status as EstimateStatus) : "draft";

  return {
    id: e.id as string,
    estimateNo: (e.estimate_no as string | null) ?? null,
    status,
    title: e.title as string,
    customerName: customer?.name ?? "—",
    customerAddress: customer?.address ?? "",
    siteAddress: (e.site_address as string | null) ?? "",
    issueDate: e.issue_date as string,
    expiryDate: (e.expiry_date as string | null) ?? null,
    workStart: (e.work_start_date as string | null) ?? null,
    workEnd: (e.work_end_date as string | null) ?? null,
    staffName: staff?.display_name ?? null,
    note: (e.note as string | null) ?? "",
    subtotalYen: Math.round(Number(e.subtotal_cents) / 100),
    taxRate: Number(e.tax_rate),
    taxYen: Math.round(Number(e.tax_cents) / 100),
    totalYen: Math.round(Number(e.total_cents) / 100),
    lines,
    costYen: opts.withCosts ? lines.reduce((s, l) => s + (l.costYen ?? 0), 0) : null,
    stamps: (e.stamps as Record<string, boolean> | null) ?? {},
    printCompanyStamp: (e.print_company_stamp as boolean | null) ?? true,
    printStaffInfo: (e.print_staff_info as boolean | null) ?? true,
    printCompanyContact: (e.print_company_contact as boolean | null) ?? true,
    stampOptions: (stampsRes.data ?? []).map((s) => ({
      key: s.stamp_key as string,
      name: s.display_name as string,
      roleName: s.role_name as string,
      imagePath: s.image_path as string,
      isCompanyStamp: s.is_company_stamp as boolean,
    })),
    company: company.profile,
    companyIsSet: company.isSet,
  };
}

/** 「2026年12月13日」。未入力は「　年　月　日」 */
export function jpLongDate(ymd: string | null | undefined): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return "　年　月　日";
  return `${Number(ymd.slice(0, 4))}年${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8, 10))}日`;
}

/** 工期の表示。どちらも未入力なら空 */
export function workPeriodText(start: string | null, end: string | null): string {
  if (!start && !end) return "";
  return `${jpLongDate(start)} 〜 ${jpLongDate(end)}`;
}
