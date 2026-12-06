"use server";

/**
 * 見積の保存(Server Action)。
 *
 * - 保存できるのは 事務 / 管理者 / system だけ(DB の関数と RLS でも同じ制限)
 * - 画面から届いた内容は zod で検証し、見積単価はここで原価と上乗せ率から計算し直す
 *   (画面が計算した単価・金額・合計は受け取らない)
 * - 見積書・明細・原価・監査ログは、DB の関数 save_estimate が 1 トランザクションで保存する
 *   (途中で失敗したら全部取り消される)
 * - 見積の ID は画面を開いたときに決めてあるので、保存を 2 回押しても見積は 1 件のまま
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/server/auth/session";
import { MAX_LINES, calcEstimate, toItemPayloads, type EstimateDraft } from "./calc";
import { canUseEstimates } from "./queries";
import { ESTIMATE_STATUSES } from "./status";

export type SaveEstimateResult =
  | { ok: true; estimateId: string; estimateNo: string | null; totalYen: number; created: boolean }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optionalDate = z.union([dateString, z.literal("")]);
const optionalUuid = z.union([z.string().uuid(), z.literal("")]);
const cost = z.number().finite().min(0).max(9_999_999_999);
const qty = z.number().finite().positive("数量は 0 より大きい数字を入れてください。").max(1_000_000);
const markup = z.number().finite().min(-100).max(1000);

const MaterialSchema = z.object({
  key: z.string().max(80),
  costItemId: z.string().uuid().nullable(),
  code: z.string().trim().max(80),
  name: z.string().trim().min(1, "材料を選ぶか、品名を入れてください。").max(120),
  spec: z.string().trim().max(120),
  unit: z.string().trim().max(20),
  unitCostYen: cost,
  qty,
  markupPct: markup,
});

const LaborSchema = z.object({
  key: z.string().max(80),
  name: z.string().trim().min(1, "職種を入れてください。").max(120),
  unitCostYen: cost,
  qty,
  markupPct: markup,
});

const SaveSchema = z
  .object({
    id: z.string().uuid(),
    status: z.enum(ESTIMATE_STATUSES),
    customerId: z.string().uuid("お客様を選んでください。"),
    projectId: optionalUuid,
    title: z.string().trim().min(1, "工事名を入れてください。").max(120),
    staffId: optionalUuid,
    siteAddress: z.string().trim().max(200),
    issueDate: dateString,
    expiryDate: optionalDate,
    workStart: optionalDate,
    workEnd: optionalDate,
    note: z.string().trim().max(2000),
    taxRate: z.number().min(0).max(1),
    targetMarginPct: z.number().min(0).max(90),
    materials: z.array(MaterialSchema).max(MAX_LINES),
    labor: z.array(LaborSchema).max(MAX_LINES),
    siteCostPerDayYen: cost,
    siteMarkupPct: markup,
    discountYen: z.number().finite().min(0).max(9_999_999_999),
  })
  .superRefine((v, ctx) => {
    if (v.materials.length + v.labor.length === 0) {
      ctx.addIssue({ code: "custom", path: ["materials"], message: "材料か人工を 1 行以上入れてください。" });
    }
    if (v.workStart && v.workEnd && v.workStart > v.workEnd) {
      ctx.addIssue({ code: "custom", path: ["workEnd"], message: "完工予定は、着工予定より後の日にしてください。" });
    }
    if (v.expiryDate && v.expiryDate < v.issueDate) {
      ctx.addIssue({ code: "custom", path: ["expiryDate"], message: "有効期限は、発行日より後の日にしてください。" });
    }
  });

const ResultSchema = z.object({
  estimate_id: z.string(),
  estimate_no: z.string().nullable(),
  total_yen: z.number(),
  created: z.boolean(),
});

/** DB の関数が返すエラーのうち、利用者に伝えてよいもの(関数の中で自分で出しているメッセージ) */
const KNOWN_DB_ERRORS = ["22023", "23503", "42501"];

export async function saveEstimate(input: unknown): Promise<SaveEstimateResult> {
  const session = await requireSession();
  if (!canUseEstimates(session.role)) return { ok: false, error: "見積を保存する権限がありません。" };

  const parsed = SaveSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".");
      if (!(key in fieldErrors)) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "入力に直すところがあります。赤い表示のある欄を確認してください。", fieldErrors };
  }
  const v = parsed.data;

  const draft: EstimateDraft = {
    materials: v.materials,
    labor: v.labor,
    site: { costPerDayYen: v.siteCostPerDayYen, markupPct: v.siteMarkupPct },
    discountYen: v.discountYen,
    workStart: v.workStart,
    workEnd: v.workEnd,
    taxRate: v.taxRate,
    targetMarginPct: v.targetMarginPct,
  };
  const totals = calcEstimate(draft);
  if (totals.saleYen < 0) {
    return { ok: false, error: "値引きが見積金額を超えています。", fieldErrors: { discountYen: "値引きが見積金額を超えています。" } };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_estimate", {
    p_estimate_id: v.id,
    p_header: {
      customer_id: v.customerId,
      project_id: v.projectId,
      title: v.title,
      status: v.status,
      issue_date: v.issueDate,
      expiry_date: v.expiryDate,
      tax_rate: v.taxRate,
      note: v.note,
      site_address: v.siteAddress,
      staff_id: v.staffId,
      work_start_date: v.workStart,
      work_end_date: v.workEnd,
      target_margin_pct: v.targetMarginPct,
    },
    p_items: toItemPayloads(draft),
  });
  if (error) {
    console.error(
      JSON.stringify({ event: "estimate.save_failed", tenant_id: session.tenantId, user_id: session.userId, estimate_id: v.id, code: error.code, message: error.message }),
    );
    return {
      ok: false,
      error: KNOWN_DB_ERRORS.includes(error.code ?? "")
        ? `${error.message}。何も保存されていません。`
        : "見積を保存できませんでした。何も保存されていません。もう一度お試しください。",
    };
  }

  revalidatePath("/pc/estimates");
  revalidatePath(`/pc/estimates/${v.id}`);
  const result = ResultSchema.safeParse(data);
  if (!result.success) return { ok: true, estimateId: v.id, estimateNo: null, totalYen: totals.totalYen, created: false };
  return { ok: true, estimateId: v.id, estimateNo: result.data.estimate_no, totalYen: result.data.total_yen, created: result.data.created };
}

// =========================================================================
// 見積書の印鑑・印字の設定
// =========================================================================

const PrintSettingsSchema = z.object({
  estimateId: z.string().uuid(),
  stamps: z.record(z.string().max(40), z.boolean()).refine((v) => Object.keys(v).length <= 30, "印鑑の指定が多すぎます。"),
  printCompanyStamp: z.boolean(),
  printStaffInfo: z.boolean(),
  printCompanyContact: z.boolean(),
});

export type SavePrintSettingsResult = { ok: true } | { ok: false; error: string };

/**
 * 見積書に押す印鑑と、印字する項目を保存する(何度実行しても同じ結果)。
 * 印鑑は、登録されている印鑑(approval_stamps)の中から選んだものだけを残す。
 */
export async function saveEstimatePrintSettings(input: unknown): Promise<SavePrintSettingsResult> {
  const session = await requireSession();
  if (!canUseEstimates(session.role)) return { ok: false, error: "見積書の設定を変える権限がありません。" };
  const parsed = PrintSettingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "設定の内容が正しくありません。" };
  const v = parsed.data;

  const supabase = await createClient();
  const { data: masters, error: masterError } = await supabase.from("approval_stamps").select("stamp_key").eq("is_active", true);
  if (masterError) return { ok: false, error: "印鑑の一覧を読み込めませんでした。" };
  const known = new Set((masters ?? []).map((m) => m.stamp_key as string));
  const stamps = Object.fromEntries(Object.entries(v.stamps).filter(([k, on]) => on && known.has(k)));

  const { data, error } = await supabase
    .from("estimates")
    .update({
      stamps,
      print_company_stamp: v.printCompanyStamp,
      print_staff_info: v.printStaffInfo,
      print_company_contact: v.printCompanyContact,
    })
    .eq("id", v.estimateId)
    .eq("tenant_id", session.tenantId)
    .select("id");
  if (error || !data || data.length === 0) {
    console.error(JSON.stringify({ event: "estimate.print_settings_failed", tenant_id: session.tenantId, estimate_id: v.estimateId, message: error?.message ?? "0 rows" }));
    return { ok: false, error: "見積書の設定を保存できませんでした。" };
  }
  const { error: auditError } = await supabase.from("audit_log").insert({
    tenant_id: session.tenantId,
    actor_id: session.userId,
    action: "estimate.print_settings_updated",
    target_type: "estimate",
    target_id: v.estimateId,
    diff: { stamps: Object.keys(stamps), print_company_stamp: v.printCompanyStamp, print_staff_info: v.printStaffInfo, print_company_contact: v.printCompanyContact },
  });
  if (auditError) console.error(JSON.stringify({ event: "estimate.audit_failed", tenant_id: session.tenantId, message: auditError.message }));

  revalidatePath(`/pc/estimates/${v.estimateId}/document`);
  return { ok: true };
}

// =========================================================================
// 契約の記録(契約書 → 受注)
// =========================================================================

const RecordContractSchema = z.object({
  estimateId: z.string().uuid(),
  contractDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "契約日を入れてください。"),
  paymentTerms: z.string().trim().min(1, "支払条件を入れてください。").max(100, "支払条件は 100 文字までです。"),
});

export type RecordContractResult =
  | { ok: true; projectId: string; projectCreated: boolean }
  | { ok: false; error: string };

/**
 * 契約を記録して、見積を「受注」にする。
 * 見積・案件(無ければ作る / あれば請負金額と工期を合わせる)・監査ログは、DB の関数 record_estimate_contract が 1 トランザクションで行う。
 * 何度実行しても案件は 1 件のまま。
 */
export async function recordEstimateContract(input: unknown): Promise<RecordContractResult> {
  const session = await requireSession();
  if (!canUseEstimates(session.role)) return { ok: false, error: "契約を記録する権限がありません。" };
  const parsed = RecordContractSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "入力が正しくありません。" };
  const v = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_estimate_contract", {
    p_estimate_id: v.estimateId,
    p_contract_date: v.contractDate,
    p_payment_terms: v.paymentTerms,
  });
  if (error) {
    console.error(JSON.stringify({ event: "estimate.contract_failed", tenant_id: session.tenantId, user_id: session.userId, estimate_id: v.estimateId, code: error.code, message: error.message }));
    return {
      ok: false,
      error: KNOWN_DB_ERRORS.includes(error.code ?? "")
        ? `${error.message}。何も変更されていません。`
        : "契約を記録できませんでした。何も変更されていません。もう一度お試しください。",
    };
  }
  const result = z.object({ project_id: z.string().uuid(), project_created: z.boolean() }).safeParse(data);
  revalidatePath("/pc/estimates");
  revalidatePath(`/pc/estimates/${v.estimateId}`);
  revalidatePath("/pc/projects");
  if (!result.success) return { ok: false, error: "契約は記録されましたが、結果を読み取れませんでした。画面を読み込み直してください。" };
  return { ok: true, projectId: result.data.project_id, projectCreated: result.data.project_created };
}
