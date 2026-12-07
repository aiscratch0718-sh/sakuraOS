"use client";

/**
 * 完工の比較の、押す所だけ(最終原価の確定・その取り消し)。
 *
 * - 確定も取り消しも 2 回押し(1 回目で確かめる)
 * - 確定する数字はここから送らない。送るのは 振り返りのメモだけ(数字は DB の関数が数え直す)
 */
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Lock, LockOpen } from "lucide-react";
import { confirmProjectCompletion, reopenProjectCompletion } from "@/features/project-completion/actions";
import { MAX_COMPLETION_NOTE_LENGTH } from "@/features/project-completion/calc";

const primaryBtn =
  "inline-flex items-center gap-1.5 rounded-md bg-[#1a3a6a] px-3.5 py-2 text-[13px] font-bold text-white hover:bg-[#13304f] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const subBtn =
  "inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-[13px] font-bold text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50";

export function CompletionControls({
  projectId,
  confirmed,
  openChangeCount,
}: {
  projectId: string;
  confirmed: { at: string; note: string } | null;
  openChangeCount: number;
}) {
  const router = useRouter();
  const noteId = useId();
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (kind: "confirm" | "reopen") =>
    startTransition(async () => {
      setError(null);
      setMessage(null);
      const res = kind === "confirm" ? await confirmProjectCompletion({ projectId, note }) : await reopenProjectCompletion({ projectId });
      setAsking(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setMessage(
        kind === "confirm"
          ? res.alreadyDone
            ? "すでに確定されていました。確定した時点の数字を出しています。"
            : "最終原価を確定しました。"
          : "確定を取り消しました。いまの数字での下書きに戻っています。",
      );
      if (kind === "reopen") setNote(confirmed?.note ?? "");
      router.refresh();
    });

  return (
    <section aria-labelledby={`${noteId}-title`} className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <h2 id={`${noteId}-title`} className="text-[14px] font-black text-slate-950">
        {confirmed ? "振り返りのメモ" : "最終原価を確定する"}
      </h2>
      {error && (
        <p role="alert" className="mt-2 flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-[12px] font-bold text-rose-900">
          <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="mt-2 flex items-start gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-[12px] font-bold text-emerald-900">
          <CircleCheck className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          {message}
        </p>
      )}

      {confirmed ? (
        <>
          <p className="mt-2 whitespace-pre-wrap text-[13px] text-slate-900">{confirmed.note || "メモはありません。"}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
            {asking ? (
              <>
                <span className="text-[12px] font-bold text-slate-800">確定を取り消して、いまの数字での下書きに戻します。よろしいですか?(取り消した数字は記録に残ります)</span>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-md bg-rose-700 px-3 py-2 text-[13px] font-bold text-white hover:bg-rose-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 disabled:opacity-50"
                  disabled={pending}
                  onClick={() => run("reopen")}
                >
                  {pending ? "取り消しています…" : "取り消す"}
                </button>
                <button type="button" className={subBtn} disabled={pending} onClick={() => setAsking(false)}>
                  やめる
                </button>
              </>
            ) : (
              <>
                <button type="button" className={subBtn} disabled={pending} onClick={() => setAsking(true)}>
                  <LockOpen className="h-4 w-4" aria-hidden />
                  確定を取り消す
                </button>
                <span className="text-[12px] text-slate-600">あとから請求が届いたときは、取り消してから、もう一度確定してください。</span>
              </>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="mt-1 text-[12px] text-slate-600">
            確定すると、上の 4 つの時点の数字をその時点の写しとして残します。あとから日報や請求が増えても、確定した数字は変わりません(取り消せば、やり直せます)。
          </p>
          {openChangeCount > 0 && (
            <p role="note" className="mt-2 flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-[12px] text-rose-900">
              <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
              追加工事の台帳に、まだ合意していない行が {openChangeCount} 件あります。その分の追加請求は、売上に入りません。先に金額を決めてから確定するのがおすすめです。
            </p>
          )}
          <label htmlFor={noteId} className="mt-3 block text-[11px] font-bold text-slate-700">
            振り返りのメモ(どこで差が出たか、次の見積に生かすこと。空でもかまいません)
          </label>
          <textarea
            id={noteId}
            rows={3}
            maxLength={MAX_COMPLETION_NOTE_LENGTH}
            placeholder="例: 材料は単価の改定で予算を超えた。次の見積では、ステンレスの単価を最新の原価表で見直す"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[13px] text-slate-950 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {asking ? (
              <>
                <span className="text-[12px] font-bold text-slate-800">いまの数字で、最終原価を確定します。よろしいですか?</span>
                <button type="button" className={primaryBtn} disabled={pending} onClick={() => run("confirm")}>
                  {pending ? "確定しています…" : "確定する"}
                </button>
                <button type="button" className={subBtn} disabled={pending} onClick={() => setAsking(false)}>
                  やめる
                </button>
              </>
            ) : (
              <button type="button" className={primaryBtn} disabled={pending} onClick={() => setAsking(true)}>
                <Lock className="h-4 w-4" aria-hidden />
                最終原価を確定する
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
