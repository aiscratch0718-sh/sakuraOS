import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requireSession } from "@/server/auth/session";
import { todayInTokyo } from "@/features/dashboard/metrics";
import { canUseEstimates } from "@/features/estimates/queries";
import { loadEstimateDocument } from "@/features/estimates/document";
import { ESTIMATE_STATUS_LABEL } from "@/features/estimates/status";
import { PAYMENT_TERMS } from "@/features/estimates/contract";
import { PrintButton, PrintStyles } from "../document/PrintControls";
import { ContractClient } from "./ContractClient";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 工事請負契約書(見積から自動作成)。
 *
 * 出典: お客様のデモ「SAKURA OS 見積・入金デモ」の「4. 契約書」。
 * 見積書の内容(お客様・工事名・工事場所・工期・金額・見積番号)を差し込み、契約日と支払条件を選ぶ。
 * 「契約を記録して受注にする」で、見積を受注にし、案件を作る(または合わせる)。
 * 条文はデモのサンプル(御社の雛形が届いたら差し替える)。印刷はブラウザの印刷。
 *
 * 見積を扱える 事務 / 管理者 / system だけが開ける。
 */
export default async function EstimateContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireSession();
  if (!canUseEstimates(session.role)) redirect("/pc/estimates");
  if (!UUID_RE.test(id)) notFound();

  const supabase = await createClient();
  const [doc, contractRes] = await Promise.all([
    loadEstimateDocument(session.tenantId, id, { withCosts: false }),
    supabase.from("estimates").select("contract_date, payment_terms, project_id").eq("id", id).eq("tenant_id", session.tenantId).maybeSingle(),
  ]);
  if (!doc) notFound();
  // migration 0020 が未適用のときは列が無いので、記録はできない(表示はできる)
  const schemaMissing = !!contractRes.error && /contract_date|payment_terms|does not exist/.test(contractRes.error.message ?? "");
  if (contractRes.error && !schemaMissing) throw new Error(`契約の読み込みに失敗しました: ${contractRes.error.message}`);
  const contract = contractRes.data as { contract_date: string | null; payment_terms: string | null; project_id: string | null } | null;

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-slate-50 print:bg-white">
      <PrintStyles />
      <main className="flex flex-1 flex-col gap-3 px-4 py-3 print:p-0">
        <header data-print-hide className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <Link href={`/pc/estimates/${id}/document`} className="text-[12px] font-bold text-blue-800 underline">
              ← 見積書へ戻る
            </Link>
            <h1 className="mt-1 text-[22px] font-black leading-tight text-slate-950">工事請負契約書</h1>
            <p className="mt-0.5 text-[12px] text-slate-600">
              {doc.estimateNo ?? "(番号なし)"}・{ESTIMATE_STATUS_LABEL[doc.status]}・{doc.customerName}
            </p>
          </div>
          <PrintButton label="契約書を印刷" />
        </header>

        {schemaMissing && (
          <p data-print-hide role="alert" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
            <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            契約を保存する場所が、まだデータベースに用意されていません(migration 0020 が未適用)。表示と印刷はできますが、契約の記録はできません。
          </p>
        )}
        {!doc.companyIsSet && (
          <p data-print-hide role="note" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
            <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            <span>
              自社情報(代表者・住所)がまだ保存されていないため、請負者の欄は会社名だけです。
              <Link href="/pc/settings/company" className="ml-1 font-bold underline">
                自社情報を入れる
              </Link>
            </span>
          </p>
        )}

        <ContractClient
          estimateId={doc.id}
          estimateNo={doc.estimateNo}
          issueDate={doc.issueDate}
          customerName={doc.customerName}
          title={doc.title}
          siteAddress={doc.siteAddress}
          workStart={doc.workStart}
          workEnd={doc.workEnd}
          subtotalYen={doc.subtotalYen}
          taxYen={doc.taxYen}
          totalYen={doc.totalYen}
          companyName={doc.company.companyName}
          companyAddress={doc.company.address}
          representative={doc.company.representative}
          accepted={doc.status === "accepted"}
          initialContractDate={contract?.contract_date ?? todayInTokyo()}
          initialPaymentTerms={contract?.payment_terms ?? PAYMENT_TERMS[0]}
          recorded={!!contract?.contract_date}
          projectId={contract?.project_id ?? null}
          canRecord={!schemaMissing}
        />
      </main>
    </div>
  );
}
