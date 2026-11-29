"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  Bell,
  CheckCheck,
  CircleAlert,
  ClipboardEdit,
  FileCheck,
  LoaderCircle,
  Megaphone,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { PageHeader } from "@/components/ui";
import {
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
} from "@/features/notifications/actions";
import type { NotificationItem } from "@/features/notifications/queries";

/**
 * 通知の種類の表示。category は通知を作った処理が付ける文字列で、ここに無いものは「その他」として出す。
 * 色だけで区別させないよう、種類の名前を必ず文字で併記する。
 */
const CATEGORY_META: Record<string, { label: string; icon: LucideIcon; tone: string }> = {
  approval: { label: "承認", icon: FileCheck, tone: "bg-amber-50 text-amber-700" },
  incident: { label: "安全", icon: ShieldAlert, tone: "bg-rose-50 text-rose-700" },
  report3: { label: "日報", icon: ClipboardEdit, tone: "bg-blue-50 text-blue-700" },
  qualification: { label: "資格", icon: ShieldCheck, tone: "bg-emerald-50 text-emerald-700" },
  project: { label: "案件", icon: TrendingUp, tone: "bg-sky-50 text-sky-700" },
  system: { label: "システム", icon: Megaphone, tone: "bg-slate-100 text-slate-700" },
};
const OTHER_META = { label: "その他", icon: Bell, tone: "bg-slate-100 text-slate-700" };
const metaOf = (category: string) => CATEGORY_META[category] ?? OTHER_META;

type StatusFilter = "all" | "unread" | "read";

const dateTimeFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * 通知(PC)。自分あての通知を実データで表示する。
 *
 * - 左: 一覧(検索・種類・未読/既読で絞り込み)、右: 選んだ通知の内容
 * - 通知を開くと既読になる。「未読に戻す」「すべて既読にする」もできる
 * - 既読の変更は画面に先に反映し、保存に失敗したら元に戻してエラーを出す
 *
 * 優先度(緊急・要対応)とアーカイブは、通知のデータにその情報が無いため出さない
 * (2026-11-29。それまでは見本の 18 件を表示していた)。
 */
export function NotificationsClient({
  notifications,
  total,
  failed,
}: {
  notifications: NotificationItem[];
  /** 自分あての通知の総数(一覧は新しい順に上限まで) */
  total: number;
  /** 読み込みに失敗したか */
  failed: boolean;
}) {
  const [items, setItems] = useState(notifications);
  useEffect(() => setItems(notifications), [notifications]);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, startSaving] = useTransition();

  const unreadCount = items.filter((n) => !n.readAt).length;
  // 絞り込みの「種類」は、実際に届いている通知にあるものだけを出す
  const categories = useMemo(() => Array.from(new Set(items.map((n) => n.category))), [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((n) => {
      if (categoryFilter !== "all" && n.category !== categoryFilter) return false;
      if (statusFilter === "unread" && n.readAt) return false;
      if (statusFilter === "read" && !n.readAt) return false;
      if (q && !n.title.toLowerCase().includes(q) && !n.body.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, search, categoryFilter, statusFilter]);

  const selected = items.find((n) => n.id === selectedId) ?? null;

  /** 画面に先に反映 → 保存 → 失敗したら元に戻す */
  const save = (next: NotificationItem[], run: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    const before = items;
    setItems(next);
    setError(null);
    startSaving(async () => {
      let result: { ok: true } | { ok: false; error: string };
      try {
        result = await run();
      } catch {
        result = { ok: false, error: "通信に失敗しました。もう一度お試しください。" };
      }
      if (!result.ok) {
        setItems(before);
        setError(result.error);
      }
    });
  };
  const setRead = (id: string, read: boolean) =>
    save(
      items.map((n) => (n.id === id ? { ...n, readAt: read ? new Date().toISOString() : null } : n)),
      () => (read ? markNotificationRead(id) : markNotificationUnread(id)),
    );
  const open = (n: NotificationItem) => {
    setSelectedId(n.id);
    if (!n.readAt) setRead(n.id, true);
  };
  const markAllRead = () => {
    const now = new Date().toISOString();
    save(
      items.map((n) => (n.readAt ? n : { ...n, readAt: now })),
      markAllNotificationsRead,
    );
  };

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-slate-50">
      <main className="flex flex-1 flex-col gap-3 px-4 py-3">
        <PageHeader
          breadcrumbs={[{ label: "ホーム", href: "/pc/home" }, { label: "通知" }]}
          icon={Bell}
          title="通知"
          subtitle="あなたあての通知です。開くと既読になります。"
          actions={
            <button
              type="button"
              onClick={markAllRead}
              disabled={unreadCount === 0 || isSaving}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <CheckCheck className="h-4 w-4" aria-hidden />
              すべて既読にする
            </button>
          }
        />

        {failed && (
          <div role="alert" className="flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-[12px] text-rose-900">
            <CircleAlert className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            通知を読み込めませんでした。画面を読み込み直してください(下の一覧が空でも、通知が無いとは限りません)。
          </div>
        )}
        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-[12px] text-rose-900">
            <CircleAlert className="h-4 w-4 flex-shrink-0" aria-hidden />
            <span className="flex-1">{error}(表示は保存前の状態に戻しました)</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="rounded px-2 py-0.5 hover:bg-rose-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              閉じる
            </button>
          </div>
        )}

        <div className="grid flex-1 grid-cols-12 items-start gap-3">
          <div className="col-span-12 flex flex-col gap-2 lg:col-span-8">
            <section
              aria-label="絞り込み"
              className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <div className="relative min-w-[160px] flex-1">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="タイトル・内容で検索"
                  aria-label="通知を検索"
                  className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-7 pr-2 text-[12px] focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <FilterSelect
                label="種類"
                value={categoryFilter}
                onChange={setCategoryFilter}
                options={[{ value: "all", label: "すべて" }, ...categories.map((c) => ({ value: c, label: metaOf(c).label }))]}
              />
              <FilterSelect
                label="状態"
                value={statusFilter}
                onChange={(v) => setStatusFilter(v as StatusFilter)}
                options={[
                  { value: "all", label: "すべて" },
                  { value: "unread", label: "未読" },
                  { value: "read", label: "既読" },
                ]}
              />
              <p className="text-[12px] text-slate-600" aria-live="polite">
                未読 <strong className="tabular-nums text-slate-950">{unreadCount}</strong>件 / 表示{" "}
                <span className="tabular-nums">{filtered.length}</span>件
                {isSaving && <LoaderCircle className="ml-1 inline h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-label="保存中" />}
              </p>
            </section>

            <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              {items.length === 0 ? (
                <p className="px-3 py-10 text-center text-[13px] text-slate-600">
                  {failed ? "通知を表示できません。" : "通知はまだありません。"}
                </p>
              ) : filtered.length === 0 ? (
                <p className="px-3 py-10 text-center text-[13px] text-slate-600">
                  条件に合う通知がありません。絞り込みを変えてください。
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {filtered.map((n) => {
                    const meta = metaOf(n.category);
                    const Icon = meta.icon;
                    const isSelected = n.id === selectedId;
                    const unread = !n.readAt;
                    return (
                      <li key={n.id}>
                        <button
                          type="button"
                          aria-current={isSelected ? "true" : undefined}
                          onClick={() => open(n)}
                          className={`flex w-full items-start gap-2 px-3 py-2.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
                            isSelected ? "bg-blue-50" : "hover:bg-slate-50"
                          }`}
                        >
                          <span className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full ${meta.tone}`} aria-hidden>
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              {unread && (
                                <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">未読</span>
                              )}
                              <span className={`truncate text-[13px] ${unread ? "font-bold text-slate-950" : "font-medium text-slate-700"}`}>
                                {n.title}
                              </span>
                            </span>
                            {n.body && <span className="mt-0.5 block truncate text-[12px] text-slate-600">{n.body}</span>}
                          </span>
                          <span className="flex flex-shrink-0 flex-col items-end gap-1 text-[11px] text-slate-500">
                            <span className="rounded border border-slate-200 px-1.5 py-0.5 font-bold text-slate-700">{meta.label}</span>
                            <span className="whitespace-nowrap tabular-nums">{elapsed(n.createdAt)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {total > items.length && (
                <p className="border-t border-slate-100 px-3 py-2 text-[12px] text-slate-600">
                  新しい順に {items.length}件を表示しています(全 {total}件)。
                </p>
              )}
            </section>
          </div>

          <aside className="col-span-12 lg:col-span-4" aria-label="通知の内容">
            {selected ? (
              <DetailPanel notification={selected} disabled={isSaving} onToggleRead={() => setRead(selected.id, !selected.readAt)} />
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white p-4 text-[13px] text-slate-600">
                {items.length === 0 ? "通知が届くと、ここに内容が表示されます。" : "左の一覧から通知を選ぶと、ここに内容が表示されます。"}
              </div>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}

function DetailPanel({
  notification,
  disabled,
  onToggleRead,
}: {
  notification: NotificationItem;
  disabled: boolean;
  onToggleRead: () => void;
}) {
  const meta = metaOf(notification.category);
  const Icon = meta.icon;
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-start gap-2">
        <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${meta.tone}`} aria-hidden>
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold text-slate-600">{meta.label}</p>
          <h2 className="mt-0.5 break-words text-[15px] font-black leading-snug text-slate-950">{notification.title}</h2>
        </div>
      </div>
      {notification.body && <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-800">{notification.body}</p>}
      <dl className="space-y-1.5 border-t border-slate-100 pt-3 text-[12px]">
        <div className="flex justify-between gap-2">
          <dt className="text-slate-600">受信日時</dt>
          <dd className="font-bold tabular-nums text-slate-900">{dateTimeFormat.format(new Date(notification.createdAt))}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-slate-600">状態</dt>
          <dd className="font-bold text-slate-900">{notification.readAt ? "既読" : "未読"}</dd>
        </div>
      </dl>
      <div className="flex flex-col gap-2">
        {notification.linkUrl && (
          <Link
            href={notification.linkUrl}
            className="flex items-center justify-center rounded-md bg-blue-700 px-3 py-2 text-[13px] font-bold text-white hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1"
          >
            関連する画面を開く
          </Link>
        )}
        <button
          type="button"
          onClick={onToggleRead}
          disabled={disabled}
          className="flex items-center justify-center rounded-md border border-slate-300 bg-white px-3 py-2 text-[13px] font-bold text-slate-800 hover:bg-slate-50 disabled:cursor-wait disabled:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          {notification.readAt ? "未読に戻す" : "既読にする"}
        </button>
      </div>
    </section>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="flex items-center gap-1 text-[12px] text-slate-600">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[12px] font-medium text-slate-800 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** 「30分前」「5時間前」「3日前」。7 日以上前は日付で出す */
function elapsed(iso: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 60) return `${Math.max(1, minutes)}分前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}時間前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}日前`;
  return new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric" }).format(new Date(iso));
}
