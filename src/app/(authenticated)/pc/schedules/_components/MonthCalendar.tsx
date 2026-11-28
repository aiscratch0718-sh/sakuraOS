"use client";

import { useMemo } from "react";
import type { Member, ScheduleEntry, Site } from "@/features/schedules/types";
import { addDays } from "../_data/mock-schedules";
import { buildWeekBars, calendarGridStart, calendarWeeks } from "../_lib/calendar-logic";
import { siteColor } from "../_lib/site-colors";
import { entryTipData, fmtTipDate, useEntryTip } from "./EntryTooltip";

const WEEKDAY = ["日", "月", "火", "水", "木", "金", "土"];
/** 1 週に並べる帯の段数。超えた分は「+N」 */
const MAX_LANES = 5;

/**
 * カレンダー(月表示)。案件ごとの予定を、日をまたぐ帯で見せる。
 * 帯にカーソルを合わせると詳細(案件・期間と時刻・職長・人数)、押すと予定の詳細、
 * 日付を押すとその日の手配表(人員割当)を開く。
 */
export function MonthCalendar({
  month,
  today,
  sites,
  members,
  entries,
  onOpenEntry,
  onOpenDay,
}: {
  /** 表示する月(YYYY-MM) */
  month: string;
  today: string;
  sites: Site[];
  members: Member[];
  /** 表示範囲(前後の月の端の日を含む)の予定 */
  entries: ScheduleEntry[];
  onOpenEntry: (entryId: string) => void;
  onOpenDay: (date: string) => void;
}) {
  const siteById = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const entryById = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  const tip = useEntryTip();

  const weeks = useMemo(() => {
    const gridStart = calendarGridStart(month);
    return Array.from({ length: calendarWeeks(month) }, (_, w) => {
      const dates = Array.from({ length: 7 }, (_, d) => addDays(gridStart, w * 7 + d));
      return { dates, ...buildWeekBars(dates, entries, MAX_LANES) };
    });
  }, [month, entries]);

  const [year, monthNo] = month.split("-").map(Number) as [number, number];

  return (
    <section
      className="overflow-hidden rounded-xl bg-white shadow-[0_1px_2px_rgba(15,27,45,0.05),0_4px_16px_rgba(15,27,45,0.06)]"
      aria-label={`${year}年${monthNo}月のカレンダー`}
    >
      <div className="overflow-x-auto">
        <div className="min-w-[760px]">
          <div className="grid grid-cols-7 border-b border-[#e2e2e2] bg-[#f5f6f5]" aria-hidden>
            {WEEKDAY.map((w, i) => (
              <div
                key={w}
                className={`px-3 py-2 text-center text-[13px] font-bold ${
                  i === 0 ? "text-[#c62828]" : i === 6 ? "text-sky-700" : "text-[#5e5e5e]"
                }`}
              >
                {w}
              </div>
            ))}
          </div>

          {weeks.map((week) => (
            <div key={week.dates[0]} className="border-b border-[#e2e2e2] last:border-b-0">
              <div className="grid grid-cols-7">
                {week.dates.map((d, i) => {
                  const inMonth = d.slice(0, 7) === month;
                  const isToday = d === today;
                  const dayNo = Number(d.slice(8));
                  return (
                    <div key={d} className={`px-2 pt-2 ${i > 0 ? "border-l border-[#ededed]" : ""}`}>
                      <button
                        type="button"
                        onClick={() => onOpenDay(d)}
                        aria-label={`${Number(d.slice(5, 7))}月${dayNo}日の手配表を開く`}
                        className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-[15px] font-bold tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] ${
                          isToday
                            ? "bg-[#008767] text-white hover:bg-[#006c51]"
                            : inMonth
                              ? "text-[#1b1b1b] hover:bg-[#e5f3ef]"
                              : "text-[#8c8c8c] hover:bg-[#e5f3ef]"
                        }`}
                      >
                        {dayNo}
                        {isToday && <span className="sr-only">(今日)</span>}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="grid min-h-[124px] grid-cols-7 content-start gap-y-1 pb-2 pt-1" style={{ gridAutoRows: "26px" }}>
                {week.bars.map((bar) => {
                  const name = siteById.get(bar.projectId)?.name ?? "(案件名なし)";
                  const label = bar.title && bar.title !== name ? `${name} ${bar.title}` : name;
                  const color = siteColor(bar.projectId);
                  return (
                    <button
                      key={bar.key}
                      type="button"
                      onClick={() => onOpenEntry(bar.entryId)}
                      {...tip.triggerProps(() => {
                        const entry = entryById.get(bar.entryId);
                        if (!entry) return null;
                        const from = week.dates[bar.startCol]!;
                        const to = week.dates[bar.endCol]!;
                        const period = from === to ? fmtTipDate(from) : `${fmtTipDate(from)}〜${fmtTipDate(to)}`;
                        return entryTipData(entry, label, period, memberById);
                      })}
                      style={{
                        gridColumn: `${bar.startCol + 1} / ${bar.endCol + 2}`,
                        gridRow: bar.lane + 1,
                        backgroundColor: color.bg,
                        color: color.fg,
                      }}
                      className="mx-1 truncate rounded px-2 text-left text-xs font-bold leading-[26px] hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
                    >
                      {label}
                    </button>
                  );
                })}
                {week.overflow.map((n, i) =>
                  n > 0 ? (
                    <button
                      key={`more-${i}`}
                      type="button"
                      onClick={() => onOpenDay(week.dates[i]!)}
                      style={{ gridColumn: i + 1, gridRow: MAX_LANES + 1 }}
                      className="mx-1 rounded px-2 text-left text-xs font-bold leading-[26px] text-[#5e5e5e] hover:bg-[#f5f6f5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
                    >
                      +{n}
                      <span className="sr-only">件(その日の手配表を開く)</span>
                    </button>
                  ) : null,
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
      {tip.node}
    </section>
  );
}
