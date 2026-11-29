import Link from "next/link";
import { EmptyNote } from "./EmptyNote";

type Notice = { id: string; title: string; createdAt: string; href: string | null };

const dateFormat = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric" });

/** 自分あての未読の通知(新しい順) */
export function NoticesPanel({ notices, unreadCount }: { notices: Notice[]; unreadCount: number }) {
  return (
    <div className="flex h-full flex-col">
      {notices.length === 0 ? (
        <EmptyNote>未読のお知らせはありません</EmptyNote>
      ) : (
        <ul className="min-w-0 flex-1 divide-y divide-slate-100">
          {notices.map((n) => (
            <li key={n.id} className="flex items-center gap-2 py-1">
              <span className="w-[44px] flex-shrink-0 text-[11px] tabular-nums text-slate-500">
                {dateFormat.format(new Date(n.createdAt))}
              </span>
              <Link
                href={n.href ?? "/pc/notifications"}
                className="min-w-0 flex-1 truncate text-[11px] font-medium text-slate-800 hover:underline"
              >
                {n.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link href="/pc/notifications" className="mt-1 self-end text-[11px] font-bold text-blue-700 hover:underline">
        通知をすべて見る{unreadCount > notices.length ? `(未読 ${unreadCount}件)` : ""} ›
      </Link>
    </div>
  );
}
