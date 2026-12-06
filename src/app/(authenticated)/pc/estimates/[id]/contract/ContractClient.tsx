"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck } from "lucide-react";
import { recordEstimateContract } from "@/features/estimates/actions";
import { MAX_PAYMENT_TERMS_LENGTH, PAYMENT_TERMS, SAMPLE_CLAUSES, constructionStampDuty } from "@/features/estimates/contract";
import { jpLongDateClient } from "./date";

const OTHER = "__other__";
const n0 = (n: number) => `¥${Math.round(n).toLocaleString("ja-JP")}`;
const inputCls =
  "w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-[14px] text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100";

export function ContractClient(props: {
  estimateId: string;
  estimateNo: string | null;
  issueDate: string;
  customerName: string;
  title: string;
  siteAddress: string;
  workStart: string | null;
  workEnd: string | null;
  subtotalYen: number;
  taxYen: number;
  totalYen: number;
  companyName: string;
  companyAddress: string;
  representative: string;
  accepted: boolean;
  initialContractDate: string;
  initialPaymentTerms: string;
  recorded: boolean;
  projectId: string | null;
  canRecord: boolean;
}) {
  const router = useRouter();
  const known = (PAYMENT_TERMS as readonly string[]).includes(props.initialPaymentTerms);
  const [contractDate, setContractDate] = useState(props.initialContractDate);
  const [termsChoice, setTermsChoice] = useState<string>(known ? props.initialPaymentTerms : OTHER);
  const [customTerms, setCustomTerms] = useState(known ? "" : props.initialPaymentTerms);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string; projectId?: string } | null>(null);
  const [saving, startSaving] = useTransition();

  const terms = termsChoice === OTHER ? customTerms.trim() : termsChoice;
  const stamp = useMemo(() => constructionStampDuty(props.subtotalYen, contractDate), [props.subtotalYen, contractDate]);

  function record() {
    setMessage(null);
    startSaving(async () => {
      const res = await recordEstimateContract({ estimateId: props.estimateId, contractDate, paymentTerms: terms });
      if (!res.ok) {
        setMessage({ tone: "error", text: res.error });
        return;
      }
      setMessage({
        tone: "ok",
        text: res.projectCreated
          ? "契約を記録し、見積を「受注」にしました。案件も作りました(案件一覧・手配表・日報で選べます)。"
          : "契約を記録し、見積を「受注」にしました。紐づいた案件の請負金額と工期を合わせました。",
        projectId: res.projectId,
      });
      router.refresh();
    });
  }

  const th = "w-[9em] border border-[#9aa6b2] bg-[#eef2f6] px-2 py-1.5 text-left font-bold text-[#333] align-top whitespace-nowrap";
  const td = "border border-[#9aa6b2] px-2 py-1.5";
  const period = props.workStart || props.workEnd ? `着手 ${jpLongDateClient(props.workStart)} 〜 完成 ${jpLongDateClient(props.workEnd)}` : "(工期が未入力です)";

  return (
    <>
      <section data-print-hide aria-label="契約の内容" className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <label className="block text-[12px] font-medium text-slate-700">
            契約日
            <input type="date" value={contractDate} onChange={(e) => setContractDate(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
          <label className="block text-[12px] font-medium text-slate-700 md:col-span-2">
            支払条件
            <select value={termsChoice} onChange={(e) => setTermsChoice(e.target.value)} className={`${inputCls} mt-1`}>
              {PAYMENT_TERMS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
              <option value={OTHER}>その他(手入力)</option>
            </select>
            {termsChoice === OTHER && (
              <input
                value={customTerms}
                maxLength={MAX_PAYMENT_TERMS_LENGTH}
                onChange={(e) => setCustomTerms(e.target.value)}
                placeholder="例: 月末締め翌月末払い"
                aria-label="支払条件(手入力)"
                className={`${inputCls} mt-1`}
              />
            )}
          </label>
          <div className="flex items-end">
            {props.accepted && props.recorded ? (
              <button
                type="button"
                onClick={record}
                disabled={saving || !props.canRecord || !terms}
                className="w-full rounded-md border border-emerald-600 bg-white px-3 py-2.5 text-[13px] font-bold text-emerald-800 hover:bg-emerald-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "記録しています…" : "契約の内容を更新する"}
              </button>
            ) : (
              <button
                type="button"
                onClick={record}
                disabled={saving || !props.canRecord || !terms}
                className="w-full rounded-md bg-emerald-700 px-3 py-2.5 text-[13px] font-bold text-white hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "記録しています…" : "契約を記録して受注にする"}
              </button>
            )}
          </div>
        </div>
        <p className="mt-2 text-[12px] text-slate-600">
          見積書の金額・工事名・工期をそのまま差し込んでいます。収入印紙の目安:
          {stamp === null ? (
            <b className="ml-1">契約日が 2027 年 4 月以降のため、税務署に確認してください</b>
          ) : (
            <b className="ml-1">
              {stamp.yen === 0 ? "不要" : n0(stamp.yen)}(税抜 {n0(props.subtotalYen)}・{stamp.note})
            </b>
          )}
          。条文はサンプルで、御社の雛形が届いたら差し替えます。
        </p>
        {props.accepted && props.recorded && !message && (
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-[12px] font-bold text-emerald-900">
            <CircleCheck className="h-4 w-4" aria-hidden />
            契約済・受注
            {props.projectId && (
              <Link href={`/pc/projects/${props.projectId}`} className="ml-1 underline">
                案件を見る
              </Link>
            )}
          </p>
        )}
        {message && (
          <p
            role={message.tone === "error" ? "alert" : "status"}
            className={`mt-2 flex items-start gap-2 rounded-md border px-3 py-2 text-[12px] font-bold ${
              message.tone === "error" ? "border-rose-300 bg-rose-50 text-rose-800" : "border-emerald-300 bg-emerald-50 text-emerald-900"
            }`}
          >
            {message.tone === "error" ? <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden /> : <CircleCheck className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />}
            <span>
              {message.text}
              {message.projectId && (
                <Link href={`/pc/projects/${message.projectId}`} className="ml-1 underline">
                  案件を見る
                </Link>
              )}
            </span>
          </p>
        )}
      </section>

      <article
        aria-label="工事請負契約書"
        className="mx-auto w-full max-w-[860px] rounded border border-slate-300 bg-white p-[clamp(18px,5vw,56px)] text-[14px] leading-[1.8] text-[#1a1a1a] shadow-[0_2px_10px_rgba(20,40,70,0.08)] print:max-w-none print:border-0 print:p-0 print:shadow-none"
      >
        <h2 className="mb-5 border-b-[3px] border-double border-[#1a1a1a] pb-2 text-center text-[26px] font-black tracking-[0.3em]">工事請負契約書</h2>
        <p>
          注文者 <b>{props.customerName}</b>(以下「甲」という)と請負者 <b>{props.companyName || "(会社名が未設定です)"}</b>(以下「乙」という)は、次の工事について請負契約を締結する。
        </p>
        <table className="my-3.5 w-full border-collapse text-[13px]">
          <tbody>
            <tr>
              <th scope="row" className={th}>
                1. 工事名
              </th>
              <td className={td}>{props.title}</td>
            </tr>
            <tr>
              <th scope="row" className={th}>
                2. 工事場所
              </th>
              <td className={td}>{props.siteAddress || "(工事場所が未入力です)"}</td>
            </tr>
            <tr>
              <th scope="row" className={th}>
                3. 工期
              </th>
              <td className={td}>{period}</td>
            </tr>
            <tr>
              <th scope="row" className={th}>
                4. 請負代金
              </th>
              <td className={td}>
                <b className="text-[17px] tabular-nums">{n0(props.totalYen)}</b>(うち取引に係る消費税額 {n0(props.taxYen)})
              </td>
            </tr>
            <tr>
              <th scope="row" className={th}>
                5. 支払方法
              </th>
              <td className={td}>{terms || "(支払条件が未入力です)"}</td>
            </tr>
            <tr>
              <th scope="row" className={th}>
                6. 根拠見積
              </th>
              <td className={td}>
                見積書 No.{props.estimateNo ?? "—"}({jpLongDateClient(props.issueDate)})
              </td>
            </tr>
          </tbody>
        </table>
        <ol className="m-0 list-decimal pl-[1.4em]">
          {SAMPLE_CLAUSES.map((c) => (
            <li key={c} className="my-1">
              {c}
            </li>
          ))}
        </ol>
        <p className="mt-4">本契約の証として本書 2 通を作成し、甲乙記名押印のうえ各 1 通を保有する。</p>
        <p className="text-right">{jpLongDateClient(contractDate)}</p>
        <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2 print:grid-cols-2">
          <div className="border-t border-[#1a1a1a] pt-2 leading-[1.9]">
            甲(注文者)
            <br />
            <b>{props.customerName}</b>
            <br />
            代表者　　　　　　　　　　印
          </div>
          <div className="border-t border-[#1a1a1a] pt-2 leading-[1.9]">
            乙(請負者)
            <br />
            {props.companyAddress && (
              <>
                <span className="text-[12px]">{props.companyAddress}</span>
                <br />
              </>
            )}
            <b>{props.companyName || "(会社名が未設定です)"}</b>
            <br />
            {props.representative || "代表者"}　　　　　　印
          </div>
        </div>
      </article>
    </>
  );
}
