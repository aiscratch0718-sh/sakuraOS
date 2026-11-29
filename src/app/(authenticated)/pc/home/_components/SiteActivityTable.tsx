import Link from "next/link";
import type { SiteActivityRow } from "@/features/dashboard/queries";
import { EmptyNote } from "./EmptyNote";

/**
 * 現場別の稼働。進捗率は元になるデータが無いため出さず、実データで分かるものだけを出す:
 * 今日の手配(割当 / 必要)、今日の日報の人数、今月の作業時間。
 */
export function SiteActivityTable({ rows }: { rows: SiteActivityRow[] }) {
  if (rows.length === 0) return <EmptyNote>進行中の案件がありません</EmptyNote>;
  return (
    <table className="w-full table-fixed text-[11px] text-slate-700">
      <caption className="sr-only">現場別の稼働</caption>
      <colgroup>
        <col />
        <col style={{ width: "60px" }} />
        <col style={{ width: "40px" }} />
        <col style={{ width: "52px" }} />
      </colgroup>
      <thead className="text-slate-500">
        <tr className="border-b border-slate-100">
          <th scope="col" className="px-1 pb-1 text-left font-bold">
            現場
          </th>
          <th scope="col" className="px-1 pb-1 text-right font-bold">
            今日の手配
          </th>
          <th scope="col" className="px-1 pb-1 text-right font-bold">
            日報
          </th>
          <th scope="col" className="px-1 pb-1 text-right font-bold">
            今月
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((r) => {
          const short = r.todaySchedule !== null && r.todaySchedule.assigned < r.todaySchedule.required;
          return (
            <tr key={r.id} className="transition-colors hover:bg-slate-50">
              <td className="px-1 py-1">
                <Link
                  href={`/pc/projects/${r.id}`}
                  className="block truncate font-medium text-slate-900 hover:underline"
                  title={r.name}
                >
                  {r.name}
                </Link>
              </td>
              <td className={`whitespace-nowrap px-1 py-1 text-right tabular-nums ${short ? "font-bold text-red-700" : ""}`}>
                {r.todaySchedule ? `${r.todaySchedule.assigned}/${r.todaySchedule.required}名` : "—"}
                {short && <span className="sr-only">(不足)</span>}
              </td>
              <td className="whitespace-nowrap px-1 py-1 text-right tabular-nums">{r.todayReported}名</td>
              <td className="whitespace-nowrap px-1 py-1 text-right tabular-nums">
                {Math.round(r.monthHours * 10) / 10}h
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
