"use client";

import { useState, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { saveEstimatePrintSettings } from "@/features/estimates/actions";
import type { StampOption } from "@/features/estimates/document";

type Settings = {
  stamps: Record<string, boolean>;
  printCompanyStamp: boolean;
  printStaffInfo: boolean;
  printCompanyContact: boolean;
};

/**
 * 見積書に押す印鑑と、印字する項目を選ぶ。保存すると、画面の見積書と PDF の両方に反映される。
 */
export function StampSettings({ estimateId, options, initial }: { estimateId: string; options: StampOption[]; initial: Settings }) {
  const router = useRouter();
  const [settings, setSettings] = useState<Settings>(initial);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [saving, startSaving] = useTransition();

  const update = (next: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...next }));
    setDirty(true);
    setMessage(null);
  };

  function save() {
    startSaving(async () => {
      const res = await saveEstimatePrintSettings({ estimateId, ...settings });
      if (!res.ok) {
        setMessage({ tone: "error", text: res.error });
        return;
      }
      setDirty(false);
      setMessage({ tone: "ok", text: "保存しました。見積書と PDF に反映されます。" });
      router.refresh();
    });
  }

  const toggle = (label: string, checked: boolean, onChange: (v: boolean) => void) => (
    <label className="flex cursor-pointer items-center gap-2 rounded-md bg-slate-50 px-2.5 py-2 text-[12px] font-bold text-slate-800">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-blue-700" />
      {label}
    </label>
  );

  return (
    <details className="rounded-lg border border-slate-200 bg-white px-4 py-3" open={false}>
      <summary className="cursor-pointer text-[13px] font-black text-slate-950">
        印鑑と印字の設定
        <span className="ml-2 text-[11px] font-normal text-slate-600">
          押す印鑑 {options.filter((o) => settings.stamps[o.key]).length} 個
        </span>
      </summary>
      <fieldset className="mt-3">
        <legend className="mb-1.5 text-[12px] font-bold text-slate-700">押す印鑑</legend>
        {options.length === 0 ? (
          <p className="text-[12px] text-slate-600">印鑑が登録されていません。</p>
        ) : (
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {options.map((o) => {
              const checked = !!settings.stamps[o.key];
              return (
                <label
                  key={o.key}
                  className={`flex cursor-pointer items-center gap-2 rounded-md border-2 p-2 ${checked ? "border-blue-600 bg-blue-50" : "border-slate-200 bg-white hover:border-slate-300"}`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => update({ stamps: { ...settings.stamps, [o.key]: e.target.checked } })}
                    className="h-4 w-4 accent-blue-700"
                  />
                  <Image src={o.imagePath} alt="" width={32} height={32} className="h-8 w-8 object-contain" />
                  <span className="truncate text-[12px] font-bold text-slate-900">{o.name}</span>
                </label>
              );
            })}
          </div>
        )}
      </fieldset>
      <fieldset className="mt-3">
        <legend className="mb-1.5 text-[12px] font-bold text-slate-700">印字する項目</legend>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          {toggle("会社印を印字", settings.printCompanyStamp, (v) => update({ printCompanyStamp: v }))}
          {toggle("担当者を印字", settings.printStaffInfo, (v) => update({ printStaffInfo: v }))}
          {toggle("会社の連絡先を印字", settings.printCompanyContact, (v) => update({ printCompanyContact: v }))}
        </div>
      </fieldset>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving || !dirty}
          className="rounded-md bg-blue-700 px-4 py-2 text-[13px] font-bold text-white hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "保存しています…" : "この設定を保存する"}
        </button>
        <span aria-live="polite" className={`text-[12px] font-bold ${message?.tone === "error" ? "text-rose-700" : "text-emerald-800"}`}>
          {message?.text ?? (dirty ? "保存していない変更があります" : "")}
        </span>
      </div>
    </details>
  );
}
