"use client";

import { Printer } from "lucide-react";

/** 印刷ボタン(ブラウザの印刷を開く) */
export function PrintButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-[12px] font-bold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      <Printer className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
}

/**
 * 印刷のときは、見積書の紙だけを出す(サイドバー・ボタン・設定は出さない)。
 * サイドバーは共通の layout にあるので、この画面からだけ効く印刷用の指定を入れる。
 */
export function PrintStyles() {
  return (
    <style>{`
      @media print {
        @page { size: A4; margin: 14mm; }
        html, body { background: #fff !important; }
        aside, [data-print-hide] { display: none !important; }
      }
    `}</style>
  );
}
