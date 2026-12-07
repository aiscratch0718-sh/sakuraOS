"use client";

/**
 * 追加工事・仕様変更の台帳(一覧 + 1 行を足す・直すフォーム)。
 *
 * - 1 行に 追加原価 と 追加請求額 を並べ、差額と合意状況を見せる
 * - 請求額が決まっていない行は、色だけでなく「未定」の文字でも示す
 * - 新しい行の id は、フォームを開いた時にこの画面で決める(保存を 2 回押しても 1 行のまま)
 * - 消すのは 2 回押し(1 回目で確かめる)。消した内容は監査ログに残る
 */
import { useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteProjectChangeOrder, saveProjectChangeOrder } from "@/features/project-change-orders/actions";
import {
  AGREEMENT_STATUSES,
  AGREEMENT_STATUS_LABEL,
  CHANGE_KINDS,
  CHANGE_KIND_LABEL,
  MAX_CHANGE_NOTE_LENGTH,
  MAX_CHANGE_TITLE_LENGTH,
  changeDiffYen,
  summarizeChangeOrders,
  type AgreementStatus,
  type ChangeKind,
  type ChangeOrder,
} from "@/features/project-change-orders/calc";
import { BUDGET_CATEGORIES, BUDGET_CATEGORY_LABEL, signedYen, type BudgetCategory } from "@/features/project-budgets/calc";

const yen = (n: number) => `¥${Math.round(n).toLocaleString("ja-JP")}`;
const n0 = (n: number) => Math.round(n).toLocaleString("ja-JP");
/** 請求が原価より少なければ赤、多ければ緑(符号の文字も必ず付ける) */
const diffTone = (n: number) => (n < 0 ? "text-rose-700" : n > 0 ? "text-emerald-700" : "text-slate-500");
const dateLabel = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.replaceAll("-", "/") : "—");

const primaryBtn =
  "inline-flex items-center gap-1.5 rounded-md bg-[#1a3a6a] px-3.5 py-2 text-[13px] font-bold text-white hover:bg-[#13304f] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const subBtn =
  "inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-[13px] font-bold text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50";
const rowBtn =
  "inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50";
const inputCls =
  "w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[13px] text-slate-950 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 aria-[invalid=true]:border-rose-600 disabled:bg-slate-100 disabled:text-slate-500";
const labelCls = "block text-[11px] font-bold text-slate-700";

const STATUS_BADGE: Record<AgreementStatus, string> = {
  pending: "border-amber-300 bg-amber-50 text-amber-900",
  agreed: "border-emerald-300 bg-emerald-50 text-emerald-900",
  declined: "border-slate-300 bg-slate-100 text-slate-700",
};

type Draft = {
  id: string;
  /** 直している行の番号。新しい行は null */
  seq: number | null;
  kind: ChangeKind;
  title: string;
  category: BudgetCategory;
  occurredOn: string;
  cost: string;
  billing: string;
  status: AgreementStatus;
  note: string;
};

/** 入力欄の文字を円にする。空は null、数字でなければ NaN */
const parseYen = (s: string): number | null => (s.trim() === "" ? null : Number(s));

export function ChangeOrderLedger({
  projectId,
  contractYen,
  rows,
  today,
}: {
  projectId: string;
  contractYen: number | null;
  rows: ChangeOrder[];
  today: string;
}) {
  const router = useRouter();
  const formId = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const summary = useMemo(() => summarizeChangeOrders(rows), [rows]);

  const openForm = (next: Draft) => {
    setDraft(next);
    setError(null);
    setFieldErrors({});
    setMessage(null);
    setConfirmDeleteId(null);
    // フォームが出たあとに、最初の欄へ移る(キーボードだけでも続けて入力できるように)
    requestAnimationFrame(() => titleRef.current?.focus());
  };
  const openNew = () =>
    openForm({ id: crypto.randomUUID(), seq: null, kind: "additional", title: "", category: "labor", occurredOn: today, cost: "", billing: "", status: "pending", note: "" });
  const openEdit = (r: ChangeOrder) =>
    openForm({
      id: r.id,
      seq: r.seq,
      kind: r.kind,
      title: r.title,
      category: r.category,
      occurredOn: r.occurredOn,
      cost: String(r.costYen),
      billing: r.billingYen === null ? "" : String(r.billingYen),
      status: r.status,
      note: r.note,
    });
  const patch = (part: Partial<Draft>) => setDraft((prev) => (prev ? { ...prev, ...part } : prev));

  const save = () => {
    if (!draft) return;
    startTransition(async () => {
      setError(null);
      setFieldErrors({});
      setMessage(null);
      const cost = parseYen(draft.cost);
      const billing = draft.status === "declined" ? 0 : parseYen(draft.billing);
      const res = await saveProjectChangeOrder({
        projectId,
        id: draft.id,
        kind: draft.kind,
        title: draft.title,
        category: draft.category,
        occurredOn: draft.occurredOn,
        costYen: cost === null ? Number.NaN : cost,
        billingYen: billing,
        status: draft.status,
        note: draft.note,
      });
      if (!res.ok) {
        setError(res.error);
        setFieldErrors(res.fieldErrors ?? {});
        return;
      }
      setMessage(draft.seq === null ? "台帳に 1 行を足しました。" : `No.${draft.seq} を直しました。`);
      setDraft(null);
      router.refresh();
    });
  };

  const remove = (r: ChangeOrder) =>
    startTransition(async () => {
      setError(null);
      setMessage(null);
      const res = await deleteProjectChangeOrder({ projectId, id: r.id });
      setConfirmDeleteId(null);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (draft?.id === r.id) setDraft(null);
      setMessage(`No.${r.seq}「${r.title}」を消しました。`);
      router.refresh();
    });

  const th = "border-b border-slate-300 px-2 py-1.5 text-[11px] font-bold text-slate-700 whitespace-nowrap";
  const td = "border-b border-slate-200 px-2 py-2 align-middle text-[12px]";
  const tdNum = `${td} text-right tabular-nums whitespace-nowrap`;
  const fe = (k: string) => fieldErrors[k];
  const errId = (k: string) => `${formId}-${k}-error`;
  const draftBillingDisabled = draft?.status === "declined";

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-[12px] font-bold text-rose-900">
          <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="flex items-start gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-[12px] font-bold text-emerald-900">
          <CircleCheck className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          {message}
        </p>
      )}
      {summary.undecidedCount > 0 && (
        <p role="note" className="flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-[12px] text-rose-900">
          <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          <span>
            <strong>請求額が未定の行が {summary.undecidedCount} 件あります</strong>(追加原価 {yen(summary.undecidedCostYen)})。金額が決まらないまま工事が進むと、原価だけが増えます。元請けと金額を決めたら、ここに入れてください。
          </span>
        </p>
      )}

      {/* ---------- 上の 4 つの数字 ---------- */}
      <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Figure label="件数" value={`${summary.count} 件`} sub={`合意済み ${summary.agreedCount}・協議中 ${summary.pendingCount + summary.undecidedCount}・請求しない ${summary.declinedCount}`} />
        <Figure label="追加原価の合計" value={yen(summary.costYen)} sub={summary.declinedCount > 0 ? `うち自社負担 ${yen(summary.declinedCostYen)}` : "見込みの原価"} />
        <Figure
          label="合意済みの追加請求(税抜)"
          value={yen(summary.agreedBillingYen)}
          sub={summary.agreedCount > 0 ? `原価との差 ${signedYen(summary.agreedDiffYen)} 円` : "合意済みの行はまだありません"}
          subTone={summary.agreedCount > 0 ? diffTone(summary.agreedDiffYen) : undefined}
          strong
        />
        <Figure
          label="まだ合意していない分"
          value={`${summary.pendingCount + summary.undecidedCount} 件`}
          sub={
            summary.pendingCount + summary.undecidedCount === 0
              ? "ありません"
              : `金額あり ${yen(summary.pendingBillingYen)}・未定 ${summary.undecidedCount} 件`
          }
          subTone={summary.undecidedCount > 0 ? "text-rose-700" : undefined}
        />
      </dl>

      {/* ---------- 台帳 ---------- */}
      <section aria-labelledby={`${formId}-table-title`} className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
          <h2 id={`${formId}-table-title`} className="text-[14px] font-black text-slate-950">
            台帳
          </h2>
          <button type="button" className={primaryBtn} disabled={pending} onClick={openNew}>
            <Plus className="h-4 w-4" aria-hidden />
            1 行を足す
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-slate-600">
            まだ 1 行もありません。追加工事や仕様変更が出たら、「1 行を足す」から、追加原価と追加請求額を対で残してください。請求額が決まっていなくても、先に残せます。
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] border-collapse">
              <caption className="sr-only">追加工事・仕様変更の一覧(追加原価・追加請求額・差額・合意状況)</caption>
              <thead className="bg-slate-50">
                <tr>
                  <th scope="col" className={`${th} text-right`}>No.</th>
                  <th scope="col" className={`${th} min-w-[220px] text-left`}>件名</th>
                  <th scope="col" className={`${th} text-left`}>種類</th>
                  <th scope="col" className={`${th} text-left`}>費目</th>
                  <th scope="col" className={`${th} text-left`}>発生日</th>
                  <th scope="col" className={`${th} border-l border-slate-300 text-right`}>追加原価</th>
                  <th scope="col" className={`${th} text-right`}>追加請求額</th>
                  <th scope="col" className={`${th} text-right`}>差額</th>
                  <th scope="col" className={`${th} border-l border-slate-300 text-left`}>合意状況</th>
                  <th scope="col" className={`${th} text-left`}>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const diff = changeDiffYen(r);
                  const undecided = r.billingYen === null;
                  return (
                    <tr key={r.id} className={undecided ? "bg-rose-50/60" : draft?.id === r.id ? "bg-blue-50/50" : undefined}>
                      <td className={`${tdNum} text-slate-600`}>{r.seq}</td>
                      <th scope="row" className={`${td} text-left font-normal`}>
                        <span className="font-bold text-slate-950">{r.title}</span>
                        {r.note && <span className="block text-[11px] text-slate-600">{r.note}</span>}
                      </th>
                      <td className={`${td} whitespace-nowrap text-slate-800`}>{CHANGE_KIND_LABEL[r.kind]}</td>
                      <td className={`${td} whitespace-nowrap text-slate-800`}>{BUDGET_CATEGORY_LABEL[r.category]}</td>
                      <td className={`${td} whitespace-nowrap tabular-nums text-slate-800`}>{dateLabel(r.occurredOn)}</td>
                      <td className={`${tdNum} border-l border-slate-200 font-bold text-slate-950`}>{n0(r.costYen)}</td>
                      <td className={`${tdNum} font-bold ${undecided ? "text-rose-700" : "text-slate-950"}`}>
                        {undecided ? <span className="rounded border border-rose-300 bg-white px-1.5 py-0.5 text-[11px]">未定</span> : n0(r.billingYen ?? 0)}
                      </td>
                      <td className={`${tdNum} font-bold ${diff === null ? "text-slate-500" : diffTone(diff)}`}>{diff === null ? "—" : signedYen(diff)}</td>
                      <td className={`${td} border-l border-slate-200`}>
                        <span className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-bold ${STATUS_BADGE[r.status]}`}>
                          {AGREEMENT_STATUS_LABEL[r.status]}
                        </span>
                      </td>
                      <td className={`${td} whitespace-nowrap`}>
                        {confirmDeleteId === r.id ? (
                          <span className="flex items-center gap-1.5">
                            <button
                              type="button"
                              className="inline-flex items-center gap-1 rounded bg-rose-700 px-2 py-1 text-[11px] font-bold text-white hover:bg-rose-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-1 disabled:opacity-50"
                              disabled={pending}
                              onClick={() => remove(r)}
                            >
                              本当に消す
                            </button>
                            <button type="button" className={rowBtn} disabled={pending} onClick={() => setConfirmDeleteId(null)}>
                              やめる
                            </button>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1.5">
                            <button type="button" className={rowBtn} disabled={pending} onClick={() => openEdit(r)} aria-label={`No.${r.seq} ${r.title} を直す`}>
                              <Pencil className="h-3 w-3" aria-hidden />
                              直す
                            </button>
                            <button type="button" className={rowBtn} disabled={pending} onClick={() => setConfirmDeleteId(r.id)} aria-label={`No.${r.seq} ${r.title} を消す`}>
                              <Trash2 className="h-3 w-3" aria-hidden />
                              消す
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50">
                  <th scope="row" colSpan={5} className="px-2 py-2 text-left text-[13px] font-black text-slate-950">
                    合計
                  </th>
                  <td className="border-l border-slate-300 px-2 py-2 text-right text-[13px] font-black tabular-nums text-slate-950">{n0(summary.costYen)}</td>
                  <td className="px-2 py-2 text-right text-[13px] font-black tabular-nums text-slate-950">{n0(summary.agreedBillingYen + summary.pendingBillingYen)}</td>
                  <td colSpan={3} className="px-2 py-2 text-[11px] text-slate-600">
                    請求額の合計は、金額が入っている行だけです(未定 {summary.undecidedCount} 件は入っていません)。
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="px-4 py-2 text-[11px] text-slate-600">
          差額 = 追加請求額 − 追加原価。請求が原価より少ないと −(赤)、多いと +(緑)で出ます。「合意済み」の追加請求額は、施工中の予実で売上に足されます
          {contractYen !== null ? `(受注金額 ${yen(contractYen)} + 合意済み ${yen(summary.agreedBillingYen)} = ${yen(contractYen + summary.agreedBillingYen)})` : ""}。
        </p>
      </section>

      {/* ---------- 足す・直す ---------- */}
      {draft && (
        <section aria-labelledby={`${formId}-form-title`} className="rounded-lg border-2 border-[#1a3a6a] bg-white">
          <h2 id={`${formId}-form-title`} className="border-b border-slate-200 px-4 py-2.5 text-[14px] font-black text-slate-950">
            {draft.seq === null ? "1 行を足す" : `No.${draft.seq} を直す`}
          </h2>
          <form
            className="grid grid-cols-1 gap-3 px-4 py-3 md:grid-cols-6"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
            noValidate
          >
            <div className="md:col-span-4">
              <label htmlFor={`${formId}-title`} className={labelCls}>
                件名
              </label>
              <input
                ref={titleRef}
                id={`${formId}-title`}
                type="text"
                required
                maxLength={MAX_CHANGE_TITLE_LENGTH}
                placeholder="例: 2 階 機械室の立管ルート変更"
                value={draft.title}
                onChange={(e) => patch({ title: e.target.value })}
                aria-invalid={!!fe("title")}
                aria-describedby={fe("title") ? errId("title") : undefined}
                className={inputCls}
              />
              {fe("title") && <p id={errId("title")} className="mt-0.5 text-[11px] font-bold text-rose-700">{fe("title")}</p>}
            </div>
            <div className="md:col-span-2">
              <label htmlFor={`${formId}-date`} className={labelCls}>
                発生日
              </label>
              <input
                id={`${formId}-date`}
                type="date"
                required
                value={draft.occurredOn}
                onChange={(e) => patch({ occurredOn: e.target.value })}
                aria-invalid={!!fe("occurredOn")}
                aria-describedby={fe("occurredOn") ? errId("occurredOn") : undefined}
                className={inputCls}
              />
              {fe("occurredOn") && <p id={errId("occurredOn")} className="mt-0.5 text-[11px] font-bold text-rose-700">{fe("occurredOn")}</p>}
            </div>

            <div className="md:col-span-2">
              <label htmlFor={`${formId}-kind`} className={labelCls}>
                種類
              </label>
              <select id={`${formId}-kind`} value={draft.kind} onChange={(e) => patch({ kind: e.target.value as ChangeKind })} className={inputCls}>
                {CHANGE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {CHANGE_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label htmlFor={`${formId}-category`} className={labelCls}>
                追加原価の主な費目
              </label>
              <select id={`${formId}-category`} value={draft.category} onChange={(e) => patch({ category: e.target.value as BudgetCategory })} className={inputCls}>
                {BUDGET_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {BUDGET_CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label htmlFor={`${formId}-status`} className={labelCls}>
                元請けとの合意
              </label>
              <select id={`${formId}-status`} value={draft.status} onChange={(e) => patch({ status: e.target.value as AgreementStatus })} className={inputCls}>
                {AGREEMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {AGREEMENT_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor={`${formId}-cost`} className={labelCls}>
                追加原価(円・見込み)
              </label>
              <input
                id={`${formId}-cost`}
                type="number"
                inputMode="numeric"
                min={0}
                step={1000}
                required
                value={draft.cost}
                onChange={(e) => patch({ cost: e.target.value })}
                aria-invalid={!!fe("costYen")}
                aria-describedby={fe("costYen") ? errId("costYen") : undefined}
                className={`${inputCls} text-right tabular-nums`}
              />
              {fe("costYen") && <p id={errId("costYen")} className="mt-0.5 text-[11px] font-bold text-rose-700">{fe("costYen")}</p>}
            </div>
            <div className="md:col-span-2">
              <label htmlFor={`${formId}-billing`} className={labelCls}>
                追加請求額(税抜・円)
              </label>
              <input
                id={`${formId}-billing`}
                type="number"
                inputMode="numeric"
                min={0}
                step={1000}
                disabled={draftBillingDisabled}
                value={draftBillingDisabled ? "0" : draft.billing}
                onChange={(e) => patch({ billing: e.target.value })}
                aria-invalid={!!fe("billingYen")}
                aria-describedby={`${formId}-billing-hint${fe("billingYen") ? ` ${errId("billingYen")}` : ""}`}
                className={`${inputCls} text-right tabular-nums`}
              />
              <p id={`${formId}-billing-hint`} className="mt-0.5 text-[11px] text-slate-600">
                {draftBillingDisabled ? "請求しないので 0 円になります。" : "まだ決まっていなければ、空のままにします(「未定」として残ります)。"}
              </p>
              {fe("billingYen") && <p id={errId("billingYen")} className="text-[11px] font-bold text-rose-700">{fe("billingYen")}</p>}
            </div>
            <div className="md:col-span-2">
              <span className={labelCls}>差額(請求 − 原価)</span>
              <DraftDiff cost={draft.cost} billing={draftBillingDisabled ? "0" : draft.billing} />
            </div>

            <div className="md:col-span-6">
              <label htmlFor={`${formId}-note`} className={labelCls}>
                メモ(誰と、いつ、どう話したか など)
              </label>
              <input
                id={`${formId}-note`}
                type="text"
                maxLength={MAX_CHANGE_NOTE_LENGTH}
                placeholder="例: 12/3 現場で所長から口頭で依頼。見積を 12/10 までに出す"
                value={draft.note}
                onChange={(e) => patch({ note: e.target.value })}
                aria-invalid={!!fe("note")}
                className={inputCls}
              />
              {fe("note") && <p className="mt-0.5 text-[11px] font-bold text-rose-700">{fe("note")}</p>}
            </div>

            <div className="flex flex-wrap items-center gap-2 md:col-span-6">
              <button type="submit" className={primaryBtn} disabled={pending}>
                {pending ? "保存しています…" : draft.seq === null ? "台帳に足す" : "直した内容を保存する"}
              </button>
              <button type="button" className={subBtn} disabled={pending} onClick={() => setDraft(null)}>
                やめる
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}

/** フォームの中で、入力に合わせて差額をその場で見せる */
function DraftDiff({ cost, billing }: { cost: string; billing: string }) {
  const c = parseYen(cost);
  const b = parseYen(billing);
  if (b === null) return <p className="mt-1.5 text-[13px] font-bold text-rose-700">未定(請求額が入っていません)</p>;
  if (c === null || !Number.isFinite(c) || !Number.isFinite(b)) return <p className="mt-1.5 text-[13px] text-slate-500">—</p>;
  const diff = Math.round(b) - Math.round(c);
  return <p className={`mt-1.5 text-[15px] font-black tabular-nums ${diffTone(diff)}`}>{signedYen(diff)} 円</p>;
}

function Figure({ label, value, sub, subTone, strong }: { label: string; value: string; sub?: string; subTone?: string; strong?: boolean }) {
  return (
    <div className={`rounded-lg border bg-white px-4 py-3 ${strong ? "border-2 border-[#1a3a6a]" : "border-slate-200"}`}>
      <dt className="text-[11px] font-bold text-slate-600">{label}</dt>
      <dd className="mt-0.5 text-[20px] font-black tabular-nums text-slate-950">{value}</dd>
      {sub && <dd className={`mt-0.5 text-[11px] font-bold ${subTone ?? "text-slate-600"}`}>{sub}</dd>}
    </div>
  );
}
