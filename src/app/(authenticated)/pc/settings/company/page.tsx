import { redirect } from "next/navigation";
import { requireSession } from "@/server/auth/session";
import { loadCompanyProfile } from "@/features/company-profile/queries";
import { SettingsTabs } from "../SettingsTabs";
import { CompanyProfileForm } from "./CompanyProfileForm";

export const dynamic = "force-dynamic";

/**
 * 自社情報(見積書・請求書・契約書の発行元)。
 * クラフトバンクの「自社情報」にあたる。編集できるのは 事務 / 管理者 / system だけ。
 */
export default async function CompanySettingsPage() {
  const session = await requireSession();
  if (!["office", "ceo", "system"].includes(session.role)) redirect("/pc/home");

  const data = await loadCompanyProfile(session.tenantId);

  return (
    <div className="mx-auto w-full max-w-3xl px-6 py-6">
      <SettingsTabs current="/pc/settings/company" />
      <h1 className="text-[22px] font-black text-slate-950">自社情報</h1>
      <p className="mb-5 mt-1 text-[12px] text-slate-600">
        見積書・請求書・契約書の発行元として印字します。空にした項目は印字しません。
      </p>
      <CompanyProfileForm initial={data.profile} isSet={data.isSet} schemaMissing={data.schemaMissing} updatedAt={data.updatedAt} />
    </div>
  );
}
