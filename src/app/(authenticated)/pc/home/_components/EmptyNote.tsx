import type { ReactNode } from "react";

/** データがまだ無いときの表示。見本の数字で埋めず、「無い」ことをそのまま伝える */
export function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex h-full min-h-[48px] items-center justify-center px-2 text-center text-[11px] leading-relaxed text-slate-500">
      {children}
    </p>
  );
}
