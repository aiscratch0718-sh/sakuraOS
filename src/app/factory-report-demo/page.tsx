import type { Metadata } from "next";
import {
  MEMO_PRESETS,
  QUICK_ROWS,
  SAMPLE_JOBS,
  SAMPLE_MEMBERS,
  SAMPLE_PLAN,
  SAMPLE_PROCESSES,
  SAMPLE_SELF,
  SAMPLE_SITES,
  recentDates,
} from "@/features/factory-report/sample-masters";
import { FactoryReportForm } from "@/app/(authenticated)/sp/factory-report/FactoryReportForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "作業日報(製造部)デモ",
  robots: { index: false, follow: false },
};

/**
 * 工場の作業日報(製造部)— お客様に見せるための、単独のデモ画面。
 *
 * ログインもメニューも通らず、この画面だけが開く。`/sp/factory-report` と同じ部品を使う。
 * 何も保存せず、データベースも読まない。出てくる名前・工番・標準時間・単価は、すべて見本。
 * (だれでも開けるページなので、本物のデータを足してはいけない)
 */
export default function FactoryReportDemoPage() {
  const now = new Date();
  // 日付はサーバーで決める(スマホの時計のずれに左右されないように)。さかのぼって入れる日も選べる
  const dates = recentDates(new Date());

  return (
    <main className="mx-auto max-w-md px-4 py-4 md:max-w-5xl">
      <div className="mb-3 flex items-center gap-2">
        <h1 className="text-lg font-extrabold text-navy">作業日報(製造部)</h1>
        <span className="pill-amber">デモ</span>
      </div>
      <FactoryReportForm
        dates={dates}
        self={{ ...SAMPLE_SELF, name: "見本 太郎" }}
        members={SAMPLE_MEMBERS}
        plan={SAMPLE_PLAN}
        processes={SAMPLE_PROCESSES}
        jobs={SAMPLE_JOBS}
        quickRows={QUICK_ROWS}
        memoPresets={MEMO_PRESETS}
        sites={SAMPLE_SITES}
      />
    </main>
  );
}
