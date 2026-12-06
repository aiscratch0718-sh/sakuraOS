import "server-only";

/**
 * 自社情報の読み込み(見積書・請求書・契約書の発行元)。
 *
 * - tenant_id で絞る
 * - まだ保存されていない(または migration 0019 が未適用の)ときは、会社名(tenants.name)だけを返し、
 *   isSet = false で知らせる。仮の住所や番号で埋めることはしない
 */
import { createClient } from "@/lib/supabase/server";
import type { CompanyInfo } from "@/features/billing/pdf/generator";
import { EMPTY_COMPANY_PROFILE, type CompanyProfile } from "./schema";

export type CompanyProfileData = {
  profile: CompanyProfile;
  /** 自社情報が保存されているか */
  isSet: boolean;
  /** migration 0019 が未適用か */
  schemaMissing: boolean;
  updatedAt: string | null;
};

const isMissingSchema = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "42P01" || error.code === "PGRST205" || /does not exist|Could not find/.test(error.message ?? ""));

export async function loadCompanyProfile(tenantId: string): Promise<CompanyProfileData> {
  const supabase = await createClient();
  const [profileRes, tenantRes] = await Promise.all([
    supabase
      .from("company_profiles")
      .select(
        "company_name, representative, postal_code, address, tel, fax, email, registration_number, bank_name, bank_branch, bank_account_type, bank_account_number, bank_account_holder, updated_at",
      )
      .eq("tenant_id", tenantId)
      .maybeSingle(),
    supabase.from("tenants").select("name").eq("id", tenantId).maybeSingle(),
  ]);
  const schemaMissing = isMissingSchema(profileRes.error);
  if (profileRes.error && !schemaMissing) throw new Error(`自社情報の読み込みに失敗しました: ${profileRes.error.message}`);

  const r = profileRes.data;
  if (!r) {
    return {
      profile: { ...EMPTY_COMPANY_PROFILE, companyName: (tenantRes.data?.name as string | undefined) ?? "" },
      isSet: false,
      schemaMissing,
      updatedAt: null,
    };
  }
  const type = r.bank_account_type as string;
  return {
    profile: {
      companyName: r.company_name as string,
      representative: r.representative as string,
      postalCode: r.postal_code as string,
      address: r.address as string,
      tel: r.tel as string,
      fax: r.fax as string,
      email: r.email as string,
      registrationNumber: r.registration_number as string,
      bankName: r.bank_name as string,
      bankBranch: r.bank_branch as string,
      bankAccountType: type === "普通" || type === "当座" ? type : "",
      bankAccountNumber: r.bank_account_number as string,
      bankAccountHolder: r.bank_account_holder as string,
    },
    isSet: true,
    schemaMissing: false,
    updatedAt: r.updated_at as string,
  };
}

/** PDF の発行元の形にする(空の項目は渡さない = 印字しない) */
export function toCompanyInfo(p: CompanyProfile, staff?: { name?: string | null }): CompanyInfo {
  const v = (s: string) => (s.trim() === "" ? undefined : s.trim());
  return {
    name: p.companyName || "(会社名が未設定です)",
    registrationNumber: v(p.registrationNumber),
    postalCode: v(p.postalCode),
    address: v(p.address),
    tel: v(p.tel),
    fax: v(p.fax),
    staffName: staff?.name ?? undefined,
    bankName: v(p.bankName),
    bankBranch: v(p.bankBranch),
    bankAccountType: v(p.bankAccountType),
    bankAccountNumber: v(p.bankAccountNumber),
    bankAccountHolder: v(p.bankAccountHolder),
  };
}
