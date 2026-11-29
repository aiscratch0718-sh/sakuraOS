import Link from "next/link";
import { MapPin } from "lucide-react";
import type { SiteActivityRow } from "@/features/dashboard/queries";
import { EmptyNote } from "./EmptyNote";

/**
 * 本日の稼働現場(今日の手配か、今日の日報がある現場)。
 * 現場の位置情報(緯度・経度)が DB に無いため、地図ではなく一覧で出す。
 */
export function TodaySitesList({ rows }: { rows: SiteActivityRow[] }) {
  const active = rows.filter((r) => r.todaySchedule !== null || r.todayReported > 0);
  if (active.length === 0) return <EmptyNote>今日、手配や日報のある現場はありません</EmptyNote>;
  return (
    <ul className="flex flex-col divide-y divide-slate-100">
      {active.map((r) => (
        <li key={r.id}>
          <Link
            href={`/pc/projects/${r.id}`}
            className="flex min-h-[36px] items-center gap-2 rounded-md px-1 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <MapPin className="h-4 w-4 flex-shrink-0 text-blue-600" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-slate-900">{r.name}</span>
            <span className="whitespace-nowrap text-[11px] tabular-nums text-slate-600">
              {r.todaySchedule ? `手配 ${r.todaySchedule.assigned}/${r.todaySchedule.required}名` : "手配なし"}
              ・日報 {r.todayReported}名
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
