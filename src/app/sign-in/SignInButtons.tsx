"use client";

import { useFormStatus } from "react-dom";
import { LoaderCircle } from "lucide-react";

/**
 * サインイン画面のボタン。
 * 押した瞬間に「押した」と分かるようにする(2026-11-29 畠中様の指摘:
 * ログインを押した後の反応が遅く、押した感がない)。
 *  - 押している間: 少し沈む(active)
 *  - 送信中: 押したボタンに回る印と「ログイン中…」、ほかのボタンは押せない(二重押しの防止)
 * useFormStatus は、同じ <form> の送信中かどうかと、送られた内容を教えてくれる。
 */

export function QuickButton({
  role,
  emoji,
  label,
  highlight,
}: {
  role: string;
  emoji: string;
  label: string;
  highlight?: boolean;
}) {
  const { pending, data } = useFormStatus();
  const mine = pending && data?.get("role") === role;

  return (
    <button
      type="submit"
      name="role"
      value={role}
      disabled={pending}
      aria-busy={mine}
      className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-btn border-2 text-[12px] font-bold transition active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-wait ${
        mine
          ? "border-blue bg-blue text-white"
          : highlight
            ? "border-purple bg-purple-bg text-purple hover:bg-purple/10 disabled:opacity-50"
            : "border-line bg-white text-ink-2 hover:border-blue hover:bg-blue-bg/30 disabled:opacity-50"
      }`}
    >
      <span className="text-[16px]" aria-hidden>
        {emoji}
      </span>
      <span className="flex-1 text-left">{mine ? "ログイン中…" : label}</span>
      {mine ? (
        <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
      ) : (
        <span className="text-[10px] opacity-60" aria-hidden>
          →
        </span>
      )}
    </button>
  );
}

export function SubmitButton({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="btn-primary w-full mt-2 py-3 inline-flex items-center justify-center gap-2 transition active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-wait disabled:opacity-80"
    >
      {pending && <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}
      {pending ? "サインイン中…" : children}
    </button>
  );
}
