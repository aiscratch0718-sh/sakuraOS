"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck } from "lucide-react";
import { saveCompanyProfile } from "@/features/company-profile/actions";
import type { CompanyProfile } from "@/features/company-profile/schema";

const inputCls =
  "w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-[14px] text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100 aria-[invalid=true]:border-rose-500";

const dateTime = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", dateStyle: "medium", timeStyle: "short" });

type Key = keyof CompanyProfile;

export function CompanyProfileForm({
  initial,
  isSet,
  schemaMissing,
  updatedAt,
}: {
  initial: CompanyProfile;
  isSet: boolean;
  schemaMissing: boolean;
  updatedAt: string | null;
}) {
  const router = useRouter();
  const [form, setForm] = useState<CompanyProfile>(initial);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const set = (key: Key, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setNotice(null);
    setFieldErrors(({ [key]: _removed, ...rest }) => rest);
  };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    startSaving(async () => {
      const res = await saveCompanyProfile(form);
      if (!res.ok) {
        setError(res.error);
        setFieldErrors(res.fieldErrors ?? {});
        return;
      }
      setFieldErrors({});
      // 保存した形(前後の空白なし・登録番号は大文字)に画面もそろえる
      setForm((f) =>
        Object.fromEntries(
          Object.entries(f).map(([k, v]) => [k, k === "registrationNumber" ? v.trim().toUpperCase() : v.trim()]),
        ) as CompanyProfile,
      );
      setNotice("自社情報を保存しました。これから作る PDF に反映されます。");
      router.refresh();
    });
  }

  const field = (key: Key, label: string, opts: { placeholder?: string; type?: string; className?: string; required?: boolean; hint?: string; maxLength?: number } = {}) => (
    <label className={`block text-[12px] font-medium text-slate-700 ${opts.className ?? ""}`}>
      <span>
        {label}
        {opts.required && (
          <span className="ml-1 text-rose-700">
            *<span className="sr-only">(必須)</span>
          </span>
        )}
      </span>
      <input
        type={opts.type ?? "text"}
        value={form[key]}
        maxLength={opts.maxLength}
        placeholder={opts.placeholder}
        onChange={(e) => set(key, e.target.value)}
        aria-invalid={!!fieldErrors[key]}
        className={`${inputCls} mt-1`}
      />
      {opts.hint && !fieldErrors[key] && <span className="mt-1 block text-[11px] text-slate-500">{opts.hint}</span>}
      {fieldErrors[key] && (
        <span role="alert" className="mt-1 block text-[11px] font-bold text-rose-700">
          {fieldErrors[key]}
        </span>
      )}
    </label>
  );

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {schemaMissing && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          自社情報を保存する場所が、まだデータベースに用意されていません(migration 0019 が未適用)。適用されるまで保存はできません。
        </p>
      )}
      {!schemaMissing && !isSet && (
        <p role="note" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          まだ自社情報が保存されていません。保存するまで、見積書・請求書には会社名だけが印字されます。
        </p>
      )}
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-[12px] font-bold text-rose-800">
          <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="flex items-start gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-[12px] font-bold text-emerald-900">
          <CircleCheck className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          {notice}
        </p>
      )}

      <fieldset className="rounded-lg border border-slate-200 bg-white p-4">
        <legend className="px-1 text-[14px] font-black text-slate-950">会社</legend>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {field("companyName", "会社名", { required: true, maxLength: 120, className: "md:col-span-2" })}
          {field("representative", "代表者", { placeholder: "例: 代表取締役 ○○ ○○", maxLength: 80, hint: "契約書の記名に使います。" })}
          {field("registrationNumber", "インボイスの登録番号", { placeholder: "T1234567890123", maxLength: 14, hint: "適格請求書発行事業者の登録番号(T + 13 桁)" })}
        </div>
      </fieldset>

      <fieldset className="rounded-lg border border-slate-200 bg-white p-4">
        <legend className="px-1 text-[14px] font-black text-slate-950">所在地・連絡先</legend>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {field("postalCode", "郵便番号", { placeholder: "980-0000", maxLength: 8 })}
          {field("address", "住所", { maxLength: 200, className: "md:col-span-2" })}
          {field("tel", "電話番号", { type: "tel", maxLength: 30 })}
          {field("fax", "FAX", { type: "tel", maxLength: 30 })}
          {field("email", "メールアドレス", { type: "email", maxLength: 120 })}
        </div>
      </fieldset>

      <fieldset className="rounded-lg border border-slate-200 bg-white p-4">
        <legend className="px-1 text-[14px] font-black text-slate-950">お振込先(請求書に印字)</legend>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {field("bankName", "銀行名", { maxLength: 60 })}
          {field("bankBranch", "支店名", { maxLength: 60 })}
          <label className="block text-[12px] font-medium text-slate-700">
            口座種別
            <select
              value={form.bankAccountType}
              onChange={(e) => set("bankAccountType", e.target.value)}
              aria-invalid={!!fieldErrors.bankAccountType}
              className={`${inputCls} mt-1`}
            >
              <option value="">選ばない</option>
              <option value="普通">普通</option>
              <option value="当座">当座</option>
            </select>
          </label>
          {field("bankAccountNumber", "口座番号", { maxLength: 8, placeholder: "1234567" })}
          {field("bankAccountHolder", "口座名義", { maxLength: 80, className: "md:col-span-2" })}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={saving || schemaMissing}
          className="rounded-md bg-blue-700 px-5 py-2.5 text-[14px] font-bold text-white shadow-sm hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "保存しています…" : "保存する"}
        </button>
        {updatedAt && <span className="text-[11px] text-slate-600">最終更新 {dateTime.format(new Date(updatedAt))}</span>}
      </div>
    </form>
  );
}
