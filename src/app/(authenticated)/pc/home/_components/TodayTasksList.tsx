import Link from "next/link";
import { CircleAlert, CircleCheck } from "lucide-react";
import type { DashboardTask } from "@/features/dashboard/queries";
import { EmptyNote } from "./EmptyNote";

const TAG_STYLE: Record<DashboardTask["tag"], string> = {
  必須: "border-red-300 text-red-700",
  確認: "border-orange-300 text-orange-700",
  対応: "border-blue-300 text-blue-700",
};

/** 今日のやること。実際に対応が要るものだけを並べる(0 件のものは出さない) */
export function TodayTasksList({ tasks }: { tasks: DashboardTask[] }) {
  if (tasks.length === 0) {
    return (
      <EmptyNote>
        <CircleCheck className="mr-1 inline h-4 w-4 text-emerald-600" aria-hidden />
        今日、対応が必要なものはありません
      </EmptyNote>
    );
  }
  return (
    <ul className="divide-y divide-slate-100">
      {tasks.map((t) => (
        <li key={t.key}>
          <Link
            href={t.href}
            className="flex min-h-[32px] items-center gap-1.5 rounded-md px-1 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <CircleAlert
              className={`h-[14px] w-[14px] flex-shrink-0 ${t.tag === "必須" ? "text-red-500" : "text-slate-400"}`}
              aria-hidden
            />
            <span className={`flex-shrink-0 rounded border px-1.5 py-0 text-[10px] font-bold ${TAG_STYLE[t.tag]}`}>
              {t.tag}
            </span>
            <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-slate-800">{t.label}</span>
            <span className="whitespace-nowrap text-[11px] font-bold tabular-nums text-slate-700">
              {t.count}
              {t.unit}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
