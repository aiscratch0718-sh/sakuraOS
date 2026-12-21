import Link from "next/link";
import { requireSession } from "@/server/auth/session";
import {
  MEMO_PRESETS,
  QUICK_ROWS,
  SAMPLE_JOBS,
  SAMPLE_MEMBERS,
  SAMPLE_PROCESSES,
  SAMPLE_SELF,
  SAMPLE_SITES,
} from "@/features/factory-report/sample-masters";
import { FactoryReportForm } from "./FactoryReportForm";

export const dynamic = "force-dynamic";

/**
 * 工場の作業日報(製造部)— 見本の画面。
 *
 * 紙の用紙「作業日報(製造部)」v3 と同じ項目を、スマホ(または工場に置くタブレット)から
 * 入れる形にしたもの。お客様に操作を見てもらうための見本で、データベースには保存しない。
 * 流れは 3 段: 作業者が入力 → 工場長が確認 → 原価管理表(エクセルの「作業日報」シートと同じ列)。
 * スマホを持たない人の分は、リーダーが代わりに入れられる。文字は打たず、すべて押すだけで入る。
 * (代わりに入れる切り替えは、見本ではだれでも押せる。本物にするときは、現場リーダー以上だけにする)
 * 工程・工番の一覧も見本(src/features/factory-report/sample-masters.ts)。
 */
export default async function FactoryReportSamplePage() {
  const session = await requireSession();

  // 日付はサーバーで決める(スマホの時計や表示のずれに左右されないように)
  const today = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(new Date());
  const todayShort = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).format(new Date());

  return (
    <div className="px-4 py-4 max-w-md mx-auto">
      <Link href="/sp/home" className="inline-block text-[12px] text-blue underline mb-3">
        ← ホームへ戻る
      </Link>

      <div className="mb-3 flex items-center gap-2">
        <h1 className="text-lg font-extrabold text-navy">作業日報(製造部)</h1>
        <span className="pill-amber">見本</span>
      </div>

      <FactoryReportForm
        today={today}
        todayShort={todayShort}
        self={{ ...SAMPLE_SELF, name: session.displayName }}
        members={SAMPLE_MEMBERS}
        memoPresets={MEMO_PRESETS}
        sites={SAMPLE_SITES}
        processes={SAMPLE_PROCESSES}
        jobs={SAMPLE_JOBS}
        quickRows={QUICK_ROWS}
      />
    </div>
  );
}
