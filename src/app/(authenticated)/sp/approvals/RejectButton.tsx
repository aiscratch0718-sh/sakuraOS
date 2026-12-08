"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rejectReport3 } from "@/features/report3/actions/reject";

/**
 * モバイル(/sp/approvals)向けの差戻しボタン。
 * 折りたたみ式で理由を入力させる。承認ボタンと並列に並ぶ想定。
 *
 * 開いたときの理由の欄は、親が横並び(flex-wrap)でも、幅いっぱいでボタンの下の段に出る
 * (ボタンの列の中に開くと、となりのボタンが細長くつぶれるため)。
 */
export function RejectButton({
  entryId,
  className = "",
}: {
  entryId: string;
  className?: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();
  const errorId = `${fieldId}-error`;

  function handleSubmit() {
    if (!reason.trim()) {
      setError("差戻し理由を入力してください。");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await rejectReport3(entryId, reason.trim());
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(false);
      setReason("");
      router.refresh();
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`bg-red-bg text-red border border-red/30 py-2 px-3 rounded-btn text-[12px] font-bold whitespace-nowrap ${className}`}
      >
        差戻し
      </button>
    );
  }

  return (
    <div className="panel-pad bg-red-bg/30 border-red/30 order-last basis-full w-full">
      <label htmlFor={fieldId} className="block text-[11px] font-bold text-red mb-1">
        差戻し理由
      </label>
      <textarea
        id={fieldId}
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
          // 打ち始めたら、前のエラーの文は消す
          if (error) setError(null);
        }}
        rows={3}
        autoFocus
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        placeholder="例: 作業時間が現場長の記録と異なります。"
        className="input text-[12px]"
      />
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-[11px] text-red font-bold">
          {error}
        </p>
      )}
      <div className="flex gap-2 mt-2">
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setReason("");
            setError(null);
          }}
          className="btn-ghost py-2 px-3 text-[12px] flex-1"
        >
          キャンセル
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={isPending}
          className="bg-red text-white px-3 py-2 rounded-btn text-[12px] font-bold flex-1 disabled:opacity-50"
        >
          {isPending ? "..." : "差戻す"}
        </button>
      </div>
    </div>
  );
}
