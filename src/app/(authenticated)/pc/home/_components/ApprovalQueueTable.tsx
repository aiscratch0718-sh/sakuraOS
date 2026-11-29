import Link from "next/link";
import type { ApprovalRow } from "@/features/dashboard/queries";
import { elapsedLabel } from "@/features/dashboard/metrics";
import { EmptyNote } from "./EmptyNote";

/** 承認待ちの日報(提出が古い順)。金額などの見本の列は持たない */
export function ApprovalQueueTable({ rows, total }: { rows: ApprovalRow[]; total: number }) {
  if (rows.length === 0) return <EmptyNote>承認待ちの日報はありません</EmptyNote>;
  return (
    <table className="w-full table-fixed text-[11px] text-slate-700">
      <caption className="sr-only">
        承認待ちの日報(全 {total}件のうち {rows.length}件)
      </caption>
      <colgroup>
        <col style={{ width: "92px" }} />
        <col />
        <col style={{ width: "64px" }} />
        <col style={{ width: "64px" }} />
      </colgroup>
      <thead className="text-slate-500">
        <tr className="border-b border-slate-100">
          <th scope="col" className="px-1 pb-1 text-left font-bold">
            提出者
          </th>
          <th scope="col" className="px-1 pb-1 text-left font-bold">
            現場
          </th>
          <th scope="col" className="px-1 pb-1 text-left font-bold">
            作業日
          </th>
          <th scope="col" className="px-1 pb-1 text-right font-bold">
            提出
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((r) => (
          <tr key={r.id} className="transition-colors hover:bg-slate-50">
            <td className="truncate px-1 py-1 font-medium text-slate-900" title={r.applicant}>
              {r.applicant}
            </td>
            <td className="px-1 py-1">
              <Link href="/pc/approvals" className="block truncate hover:underline" title={r.projectName}>
                {r.projectName}
              </Link>
            </td>
            <td className="whitespace-nowrap px-1 py-1 tabular-nums">
              {Number(r.workDate.slice(5, 7))}/{Number(r.workDate.slice(8))}
            </td>
            <td
              className={`whitespace-nowrap px-1 py-1 text-right ${r.stale ? "font-bold text-red-700" : "text-slate-500"}`}
            >
              {elapsedLabel(r.submittedAt)}
              {r.stale && <span className="sr-only">(滞留)</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
