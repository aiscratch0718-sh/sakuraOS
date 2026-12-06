import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { requireSession } from "@/server/auth/session";
import { canUseEstimates } from "@/features/estimates/queries";
import { jpLongDate, loadEstimateDocument, workPeriodText, type EstimateDocument } from "@/features/estimates/document";
import { ESTIMATE_STATUS_LABEL } from "@/features/estimates/status";
import { PrintButton, PrintStyles } from "./PrintControls";
import { StampSettings } from "./StampSettings";

export const dynamic = "force-dynamic";

/** 見積の有効期限が無いときに使う日数(デモと同じ 30 日) */
const DEFAULT_EXPIRY_DAYS = 30;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n0 = (n: number) => Math.round(n).toLocaleString("ja-JP");

/**
 * 見積書(お客様向け / 社内用)。
 *
 * 出典: お客様のデモ「SAKURA OS 見積・入金デモ」の「3. 見積書」。
 * - お客様向け: PDF と同じ内容(宛名・工事名・工事場所・工期・有効期限・発行元・印鑑・明細・合計)
 * - 社内用: 明細の右に原価・粗利、最後に粗利率。印刷すると「社内用・お客様に渡さない」が必ず入る
 *
 * 見積を扱える 事務 / 管理者 / system だけが開ける(原価は RLS でも同じ制限)。
 */
export default async function EstimateDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { id } = await params;
  const { view } = await searchParams;
  const session = await requireSession();
  if (!canUseEstimates(session.role)) redirect("/pc/estimates");
  if (!UUID_RE.test(id)) notFound();

  const internal = view === "internal";
  const doc = await loadEstimateDocument(session.tenantId, id, { withCosts: internal });
  if (!doc) notFound();

  const tab = (active: boolean) =>
    `rounded-full border px-3.5 py-1.5 text-[13px] font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
      active ? "border-[#1a3a6a] bg-[#1a3a6a] text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
    }`;

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-slate-50 print:bg-white">
      <PrintStyles />
      <main className="flex flex-1 flex-col gap-3 px-4 py-3 print:p-0">
        <header data-print-hide className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <Link href={`/pc/estimates/${id}`} className="text-[12px] font-bold text-blue-800 underline">
              ← 見積作成へ戻る
            </Link>
            <h1 className="mt-1 text-[22px] font-black leading-tight text-slate-950">見積書</h1>
            <p className="mt-0.5 text-[12px] text-slate-600">
              {doc.estimateNo ?? "(番号なし)"}・{ESTIMATE_STATUS_LABEL[doc.status]}・{doc.customerName}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/estimates/${id}/pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md bg-blue-700 px-3 py-2 text-[12px] font-bold text-white hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              PDF(お客様向け)
            </a>
            <PrintButton label={internal ? "社内用を印刷" : "この表示を印刷"} />
            <Link
              href={`/pc/estimates/${id}/contract`}
              className="rounded-md bg-emerald-700 px-3 py-2 text-[12px] font-bold text-white hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
            >
              {doc.status === "accepted" ? "契約書を見る" : "この見積書から契約書を作る"}
            </Link>
          </div>
        </header>

        <nav data-print-hide aria-label="表示の切り替え" className="flex flex-wrap items-center gap-2">
          <Link href={`/pc/estimates/${id}/document`} aria-current={!internal ? "page" : undefined} className={tab(!internal)}>
            お客様に出す表示
          </Link>
          <Link href={`/pc/estimates/${id}/document?view=internal`} aria-current={internal ? "page" : undefined} className={tab(internal)}>
            社内用(原価・粗利も表示)
          </Link>
        </nav>

        {!doc.companyIsSet && (
          <p data-print-hide role="note" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
            <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            <span>
              自社情報(住所・電話・登録番号)がまだ保存されていないため、発行元は会社名だけを印字しています。
              <Link href="/pc/settings/company" className="ml-1 font-bold underline">
                自社情報を入れる
              </Link>
            </span>
          </p>
        )}

        {!internal && (
          <div data-print-hide>
            <StampSettings
              estimateId={doc.id}
              options={doc.stampOptions}
              initial={{
                stamps: doc.stamps,
                printCompanyStamp: doc.printCompanyStamp,
                printStaffInfo: doc.printStaffInfo,
                printCompanyContact: doc.printCompanyContact,
              }}
            />
          </div>
        )}

        <Paper doc={doc} internal={internal} />
      </main>
    </div>
  );
}

function Paper({ doc, internal }: { doc: EstimateDocument; internal: boolean }) {
  const expiry = doc.expiryDate ?? addDays(doc.issueDate, DEFAULT_EXPIRY_DAYS);
  const shownStamps = doc.stampOptions.filter((s) => doc.stamps[s.key] && (doc.printCompanyStamp || !s.isCompanyStamp));
  const profitYen = doc.costYen === null ? null : doc.subtotalYen - doc.costYen;
  const company = doc.company;
  const th = "border border-[#9aa6b2] bg-[#eef2f6] px-2 py-1.5 text-left font-bold text-[#333] whitespace-nowrap";
  // 数字・単位の列は折り返さない(社内用で列が増えても 1 文字ずつ折り返さないように)
  const tdNum = "border border-[#9aa6b2] px-2 py-1.5 text-right tabular-nums whitespace-nowrap";
  const td = "border border-[#9aa6b2] px-2 py-1.5";

  return (
    <article
      aria-label={internal ? "見積書(社内用)" : "見積書(お客様向け)"}
      className="mx-auto w-full max-w-[860px] rounded border border-slate-300 bg-white p-[clamp(18px,5vw,56px)] text-[14px] text-[#1a1a1a] shadow-[0_2px_10px_rgba(20,40,70,0.08)] print:max-w-none print:border-0 print:p-0 print:shadow-none"
    >
      {internal && (
        <p className="mb-4 rounded border-2 border-rose-700 bg-rose-50 px-3 py-2 text-center text-[13px] font-black tracking-wide text-rose-800">
          社内用・お客様に渡さない(原価・粗利を含みます)
        </p>
      )}
      <h2 className="mb-5 border-b-[3px] border-double border-[#1a1a1a] pb-2 text-center text-[26px] font-black tracking-[0.4em]">御見積書</h2>

      <div className="mb-4 grid grid-cols-1 gap-5 md:grid-cols-2 print:grid-cols-2">
        <div>
          <div className="border-b border-[#1a1a1a] pb-1 text-[19px] font-black">{doc.customerName} 御中</div>
          {doc.customerAddress && <div className="mt-1 text-[12px]">{doc.customerAddress}</div>}
          <p className="mb-1 mt-2.5">下記のとおり御見積申し上げます。</p>
          <table className="mt-2 w-full border-collapse text-[13px]">
            <tbody>
              <tr>
                <th scope="row" className={`${th} w-[7em]`}>
                  工事名
                </th>
                <td className={td}>{doc.title}</td>
              </tr>
              {doc.siteAddress && (
                <tr>
                  <th scope="row" className={th}>
                    工事場所
                  </th>
                  <td className={td}>{doc.siteAddress}</td>
                </tr>
              )}
              {workPeriodText(doc.workStart, doc.workEnd) && (
                <tr>
                  <th scope="row" className={th}>
                    工期
                  </th>
                  <td className={td}>{workPeriodText(doc.workStart, doc.workEnd)}</td>
                </tr>
              )}
              <tr>
                <th scope="row" className={th}>
                  有効期限
                </th>
                <td className={td}>{jpLongDate(expiry)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="text-right leading-[1.7]">
          <div>No. {doc.estimateNo ?? "—"}</div>
          <div>{jpLongDate(doc.issueDate)}</div>
          <div className="mt-3.5 text-[17px] font-black">{company.companyName || "(会社名が未設定です)"}</div>
          {doc.printCompanyContact && (
            <div className="text-[12px]">
              {company.registrationNumber && <div>登録番号 {company.registrationNumber}</div>}
              {(company.postalCode || company.address) && (
                <div>
                  {company.postalCode && `〒${company.postalCode} `}
                  {company.address}
                </div>
              )}
              {(company.tel || company.fax) && (
                <div>
                  {company.tel && `TEL ${company.tel}`}
                  {company.tel && company.fax && "  "}
                  {company.fax && `FAX ${company.fax}`}
                </div>
              )}
            </div>
          )}
          {doc.printStaffInfo && doc.staffName && <div className="text-[12px]">担当:{doc.staffName}</div>}
          {shownStamps.length > 0 && (
            <div className="mt-2 flex flex-wrap justify-end gap-1.5">
              {shownStamps.map((s) => (
                <figure key={s.key} className="m-0 flex flex-col items-center">
                  <Image src={s.imagePath} alt={s.name} width={54} height={54} className="h-[54px] w-[54px] object-contain" />
                  <figcaption className="text-[10px] leading-tight">{s.roleName}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap justify-between gap-2.5 border-b-2 border-[#1a1a1a] py-1.5 text-[22px] font-black">
        <span>御見積金額(税込)</span>
        <span className="tabular-nums">¥{n0(doc.totalYen)}</span>
      </div>
      <p className="mb-4 mt-1 text-[13px]">
        (税抜 ¥{n0(doc.subtotalYen)}/消費税 ¥{n0(doc.taxYen)})
      </p>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <caption className="sr-only">見積の明細</caption>
          <thead>
            <tr>
              <th scope="col" className={`${th} min-w-[9em]`}>
                品名
              </th>
              <th scope="col" className={th}>
                規格
              </th>
              <th scope="col" className={`${th} text-right`}>
                数量
              </th>
              <th scope="col" className={th}>
                単位
              </th>
              <th scope="col" className={`${th} text-right`}>
                単価
              </th>
              <th scope="col" className={`${th} text-right`}>
                金額
              </th>
              {internal && (
                <>
                  <th scope="col" className={`${th} text-right`}>
                    原価
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    粗利
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((l, i) => (
              <tr key={i}>
                <td className={td}>{l.name}</td>
                <td className={td}>{l.spec}</td>
                <td className={tdNum}>{l.kind === "discount" ? "" : l.quantity.toLocaleString("ja-JP")}</td>
                <td className={`${td} whitespace-nowrap`}>{l.unit}</td>
                <td className={tdNum}>{l.kind === "discount" ? "" : n0(l.unitPriceYen)}</td>
                <td className={tdNum}>{l.amountYen < 0 ? `-${n0(-l.amountYen)}` : n0(l.amountYen)}</td>
                {internal && (
                  <>
                    <td className={tdNum}>{l.costYen === null ? "" : n0(l.costYen)}</td>
                    <td className={`${tdNum} text-[#0b8a5c]`}>
                      {l.costYen === null ? (l.amountYen < 0 ? `-${n0(-l.amountYen)}` : "") : n0(l.amountYen - l.costYen)}
                    </td>
                  </>
                )}
              </tr>
            ))}
            <tr>
              <td colSpan={5} className={`${td} text-right font-black`}>
                小計(税抜)
              </td>
              <td className={`${td} text-right font-black tabular-nums`}>{n0(doc.subtotalYen)}</td>
              {internal && (
                <>
                  <td className={tdNum}>{n0(doc.costYen ?? 0)}</td>
                  <td className={`${tdNum} font-black text-[#0b8a5c]`}>
                    {profitYen === null ? "" : `${n0(profitYen)}(${doc.subtotalYen > 0 ? ((profitYen / doc.subtotalYen) * 100).toFixed(1) : "—"}%)`}
                  </td>
                </>
              )}
            </tr>
            <tr>
              <td colSpan={5} className={`${td} text-right`}>
                消費税({Math.round(doc.taxRate * 100)}%)
              </td>
              <td className={`${td} text-right tabular-nums`}>{n0(doc.taxYen)}</td>
              {internal && <td colSpan={2} className={td} />}
            </tr>
            <tr>
              <td colSpan={5} className={`${td} text-right font-black`}>
                合計(税込)
              </td>
              <td className={`${td} text-right font-black tabular-nums`}>{n0(doc.totalYen)}</td>
              {internal && <td colSpan={2} className={td} />}
            </tr>
          </tbody>
        </table>
      </div>

      <p className="mt-3.5 whitespace-pre-wrap text-[12px]">
        備考:{doc.note ? `${doc.note}\n` : ""}本見積に記載のない追加工事は別途御見積いたします。
      </p>
      {internal && (
        <p className="mt-4 text-center text-[11px] font-bold text-rose-800">社内用・お客様に渡さない</p>
      )}
    </article>
  );
}

function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
