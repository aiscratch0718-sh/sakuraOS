"use client";

import { useId, useState, type ReactNode } from "react";
import { Clock, FileText, Tag, User, Users } from "lucide-react";
import type { Member, ScheduleEntry } from "@/features/schedules/types";

/** カーソルを合わせたときに出す、予定の詳細 */
export type EntryTipData = {
  /** 案件名 + 予定のタイトル */
  label: string;
  /** 日付(または期間)と時刻 */
  when: string;
  foreman: string;
  people: string;
  /** 割り当て済みの人(多いときは先頭だけ + 「ほか○名」) */
  members: string;
  memo: string;
};

const TIP_WIDTH = 300;
const TIP_HEIGHT_GUESS = 170;
const MAX_NAMES = 8;

/** 予定 1 件から、詳細表示の中身を作る */
export function entryTipData(
  entry: ScheduleEntry,
  label: string,
  /** 「11月24日」または「11月24日〜11月28日」 */
  period: string,
  memberById: Map<string, Member>,
): EntryTipData {
  const foreman = entry.foremanId ? memberById.get(entry.foremanId)?.name : undefined;
  const names = entry.memberIds.map((id) => memberById.get(id)?.name).filter((n): n is string => !!n);
  const rest = entry.memberIds.length - Math.min(names.length, MAX_NAMES);
  return {
    label,
    when: `${period} ${entry.start && entry.end ? `${entry.start} - ${entry.end}` : "終日"}`,
    foreman: foreman ? `${foreman}(職長)` : "職長 未設定",
    people: `割当 ${entry.memberIds.length}名 / 必要 ${entry.requiredCount}名`,
    members: names.length === 0 ? "" : names.slice(0, MAX_NAMES).join("、") + (rest > 0 ? ` ほか${rest}名` : ""),
    memo: entry.memo,
  };
}

export function fmtTipDate(ymd: string): string {
  return `${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8))}日`;
}

/**
 * 予定にカーソルを合わせた(またはキーボードで選んだ)ときの詳細表示。
 * クラフトバンクのカレンダー・手配表と同じく、押さなくても中身が分かるようにする。
 *
 * 使い方: const tip = useEntryTip();
 *   <button {...tip.triggerProps(() => data)} /> … {tip.node}
 * 位置は対象の真下(下に入らなければ真上)。画面の端からはみ出さないように寄せる。
 */
export function useEntryTip(): {
  triggerProps: (getData: () => EntryTipData | null) => {
    onMouseEnter: (ev: React.MouseEvent<HTMLElement>) => void;
    onMouseLeave: () => void;
    onFocus: (ev: React.FocusEvent<HTMLElement>) => void;
    onBlur: () => void;
    "aria-describedby": string | undefined;
  };
  node: ReactNode;
} {
  const [tip, setTip] = useState<(EntryTipData & { left: number; top: number }) | null>(null);
  const id = useId();

  const show = (el: HTMLElement, data: EntryTipData | null) => {
    if (!data) return;
    const rect = el.getBoundingClientRect();
    const below = rect.bottom + 6;
    setTip({
      ...data,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - TIP_WIDTH - 8)),
      top: below + TIP_HEIGHT_GUESS > window.innerHeight ? Math.max(8, rect.top - TIP_HEIGHT_GUESS - 6) : below,
    });
  };
  const hide = () => setTip(null);

  return {
    triggerProps: (getData) => ({
      onMouseEnter: (ev) => show(ev.currentTarget, getData()),
      onMouseLeave: hide,
      onFocus: (ev) => show(ev.currentTarget, getData()),
      onBlur: hide,
      "aria-describedby": tip ? id : undefined,
    }),
    node: tip ? (
      <div
        id={id}
        role="tooltip"
        style={{ left: tip.left, top: tip.top, width: TIP_WIDTH }}
        className="pointer-events-none fixed z-50 flex flex-col gap-1.5 rounded-lg bg-[#1f1f1f]/95 px-3 py-2.5 text-left text-[13px] font-normal leading-snug text-white shadow-lg"
      >
        <span className="flex items-start gap-2 font-bold">
          <Tag className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          {tip.label}
        </span>
        <span className="flex items-center gap-2 tabular-nums">
          <Clock className="h-4 w-4 flex-shrink-0" aria-hidden />
          {tip.when}
        </span>
        <span className="flex items-center gap-2">
          <User className="h-4 w-4 flex-shrink-0" aria-hidden />
          {tip.foreman}
        </span>
        <span className="flex items-start gap-2 tabular-nums">
          <Users className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
          <span>
            {tip.people}
            {tip.members && <span className="block text-xs text-white/85">{tip.members}</span>}
          </span>
        </span>
        {tip.memo && (
          <span className="flex items-start gap-2 text-xs text-white/85">
            <FileText className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            {tip.memo}
          </span>
        )}
      </div>
    ) : null,
  };
}
