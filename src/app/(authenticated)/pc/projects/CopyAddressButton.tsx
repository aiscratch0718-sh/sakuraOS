"use client";

import { useState } from "react";

/** 現場住所をクリップボードへ写すボタン(クラフトバンクの「住所をコピー」と同じ役割) */
export function CopyAddressButton({ address }: { address: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setState("done");
    } catch {
      setState("failed");
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      className="rounded border border-line bg-white px-2 py-0.5 text-[11px] font-bold text-ink-2 hover:bg-graybg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      <span aria-live="polite">
        {state === "done" ? "コピーしました" : state === "failed" ? "コピーできませんでした" : "住所をコピー"}
      </span>
    </button>
  );
}
