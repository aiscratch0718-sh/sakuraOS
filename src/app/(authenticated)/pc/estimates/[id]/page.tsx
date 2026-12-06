import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/server/auth/session";
import { canUseEstimates, loadEstimateBuilder } from "@/features/estimates/queries";
import { ESTIMATE_STATUS_LABEL } from "@/features/estimates/status";
import { EstimateBuilder } from "../EstimateBuilder";
import { ConvertToInvoiceButton } from "./ConvertToInvoiceButton";

export const dynamic = "force-dynamic";

/**
 * 見積の編集(見積作成と同じ画面)。
 * 原価を扱うので、事務 / 管理者 / system だけが開ける(RLS でも同じ制限)。
 */
export default async function EditEstimatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { id } = await params;
  const { saved } = await searchParams;
  const session = await requireSession();
  if (!canUseEstimates(session.role)) redirect("/pc/estimates");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();

  const data = await loadEstimateBuilder(session, { estimateId: id });
  if (!data) notFound();
  const { initial } = data;

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-slate-50">
      <main className="flex flex-1 flex-col gap-3 px-4 py-3">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <Link href="/pc/estimates" className="text-[12px] font-bold text-blue-800 underline">
              ← 見積一覧へ戻る
            </Link>
            <h1 className="mt-1 text-[22px] font-black leading-tight text-slate-950">見積作成</h1>
            <p className="mt-0.5 text-[12px] text-slate-600">
              {initial.estimateNo ?? "(番号なし)"}・{ESTIMATE_STATUS_LABEL[initial.status]}・{initial.title}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/pc/estimates/${id}/document`}
              className="rounded-md bg-[#1a3a6a] px-3 py-2 text-[12px] font-bold text-white hover:bg-[#13304f] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              見積書を見る(お客様向け / 社内用)
            </Link>
            <a
              href={`/api/estimates/${id}/pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md bg-blue-700 px-3 py-2 text-[12px] font-bold text-white hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              見積書 PDF(お客様向け)
            </a>
            <a
              href={`/api/estimates/${id}/excel`}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-[12px] font-bold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              Excel
            </a>
            <ConvertToInvoiceButton estimateId={id} />
          </div>
        </header>
        {saved === "1" && (
          <p role="status" className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-[12px] font-bold text-emerald-900">
            見積を保存しました(見積番号 {initial.estimateNo ?? "—"})。PDF と Excel は、最後に保存した内容で出ます。
          </p>
        )}
        <EstimateBuilder key={id} {...data} />
      </main>
    </div>
  );
}
