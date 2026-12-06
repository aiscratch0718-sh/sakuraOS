"use server";

/**
 * 自社情報の保存(Server Action)。
 *
 * - 保存できるのは 事務 / 管理者 / system だけ(DB の関数と RLS でも同じ制限)
 * - 入力は zod で検証(DB の CHECK 制約と同じ条件)
 * - 保存と監査ログは DB の関数 save_company_profile が 1 トランザクションで行う。何度保存しても 1 行のまま
 */

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/server/auth/session";
import { CompanyProfileSchema } from "./schema";

export type SaveCompanyProfileResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function saveCompanyProfile(input: unknown): Promise<SaveCompanyProfileResult> {
  const session = await requireSession();
  if (!["office", "ceo", "system"].includes(session.role)) return { ok: false, error: "自社情報を保存する権限がありません。" };

  const parsed = CompanyProfileSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "");
      if (key && !(key in fieldErrors)) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "入力に直すところがあります。赤い表示のある欄を確認してください。", fieldErrors };
  }
  const p = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_company_profile", {
    p: {
      company_name: p.companyName,
      representative: p.representative,
      postal_code: p.postalCode,
      address: p.address,
      tel: p.tel,
      fax: p.fax,
      email: p.email,
      registration_number: p.registrationNumber,
      bank_name: p.bankName,
      bank_branch: p.bankBranch,
      bank_account_type: p.bankAccountType,
      bank_account_number: p.bankAccountNumber,
      bank_account_holder: p.bankAccountHolder,
    },
  });
  if (error) {
    console.error(JSON.stringify({ event: "company_profile.save_failed", tenant_id: session.tenantId, user_id: session.userId, code: error.code, message: error.message }));
    return { ok: false, error: "自社情報を保存できませんでした。何も変更されていません。もう一度お試しください。" };
  }
  revalidatePath("/pc/settings/company");
  return { ok: true };
}
