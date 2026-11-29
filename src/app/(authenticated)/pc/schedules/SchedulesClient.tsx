"use client";

import { useEffect, useMemo, useReducer, useRef, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CirclePause,
  Download,
  Grip,
  HardHat,
  LayoutGrid,
  LoaderCircle,
  MapPin,
  Minus,
  Plus,
  Printer,
  Search,
  Trash2,
  TriangleAlert,
  Truck,
  UserMinus,
  UserPlus,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { PageHeader } from "@/components/ui";
import { addDays } from "./_data/mock-schedules";
import { PlacementBoard } from "./_components/board/PlacementBoard";
import { MonthCalendar } from "./_components/MonthCalendar";
import { mondayOf, shiftMonth } from "./_lib/calendar-logic";
import { entryColor } from "./_lib/site-colors";
import { colorLabelName, type ColorLabelNames } from "@/features/schedules/color-labels";
import { ColorLabelChip, ColorLabelFilter, ColorLabelSelect } from "./_components/ColorLabelPicker";
import { entryTipData, fmtTipDate, useEntryTip } from "./_components/EntryTooltip";
import { scheduleFont } from "./_lib/schedule-font";
import type {
  EntryKind,
  EntryStatus,
  Member,
  ScheduleEntry,
  ScheduleMode,
  Site,
} from "@/features/schedules/types";
import {
  assignScheduleMembers,
  createScheduleEntriesForPeriod,
  renameScheduleColorLabel,
  setScheduleEntryColor,
  deleteScheduleEntry,
  setScheduleRequiredCount,
  transferScheduleMember,
  unassignScheduleMember,
} from "@/features/schedules/actions";
import { MAX_PERIOD_DAYS } from "@/features/schedules/types";
import type { ScheduleActionResult } from "@/features/schedules/schemas";
import {
  blockingEntries,
  conflictMembersByEntry,
  entriesByMemberDay,
  findDoubleBookings,
  findShortages,
  isStaffable,
  MAX_REQUIRED,
  overlappingEntries,
  scheduleReducer,
  type DoubleBooking,
  type ScheduleAction,
  type Shortage,
} from "./_lib/schedule-logic";

/* ============================================================
   表示用の定数
   ============================================================ */

/** 工程タイプ(参照画像の凡例に対応)。色だけに頼らずアイコン + 文字も併記する */
const KIND_BASE = "border-transparent border-l-[3px] bg-[#f5f6f5]";
const KIND_META: Record<EntryKind, { label: string; icon: LucideIcon; card: string; icon_: string }> = {
  process: { label: "工程", icon: Wrench, card: `${KIND_BASE} border-l-[#008767]`, icon_: "text-[#006c51]" },
  fieldwork: { label: "現場作業", icon: HardHat, card: `${KIND_BASE} border-l-sky-600`, icon_: "text-sky-700" },
  inspection: { label: "点検", icon: Search, card: `${KIND_BASE} border-l-[#e6b502]`, icon_: "text-[#7a6000]" },
  meeting: { label: "会議", icon: Users, card: `${KIND_BASE} border-l-[#5e5e5e]`, icon_: "text-[#5e5e5e]" },
  move: { label: "移動", icon: Truck, card: `${KIND_BASE} border-l-sky-300`, icon_: "text-sky-700" },
  off: { label: "休工・待機", icon: CirclePause, card: "border-transparent border-l-[3px] border-l-[#cfcfcf] bg-transparent", icon_: "text-[#5e5e5e]" },
};
const KIND_ORDER: EntryKind[] = ["process", "fieldwork", "inspection", "meeting", "move", "off"];

const WEEKDAY = ["日", "月", "火", "水", "木", "金", "土"];

const STATUS_LABEL: Record<EntryStatus, string> = {
  planned: "予定",
  confirmed: "確定",
  done: "完了",
  cancelled: "中止",
};

/**
 * 画面の表示。クラフトバンクの「スケジュール管理」のタブと対応する:
 *  calendar = カレンダー(月)/ member = ホワイトボード(人 × 日)/
 *  site = 手配表・週(現場 × 日)/ board = 手配表・日(1 日分の人員割当)
 */
export type ViewMode = "calendar" | "member" | "site" | "board";

/* ============================================================
   メイン
   ============================================================ */

export function SchedulesClient({
  mode,
  canEdit,
  weekStart,
  today,
  sites,
  members,
  initialEntries,
  labelNames,
  month,
  initialDay,
  initialView = "site",
}: {
  /** live = DB に保存 / demo = 見本データ(画面内のみ) */
  mode: ScheduleMode;
  /** 編集できるロールか(作業員は閲覧のみ) */
  canEdit: boolean;
  /** 表示する週の月曜(YYYY-MM-DD) */
  weekStart: string;
  /** 本日(YYYY-MM-DD、日本時間) */
  today: string;
  sites: Site[];
  members: Member[];
  initialEntries: ScheduleEntry[];
  /** 付け替えた色ラベルの名前(番号 → 名前) */
  labelNames: ColorLabelNames;
  /** カレンダーで表示する月(YYYY-MM) */
  month: string;
  /** 人員割当(手配表・日)で最初に開く日。指定なしは今日(週外なら週の初日) */
  initialDay?: string;
  /** URL の ?view= から渡される初期表示(指定なしは手配表・週) */
  initialView?: ViewMode;
}) {
  const router = useRouter();
  const pathname = usePathname();

  // 予定。画面には楽観的に即反映し、live モードでは Server Action で保存する
  const [entries, dispatch] = useReducer(scheduleReducer, initialEntries);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  // サーバーから新しいデータが届いたら(保存後の再検証・週移動)差し替える
  useEffect(() => {
    dispatch({ type: "reset", entries: initialEntries });
  }, [initialEntries]);

  // 色ラベルの名前。付け替えは画面に先に反映し、保存に失敗したらサーバーの値に戻す
  const [labels, setLabels] = useState<ColorLabelNames>(labelNames);
  useEffect(() => setLabels(labelNames), [labelNames]);
  /** 色ラベルでの絞り込み(番号の集合。0 = 未設定。空 = すべて表示) */
  const [labelFilter, setLabelFilter] = useState<Set<number>>(new Set());

  const [isSaving, startSaving] = useTransition();
  // ホワイトボードのマスにカーソルを合わせたときの詳細(手配表・カレンダーと同じ表示)
  const whiteboardTip = useEntryTip();
  const [saveError, setSaveError] = useState<string | null>(null);
  /** 操作の結果のお知らせ(期間作成で何日分できたか、何日飛ばしたか) */
  const [notice, setNotice] = useState<string | null>(null);

  /**
   * 楽観更新 + 失敗時の巻き戻し。
   * 1) 画面を先に変える 2) 保存 3) 失敗したら直前の状態に戻し、サーバーの最新で取り直す
   */
  const mutate = (action: ScheduleAction | ScheduleAction[], save: () => Promise<ScheduleActionResult>) => {
    const snapshot = entriesRef.current;
    for (const a of Array.isArray(action) ? action : [action]) dispatch(a);
    setSaveError(null);
    if (mode === "demo") return;
    startSaving(async () => {
      let result: ScheduleActionResult;
      try {
        result = await save();
      } catch {
        result = { ok: false, error: "通信に失敗しました。もう一度お試しください。" };
      }
      if (!result.ok) {
        dispatch({ type: "reset", entries: snapshot });
        setSaveError(result.error);
        router.refresh();
      }
    });
  };

  /**
   * 人を移す: toEntryId に入れ、removeEntryIds(元の現場・時間帯が重なる現場)から外す。
   * 保存は「入れる → 外す」の順(途中で失敗しても人が消えない)。競合の確認もサーバー側で行う
   */
  const transferMember = (memberId: string, toEntryId: string, removeEntryIds: string[]) =>
    mutate(
      [
        { type: "assign", entryId: toEntryId, memberIds: [memberId] },
        ...removeEntryIds.map((entryId) => ({ type: "unassign" as const, entryId, memberId })),
      ],
      () => transferScheduleMember({ profileId: memberId, toEntryId, fromEntryIds: removeEntryIds }),
    );

  const [view, setView] = useState<ViewMode>(initialView);
  // カレンダーとの行き来はサーバーから読み直すので、届いた表示に合わせ直す
  useEffect(() => setView(initialView), [initialView]);
  const [addTarget, setAddTarget] = useState<{ projectId: string; date: string } | null>(null);

  const inWeek = (d: string) => d >= weekStart && d <= addDays(weekStart, 6);
  /** 人員割当(手配表・日)で開いている日 */
  const [boardDay, setBoardDay] = useState(() => initialDay ?? (inWeek(today) ? today : weekStart));
  useEffect(() => {
    // 週を移動したら、その週の中の日に合わせ直す
    setBoardDay((prev) => (prev >= weekStart && prev <= addDays(weekStart, 6) ? prev : initialDay ?? weekStart));
  }, [weekStart, initialDay]);

  /** 表示・週・月・日を URL に直す */
  const hrefFor = (v: ViewMode, opts: { week?: string | null; month?: string; day?: string } = {}) => {
    const q = new URLSearchParams();
    if (v === "calendar") {
      q.set("view", "calendar");
      q.set("month", opts.month ?? month);
    } else {
      const week = opts.week === undefined ? weekStart : opts.week;
      if (week) q.set("week", week);
      if (v === "member") q.set("view", "whiteboard");
      if (v === "board") {
        q.set("view", "day");
        const day = opts.day ?? boardDay;
        if (week && day >= week && day <= addDays(week, 6)) q.set("day", day);
      }
    }
    const qs = q.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };
  /** 週の移動(サーバーから再読み込み)。null は今日の週 */
  const goTo = (week: string | null, nextView: ViewMode = view) => {
    router.push(hrefFor(nextView, { week }), { scroll: false });
  };
  const goToMonth = (m: string) => router.push(hrefFor("calendar", { month: m }), { scroll: false });
  const changeView = (v: ViewMode) => {
    if (v === view) return;
    if (v === "calendar" || view === "calendar") {
      // カレンダーは読み込む期間が違う(月 ↔ 週)ので、サーバーから読み直す
      router.push(hrefFor(v, v === "calendar" ? { month: weekStart.slice(0, 7) } : {}), { scroll: false });
      return;
    }
    setView(v);
    window.history.replaceState(null, "", hrefFor(v));
  };
  /** その日の人員割当(手配表・日)を開く */
  const openDay = (date: string) => {
    if (inWeek(date) && view !== "calendar") {
      setBoardDay(date);
      setView("board");
      window.history.replaceState(null, "", hrefFor("board", { day: date }));
      return;
    }
    router.push(hrefFor("board", { week: mondayOf(date), day: date }), { scroll: false });
  };
  const [projectFilter, setProjectFilter] = useState("all");
  const [leaderFilter, setLeaderFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState<"all" | EntryKind>("all");
  const [issuesOnly, setIssuesOnly] = useState(false);

  const [openEntryId, setOpenEntryId] = useState<string | null>(null);
  const [memberCell, setMemberCell] = useState<{ memberId: string; date: string } | null>(null);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [bulkOpen, setBulkOpen] = useState(false);

  const weekDates = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const weekEnd = weekDates[6]!;

  const projectById = useMemo(() => new Map(sites.map((p) => [p.id, p])), [sites]);
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  // 今週の予定
  const weekEntries = useMemo(
    () => entries.filter((e) => e.date >= weekStart && e.date <= weekEnd),
    [entries, weekStart, weekEnd],
  );

  // 警告(今週分。絞り込みには影響されない = 見落とし防止)
  const shortages = useMemo(() => findShortages(weekEntries), [weekEntries]);
  const bookings = useMemo(() => findDoubleBookings(weekEntries), [weekEntries]);
  const conflictMap = useMemo(() => conflictMembersByEntry(bookings), [bookings]);
  const shortageIds = useMemo(() => new Set(shortages.map((s) => s.entryId)), [shortages]);

  // 色ラベルで絞り込んだ「表示用」の予定。不足・競合の警告は絞り込みに関係なく全件で計算する(見落とし防止)
  const matchesLabel = (e: ScheduleEntry) => labelFilter.size === 0 || labelFilter.has(e.colorSlot ?? 0);
  const shownWeekEntries = useMemo(
    () => (labelFilter.size === 0 ? weekEntries : weekEntries.filter((e) => labelFilter.has(e.colorSlot ?? 0))),
    [weekEntries, labelFilter],
  );
  const usedSlots = useMemo(() => new Set(entries.map((e) => e.colorSlot ?? 0)), [entries]);

  // 案件 → 日付 → 予定
  const entryIndex = useMemo(() => {
    const map = new Map<string, ScheduleEntry>();
    for (const e of shownWeekEntries) map.set(`${e.projectId}|${e.date}`, e);
    return map;
  }, [shownWeekEntries]);

  const memberDayIndex = useMemo(() => entriesByMemberDay(shownWeekEntries), [shownWeekEntries]);
  // 絞り込み中でも「本当に空いているか」を判定できるよう、全件の索引も持つ
  const memberDayIndexAll = useMemo(() => entriesByMemberDay(weekEntries), [weekEntries]);

  /** 色ラベルの名前を付け替える(空 = 初期の名前に戻す) */
  const renameLabel = (slot: number, name: string) => {
    const before = labels;
    setLabels((prev) => {
      const next = { ...prev };
      if (name) next[slot] = name;
      else delete next[slot];
      return next;
    });
    setSaveError(null);
    if (mode === "demo") return;
    startSaving(async () => {
      let result: ScheduleActionResult;
      try {
        result = await renameScheduleColorLabel({ slot, name });
      } catch {
        result = { ok: false, error: "通信に失敗しました。もう一度お試しください。" };
      }
      if (!result.ok) {
        setLabels(before);
        setSaveError(result.error);
      }
    });
  };

  const leaders = useMemo(
    () => Array.from(new Set(weekEntries.map((e) => projectById.get(e.projectId)?.leader).filter(Boolean))) as string[],
    [weekEntries, projectById],
  );

  // 現場別の行
  const siteRows = useMemo(() => {
    const ids = Array.from(new Set(weekEntries.map((e) => e.projectId)));
    return ids
      .map((id) => projectById.get(id))
      .filter((p): p is Site => !!p)
      .filter((p) => projectFilter === "all" || p.id === projectFilter)
      .filter((p) => leaderFilter === "all" || p.leader === leaderFilter)
      .filter((p) => kindFilter === "all" || weekEntries.some((e) => e.projectId === p.id && e.kind === kindFilter))
      .filter((p) => labelFilter.size === 0 || shownWeekEntries.some((e) => e.projectId === p.id))
      .filter(
        (p) =>
          !issuesOnly ||
          weekEntries.some((e) => e.projectId === p.id && (shortageIds.has(e.id) || conflictMap.has(e.id))),
      );
  }, [weekEntries, shownWeekEntries, labelFilter, projectById, projectFilter, leaderFilter, kindFilter, issuesOnly, shortageIds, conflictMap]);

  // 人別の行
  const doubleBookedMembers = useMemo(() => new Set(bookings.map((b) => b.memberId)), [bookings]);
  const memberRows = useMemo(() => {
    return members.filter((m) => {
      if (issuesOnly && !doubleBookedMembers.has(m.id)) return false;
      if (projectFilter !== "all" || leaderFilter !== "all") {
        // 選択中の案件 / 職長の現場に今週入っている人だけ
        return weekEntries.some((e) => {
          const p = projectById.get(e.projectId);
          if (!p || !e.memberIds.includes(m.id)) return false;
          return (projectFilter === "all" || p.id === projectFilter) && (leaderFilter === "all" || p.leader === leaderFilter);
        });
      }
      return true;
    });
  }, [members, issuesOnly, doubleBookedMembers, projectFilter, leaderFilter, weekEntries, projectById]);

  // 日ごとの割当状況(ヘッダー下の集計行)
  const dayTotals = useMemo(
    () =>
      weekDates.map((d) => {
        const list = weekEntries.filter((e) => e.date === d && isStaffable(e));
        const people = new Set(list.flatMap((e) => e.memberIds));
        const required = list.reduce((s, e) => s + e.requiredCount, 0);
        const assigned = list.reduce((s, e) => s + e.memberIds.length, 0);
        return { date: d, people: people.size, required, assigned };
      }),
    [weekDates, weekEntries],
  );

  // 現場予定が 1 件でもある日(日曜など全現場休みの日は「空き」枠を出さない)
  const workDays = useMemo(
    () => new Set(weekEntries.filter((e) => isStaffable(e)).map((e) => e.date)),
    [weekEntries],
  );

  const openEntry = openEntryId ? entries.find((e) => e.id === openEntryId) ?? null : null;
  const issueCount = shortages.length + bookings.length;

  const exportCsv = () => {
    const header = ["日付", "案件", "工程", "種別", "開始", "終了", "必要人数", "割当人数", "割当メンバー"];
    const rows = weekEntries.map((e) => [
      e.date,
      projectById.get(e.projectId)?.name ?? "",
      e.title,
      KIND_META[e.kind].label,
      e.start,
      e.end,
      String(e.requiredCount),
      String(e.memberIds.length),
      e.memberIds.map((id) => memberById.get(id)?.name ?? id).join(" / "),
    ]);
    const csv = [header, ...rows].map((r) => r.map((c) => `"${c.replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `手配表_${weekStart}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={`flex flex-col gap-4 px-4 py-3 text-[#1b1b1b] ${scheduleFont.className}`}>
      <PageHeader
        breadcrumbs={[{ label: "SAKURA OS" }, { label: "スケジュール管理" }]}
        icon={CalendarDays}
        title="スケジュール管理"
        subtitle="カレンダー・ホワイトボード・手配表で、予定と人員の割り当てを管理します"
      />

      {mode === "demo" && (
        <div className="rounded-lg border border-[#f5c98a] bg-[#fff1dd] px-3 py-2 text-[13px] text-[#9a4f00]">
          手配表のテーブルがまだ作成されていないため、見本データを表示しています。操作は画面内だけで、保存されません。
        </div>
      )}
      {notice && (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-[#cfe8e0] bg-[#e5f3ef] px-3 py-2 text-[13px] text-[#0b4f3c]">
          <span className="flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="rounded px-2 py-0.5 text-[#006c51] hover:bg-[#cfe8e0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
          >
            閉じる
          </button>
        </div>
      )}
      {saveError && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-[#f5c2c2] bg-[#fdecec] px-3 py-2 text-[13px] text-[#8f1d1d]">
          <CircleAlert className="h-4 w-4 flex-shrink-0" aria-hidden />
          <span className="flex-1">{saveError}(画面は保存前の状態に戻しました)</span>
          <button
            type="button"
            onClick={() => setSaveError(null)}
            className="rounded px-2 py-0.5 text-[#c62828] hover:bg-[#fbdcdc] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e5484d]"
          >
            閉じる
          </button>
        </div>
      )}

      {/* タブ(クラフトバンクの「スケジュール管理」と同じ並び) */}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-[#e2e2e2]">
        <div role="tablist" aria-label="スケジュール管理の表示" className="flex">
          <ViewTab active={view === "calendar"} onClick={() => changeView("calendar")}>
            カレンダー
          </ViewTab>
          <ViewTab active={view === "member"} onClick={() => changeView("member")}>
            ホワイトボード
          </ViewTab>
          <ViewTab active={view === "site" || view === "board"} onClick={() => changeView("site")}>
            手配表
          </ViewTab>
        </div>
        <div className="mb-1.5 ml-auto flex flex-wrap items-center gap-2">
          {(view === "site" || view === "board") && (
            <div role="group" aria-label="手配表の表示期間" className="flex rounded-lg border border-[#cfcfcf] bg-white p-0.5">
              <ViewToggle active={view === "site"} onClick={() => changeView("site")} icon={LayoutGrid}>
                週
              </ViewToggle>
              <ViewToggle active={view === "board"} onClick={() => changeView("board")} icon={Grip}>
                日(人員割当)
              </ViewToggle>
            </div>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() =>
                setAddTarget({ projectId: "", date: view === "board" ? boardDay : weekDates.includes(today) ? today : weekStart })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-[#008767] px-3 py-2 text-[13px] font-bold text-white hover:bg-[#006c51] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] focus-visible:ring-offset-1"
            >
              <CalendarPlus className="h-4 w-4" aria-hidden />
              スケジュール作成
            </button>
          )}
        </div>
      </div>

      {/* ツールバー */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white shadow-[0_1px_2px_rgba(15,27,45,0.05),0_4px_16px_rgba(15,27,45,0.06)] p-2">
        <div className="flex items-center gap-1 rounded-lg border border-[#e2e2e2] px-1 py-0.5">
          <IconButton
            label={view === "calendar" ? "前の月へ" : "前の週へ"}
            onClick={() => (view === "calendar" ? goToMonth(shiftMonth(month, -1)) : goTo(addDays(weekStart, -7)))}
          >
            <ChevronLeft className="h-4 w-4" />
          </IconButton>
          <span className="px-1 text-[13px] font-semibold text-[#1b1b1b]" aria-live="polite">
            {view === "calendar"
              ? `${Number(month.slice(0, 4))}年${Number(month.slice(5))}月`
              : `${fmtFull(weekStart)} 〜 ${fmtFull(weekEnd)}`}
          </span>
          {isSaving && <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[#008767] motion-reduce:animate-none" aria-label="保存中" />}
          <IconButton
            label={view === "calendar" ? "次の月へ" : "次の週へ"}
            onClick={() => (view === "calendar" ? goToMonth(shiftMonth(month, 1)) : goTo(addDays(weekStart, 7)))}
          >
            <ChevronRight className="h-4 w-4" />
          </IconButton>
        </div>

        {view !== "board" && (
          <ColorLabelFilter value={labelFilter} names={labels} usedSlots={usedSlots} onChange={setLabelFilter} />
        )}
        {(view === "site" || view === "member") && (
        <>
        <FilterSelect id="sch-project" label="案件" value={projectFilter} onChange={setProjectFilter}>
          <option value="all">すべて</option>
          {Array.from(new Set(weekEntries.map((e) => e.projectId))).map((id) => (
            <option key={id} value={id}>
              {projectById.get(id)?.name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect id="sch-leader" label="職長" value={leaderFilter} onChange={setLeaderFilter}>
          <option value="all">すべて</option>
          {leaders.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          id="sch-kind"
          label="工程タイプ"
          value={kindFilter}
          onChange={(v) => setKindFilter(v as "all" | EntryKind)}
        >
          <option value="all">すべて</option>
          {KIND_ORDER.map((k) => (
            <option key={k} value={k}>
              {KIND_META[k].label}
            </option>
          ))}
        </FilterSelect>

        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#e2e2e2] px-2 py-1.5 text-[13px] text-[#3a3a3a] hover:bg-[#f5f6f5]">
          <input
            type="checkbox"
            checked={issuesOnly}
            onChange={(e) => setIssuesOnly(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-[#cfcfcf] text-[#008767] focus:ring-[#008767]"
          />
          警告のあるものだけ
        </label>
        </>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => (view === "calendar" ? goToMonth(today.slice(0, 7)) : goTo(null))}
            className="rounded-lg border border-[#cfcfcf] bg-white px-3 py-1.5 text-[13px] font-medium text-[#006c51] hover:bg-[#e5f3ef] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
          >
            {view === "calendar" ? "今月" : "今日"}
          </button>
        </div>
      </div>

      {view === "calendar" && (
        <MonthCalendar
          month={month}
          today={today}
          sites={sites}
          members={members}
          entries={labelFilter.size === 0 ? entries : entries.filter(matchesLabel)}
          onOpenEntry={setOpenEntryId}
          onOpenDay={openDay}
        />
      )}

      {view === "board" && (
        <PlacementBoard
          day={boardDay}
          onDayChange={setBoardDay}
          canEdit={canEdit}
          weekDates={weekDates}
          today={today}
          sites={sites}
          members={members}
          weekEntries={weekEntries}
          onAssign={(entryId, memberId) =>
            mutate({ type: "assign", entryId, memberIds: [memberId] }, () =>
              assignScheduleMembers({ entryId, profileIds: [memberId] }),
            )
          }
          onUnassign={(entryId, memberId) =>
            mutate({ type: "unassign", entryId, memberId }, () => unassignScheduleMember({ entryId, profileId: memberId }))
          }
          onTransfer={transferMember}
          onKeepOnly={(memberId, _keepEntryId, removeEntryIds) =>
            mutate(
              removeEntryIds.map((entryId) => ({ type: "unassign" as const, entryId, memberId })),
              async () => {
                for (const entryId of removeEntryIds) {
                  const removed = await unassignScheduleMember({ entryId, profileId: memberId });
                  if (!removed.ok) return removed;
                }
                return { ok: true };
              },
            )
          }
          onOpenEntry={setOpenEntryId}
          onAddEntry={(projectId, date) => setAddTarget({ projectId, date })}
        />
      )}

      <div
        className={`grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_272px] ${view === "site" || view === "member" ? "" : "hidden"}`}
      >
        {/* 中央: 表 */}
        <section className="flex min-w-0 flex-col overflow-hidden rounded-xl bg-white shadow-[0_1px_2px_rgba(15,27,45,0.05),0_4px_16px_rgba(15,27,45,0.06)]">
          {view === "member" && (
            <div className="flex items-center gap-2 border-b border-[#ededed] px-3 py-1.5 text-[13px] text-[#5e5e5e]">
              <span>
                {canEdit
                  ? "空いている枠を押すとその日の現場に割り当てできます。複数人を選んで一括割り当ても可能です。"
                  : "人ごとの予定を表示しています(閲覧のみ)。"}
              </span>
              {canEdit && (
              <button
                type="button"
                disabled={selectedMembers.length === 0}
                onClick={() => setBulkOpen(true)}
                className="ml-auto inline-flex items-center gap-1 rounded-lg bg-[#008767] px-2.5 py-1 text-[13px] font-semibold text-white hover:bg-[#006c51] disabled:cursor-not-allowed disabled:bg-[#cfcfcf] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] focus-visible:ring-offset-1"
              >
                <UserPlus className="h-3.5 w-3.5" />
                一括割り当て{selectedMembers.length > 0 && `(${selectedMembers.length}名)`}
              </button>
              )}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] table-fixed border-collapse text-[13px]">
              <colgroup>
                <col style={{ width: view === "site" ? 188 : 168 }} />
                {weekDates.map((d) => (
                  <col key={d} />
                ))}
              </colgroup>
              <thead>
                <tr className="bg-[#f5f6f5]">
                  <th scope="col" className="border-b border-[#e2e2e2] px-3 py-2 text-left text-xs font-semibold text-[#3a3a3a]">
                    {view === "site" ? "チーム / 案件・現場" : "メンバー"}
                  </th>
                  {weekDates.map((d) => {
                    const dow = dayOfWeek(d);
                    const isToday = d === today;
                    return (
                      <th
                        key={d}
                        scope="col"
                        className={`border-b border-l border-[#e2e2e2] px-1 py-2 text-center text-sm font-semibold ${
                          isToday ? "bg-[#e5f3ef] text-[#006c51]" : dow === 6 ? "text-sky-700" : dow === 0 ? "text-[#c62828]" : "text-[#1b1b1b]"
                        }`}
                      >
                        <span className="inline-flex items-center gap-1">
                          {fmtMd(d)}
                          <span className="text-[11px] font-normal">({WEEKDAY[dow]})</span>
                        </span>
                      </th>
                    );
                  })}
                </tr>
                {/* 日ごとの割当済人数 */}
                <tr className="bg-white">
                  <th scope="row" className="border-b border-[#e2e2e2] px-3 py-1 text-left text-[11px] font-medium text-[#5e5e5e]">
                    割当済 / 必要人数
                  </th>
                  {dayTotals.map((t) => {
                    const short = t.assigned < t.required;
                    return (
                      <td key={t.date} className="border-b border-l border-[#e2e2e2] px-1 py-1 text-center text-xs">
                        {t.required === 0 ? (
                          <span className="text-[#8c8c8c]">—</span>
                        ) : (
                          <span className={short ? "font-semibold text-[#c62828]" : "font-medium text-[#3a3a3a]"}>
                            {t.assigned}/{t.required}名
                            {short && <span className="sr-only">(不足あり)</span>}
                          </span>
                        )}
                        {t.required > 0 && (
                          <button
                            type="button"
                            onClick={() => openDay(t.date)}
                            aria-label={`${fmtMd(t.date)} の人員割当を開く`}
                            className="mt-1 inline-flex w-full items-center justify-center gap-1 rounded-md border border-[#cfcfcf] bg-white px-1 py-1 text-xs font-bold text-[#1b1b1b] hover:border-[#008767] hover:bg-[#e5f3ef] hover:text-[#006c51] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
                          >
                            <Users className="h-3.5 w-3.5" aria-hidden />
                            人員割当
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {view === "site" ? (
                  siteRows.length === 0 ? (
                    <EmptyRow cols={8}>この週に該当する予定はありません</EmptyRow>
                  ) : (
                    siteRows.map((p) => (
                      <tr key={p.id} className="align-top">
                        <th scope="row" className="border-b border-[#ededed] px-3 py-2 text-left font-normal">
                          <div className="flex items-start gap-2">
                            <div className="min-w-0">
                              <div className="line-clamp-2 text-sm font-bold leading-snug text-[#1b1b1b]" title={p.name}>
                                {p.name}
                              </div>
                              <div className="truncate text-[11px] text-[#5e5e5e]">{p.address.replace("宮城県", "")}</div>
                              <div className="text-[11px] text-[#5e5e5e]">職長 {p.leader}</div>
                            </div>
                          </div>
                        </th>
                        {weekDates.map((d) => {
                          const e = entryIndex.get(`${p.id}|${d}`);
                          const dim = !!e && kindFilter !== "all" && e.kind !== kindFilter;
                          return (
                            <td
                              key={d}
                              className={`border-b border-l border-[#ededed] p-1 ${d === today ? "bg-[#e5f3ef]/40" : ""}`}
                            >
                              {e ? (
                                <EntryCard
                                  entry={e}
                                  projectName={p.name}
                                  memberById={memberById}
                                  labelSuffix={e.colorSlot ? `(${colorLabelName(e.colorSlot, labels)})` : ""}
                                  dim={dim}
                                  short={shortageIds.has(e.id)}
                                  conflict={conflictMap.has(e.id)}
                                  onOpen={() => setOpenEntryId(e.id)}
                                />
                              ) : canEdit ? (
                                <button
                                  type="button"
                                  onClick={() => setAddTarget({ projectId: p.id, date: d })}
                                  aria-label={`${p.name} ${fmtMd(d)} に予定を追加`}
                                  className="group flex h-[76px] w-full items-center justify-center rounded-lg text-[#cfcfcf] hover:bg-[#e5f3ef] hover:text-[#008767] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
                                >
                                  <span className="group-hover:hidden group-focus-visible:hidden">—</span>
                                  <Plus className="hidden h-4 w-4 group-hover:block group-focus-visible:block" aria-hidden />
                                </button>
                              ) : (
                                <div className="flex h-[76px] items-center justify-center text-[#cfcfcf]" aria-label="予定なし">
                                  —
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )
                ) : memberRows.length === 0 ? (
                  <EmptyRow cols={8}>該当するメンバーはいません</EmptyRow>
                ) : (
                  memberRows.map((m) => {
                    const checked = selectedMembers.includes(m.id);
                    return (
                      <tr key={m.id} className="align-top">
                        <th scope="row" className="border-b border-[#ededed] px-2 py-1.5 text-left font-normal">
                          <label className="flex cursor-pointer items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedMembers((prev) =>
                                  checked ? prev.filter((x) => x !== m.id) : [...prev, m.id],
                                )
                              }
                              aria-label={`${m.name} を選択`}
                              className="h-3.5 w-3.5 rounded border-[#cfcfcf] text-[#008767] focus:ring-[#008767]"
                            />
                            <Avatar name={m.name} foreman={m.isForeman} />
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-semibold text-[#1b1b1b]">{m.name}</span>
                              <span className="block truncate text-[11px] text-[#5e5e5e]">
                                {m.role}・{m.team}
                              </span>
                            </span>
                          </label>
                        </th>
                        {weekDates.map((d) => {
                          const list = memberDayIndex.get(`${m.id}|${d}`) ?? [];
                          const dup = overlappingEntries(list).length > 1;
                          return (
                            <td
                              key={d}
                              className={`border-b border-l border-[#ededed] p-1 ${d === today ? "bg-[#e5f3ef]/40" : ""}`}
                            >
                              {list.length === 0 && (memberDayIndexAll.get(`${m.id}|${d}`)?.length ?? 0) > 0 ? (
                                // 予定はあるが、色ラベルの絞り込みで隠れている。「空き」と見せない
                                <div className="flex h-[44px] items-center justify-center text-[11px] text-[#8c8c8c]">
                                  絞り込み外
                                </div>
                              ) : list.length === 0 && !workDays.has(d) ? (
                                <div className="flex h-[44px] items-center justify-center text-[#cfcfcf]" aria-label="予定なし">
                                  —
                                </div>
                              ) : list.length === 0 ? (
                                <button
                                  type="button"
                                  disabled={!canEdit}
                                  onClick={() => setMemberCell({ memberId: m.id, date: d })}
                                  aria-label={`${m.name} ${fmtMd(d)} 空き。割り当てる`}
                                  className="flex h-[44px] w-full items-center justify-center rounded-lg border border-dashed border-[#e2e2e2] text-[11px] text-[#8c8c8c] hover:border-[#8fcdbb] hover:bg-[#e5f3ef] hover:text-[#008767] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
                                >
                                  空き
                                </button>
                              ) : (
                                <div className={`flex flex-col gap-1 rounded-lg ${dup ? "bg-[#fff1dd] p-1 ring-1 ring-[#f0a94e]" : ""}`}>
                                  {dup && (
                                    <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#9a4f00]">
                                      <TriangleAlert className="h-3 w-3" aria-hidden />
                                      競合 {list.length}現場
                                    </span>
                                  )}
                                  {list.map((e) => {
                                    // マスは案件の色で塗る(どの現場に入っているかを色でも追えるように)
                                    const color = entryColor(e);
                                    return (
                                      <button
                                        key={e.id}
                                        type="button"
                                        onClick={() => setOpenEntryId(e.id)}
                                        {...whiteboardTip.triggerProps(() =>
                                          entryTipData(
                                            e,
                                            `${projectById.get(e.projectId)?.name ?? ""} ${e.title}${e.colorSlot ? `(${colorLabelName(e.colorSlot, labels)})` : ""}`,
                                            fmtTipDate(e.date),
                                            memberById,
                                          ),
                                        )}
                                        style={{ backgroundColor: color.bg, color: color.fg }}
                                        className="w-full rounded px-1.5 py-1 text-left hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
                                      >
                                        <span className="block truncate text-xs font-bold">
                                          {shortName(projectById.get(e.projectId)?.name ?? "")}
                                        </span>
                                        <span className="block truncate text-[11px] font-medium opacity-90">
                                          {e.title} {e.start}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* 凡例 */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#ededed] bg-[#f5f6f5] px-3 py-2 text-xs text-[#5e5e5e]">
            <span className="font-semibold text-[#3a3a3a]">工程タイプ</span>
            {KIND_ORDER.map((k) => {
              const meta = KIND_META[k];
              const Icon = meta.icon;
              return (
                <span key={k} className="inline-flex items-center gap-1">
                  <span className={`flex h-4 w-5 items-center justify-center rounded border ${meta.card}`}>
                    <Icon className={`h-3 w-3 ${meta.icon_}`} aria-hidden />
                  </span>
                  {meta.label}
                </span>
              );
            })}
            <span className="ml-auto inline-flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded-sm bg-white ring-2 ring-[#e5484d]" aria-hidden />
                人員不足
              </span>
              <span className="inline-flex items-center gap-1">
                <TriangleAlert className="h-3 w-3 text-[#f08300]" aria-hidden />
                競合あり
              </span>
            </span>
          </div>
        </section>

        {/* 右: 本日 + 競合・課題 */}
        <aside className="flex flex-col gap-3">
          <TodayCard
            entries={entries}
            today={today}
            todayInWeek={weekDates.includes(today)}
            projectById={projectById}
            onOpen={setOpenEntryId}
          />

          <section
            className="rounded-xl bg-white shadow-[0_1px_2px_rgba(15,27,45,0.05),0_4px_16px_rgba(15,27,45,0.06)] p-3"
            aria-labelledby="issues-heading"
          >
            <div className="mb-2 flex items-center justify-between">
              <h2 id="issues-heading" className="text-[15px] font-semibold text-[#1b1b1b]">
                未解決の不足・競合
              </h2>
              <span
                className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-bold text-white ${issueCount > 0 ? "bg-[#c62828]" : "bg-emerald-600"}`}
                aria-label={`${issueCount}件`}
              >
                {issueCount}
              </span>
            </div>
            {issueCount === 0 ? (
              <p className="rounded-lg bg-white px-2 py-3 text-center text-[13px] text-[#1a6b3c]">
                今週の人員不足・競合はありません
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                <IssueGroup
                  tone="rose"
                  title="人員不足"
                  desc="必要人数に割当が足りない予定があります"
                  count={shortages.length}
                  defaultOpen
                >
                  {shortages.map((s) => (
                    <ShortageItem
                      key={s.entryId}
                      shortage={s}
                      projectName={projectById.get(s.projectId)?.name ?? ""}
                      onOpen={() => setOpenEntryId(s.entryId)}
                    />
                  ))}
                </IssueGroup>
                <IssueGroup
                  tone="amber"
                  title="競合"
                  desc="同じ人が同じ日に複数現場へ入っています"
                  count={bookings.length}
                  defaultOpen
                >
                  {bookings.map((b) => (
                    <BookingItem
                      key={`${b.memberId}|${b.date}`}
                      booking={b}
                      memberName={memberById.get(b.memberId)?.name ?? b.memberId}
                      entries={entries}
                      projectById={projectById}
                      onOpen={setOpenEntryId}
                    />
                  ))}
                </IssueGroup>
              </div>
            )}
          </section>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#cfcfcf] bg-white px-3 py-2 text-[13px] font-medium text-[#3a3a3a] hover:bg-[#f5f6f5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
            >
              <Printer className="h-3.5 w-3.5" />
              印刷
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#cfcfcf] bg-white px-3 py-2 text-[13px] font-medium text-[#3a3a3a] hover:bg-[#f5f6f5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
            >
              <Download className="h-3.5 w-3.5" />
              CSV出力
            </button>
          </div>
          <p className="text-center text-[11px] text-[#8c8c8c]" aria-live="polite">
            {mode === "demo"
              ? "見本データを表示中:変更は画面内のみで保存されません"
              : isSaving
                ? "保存中…"
                : canEdit
                  ? "変更はすぐに保存されます"
                  : "閲覧のみ(編集は現場リーダー以上)"}
          </p>
        </aside>
      </div>

      {whiteboardTip.node}

      {openEntry && (
        <EntryDialog
          entry={openEntry}
          project={projectById.get(openEntry.projectId)}
          members={members}
          memberById={memberById}
          weekEntries={entries.filter((e) => e.date === openEntry.date)}
          projectById={projectById}
          conflictIds={conflictMap.get(openEntry.id) ?? new Set()}
          labelNames={labels}
          onRenameLabel={renameLabel}
          sameTitleCount={
            entries.filter((e) => e.projectId === openEntry.projectId && e.title === openEntry.title).length
          }
          onColor={(colorSlot, applyToSameTitle) => {
            // 画面には、読み込んである範囲の該当分を先に反映する(範囲外の日は保存後の再読み込みで反映)
            const entryIds = applyToSameTitle
              ? entries
                  .filter((e) => e.projectId === openEntry.projectId && e.title === openEntry.title)
                  .map((e) => e.id)
              : [openEntry.id];
            mutate({ type: "setColor", entryIds, colorSlot }, () =>
              setScheduleEntryColor({ entryId: openEntry.id, colorSlot, applyToSameTitle }),
            );
          }}
          canEdit={canEdit}
          onClose={() => setOpenEntryId(null)}
          onAssign={(memberId) =>
            mutate({ type: "assign", entryId: openEntry.id, memberIds: [memberId] }, () =>
              assignScheduleMembers({ entryId: openEntry.id, profileIds: [memberId] }),
            )
          }
          onUnassign={(memberId) =>
            mutate({ type: "unassign", entryId: openEntry.id, memberId }, () =>
              unassignScheduleMember({ entryId: openEntry.id, profileId: memberId }),
            )
          }
          onTransfer={(memberId, removeEntryIds) => transferMember(memberId, openEntry.id, removeEntryIds)}
          onRequired={(count) =>
            mutate({ type: "setRequired", entryId: openEntry.id, count }, () =>
              setScheduleRequiredCount({ entryId: openEntry.id, count }),
            )
          }
          onDelete={() => {
            const id = openEntry.id;
            setOpenEntryId(null);
            mutate({ type: "delete", entryId: id }, () => deleteScheduleEntry({ entryId: id }));
          }}
        />
      )}

      {memberCell && (
        <AssignDialog
          title={`${memberById.get(memberCell.memberId)?.name ?? ""} さんを割り当て`}
          memberIds={[memberCell.memberId]}
          weekDates={weekDates}
          initialDate={memberCell.date}
          entries={entries}
          projectById={projectById}
          onClose={() => setMemberCell(null)}
          onAssign={(entryId) => {
            const memberIds = [memberCell.memberId];
            mutate({ type: "assign", entryId, memberIds }, () => assignScheduleMembers({ entryId, profileIds: memberIds }));
            setMemberCell(null);
          }}
        />
      )}

      {bulkOpen && (
        <AssignDialog
          title={`${selectedMembers.length}名を一括割り当て`}
          memberIds={selectedMembers}
          memberNames={selectedMembers.map((id) => memberById.get(id)?.name ?? id)}
          weekDates={weekDates}
          initialDate={weekDates.includes(today) ? today : weekStart}
          entries={entries}
          projectById={projectById}
          onClose={() => setBulkOpen(false)}
          onAssign={(entryId) => {
            const memberIds = selectedMembers;
            mutate({ type: "assign", entryId, memberIds }, () => assignScheduleMembers({ entryId, profileIds: memberIds }));
            setSelectedMembers([]);
            setBulkOpen(false);
          }}
        />
      )}

      {addTarget && (
        <AddEntryDialog
          sites={sites}
          members={members}
          weekDates={weekDates}
          initial={addTarget}
          existing={entries}
          labelNames={labels}
          onRenameLabel={renameLabel}
          onClose={() => setAddTarget(null)}
          onCreate={(created) => {
            setAddTarget(null);
            const first = created[0];
            if (!first) return;
            setNotice(mode === "demo" ? periodNotice(created.length, 0) : null);
            // 表示中の範囲に入る日は、画面に先に出す(範囲外の日は保存後の再読み込みで反映される)
            mutate(
              created.map((entry) => ({ type: "create" as const, entry })),
              async () => {
                const result = await createScheduleEntriesForPeriod({
                  projectId: first.projectId,
                  kind: first.kind,
                  title: first.title,
                  start: first.start,
                  end: first.end,
                  requiredCount: first.requiredCount,
                  foremanId: first.foremanId,
                  memo: first.memo,
                  colorSlot: first.colorSlot,
                  days: created.map((entry) => ({ id: entry.id, date: entry.date })),
                });
                // 表示中の範囲の外にすでに予定があった日は、保存のときに飛ばされる。黙って終わらせず件数を伝える
                if (result.ok) {
                  setNotice(periodNotice(result.created ?? created.length, result.skipped ?? 0));
                  // 画面に先に出した分と実際に作られた分がずれる(飛ばした日がある)ときは、読み直して合わせる
                  if ((result.skipped ?? 0) > 0) router.refresh();
                }
                return result;
              },
            );
          }}
        />
      )}
    </div>
  );
}

/* ============================================================
   予定カード(現場別ビューのセル)
   ============================================================ */

function EntryCard({
  entry,
  projectName,
  memberById,
  labelSuffix,
  dim,
  short,
  conflict,
  onOpen,
}: {
  entry: ScheduleEntry;
  projectName: string;
  memberById: Map<string, Member>;
  /** 色ラベルの名前(付いているとき「(製造部)」の形。無ければ空) */
  labelSuffix: string;
  dim: boolean;
  short: boolean;
  conflict: boolean;
  onOpen: () => void;
}) {
  const meta = KIND_META[entry.kind];
  const Icon = meta.icon;
  // カーソルを合わせると、押さなくても中身(時刻・職長・入っている人)が分かる
  const tip = useEntryTip();

  if (entry.kind === "off") {
    return (
      <div className={`flex h-[76px] items-center justify-center rounded-lg border text-xs text-[#5e5e5e] ${meta.card} ${dim ? "opacity-30" : ""}`}>
        休工
      </div>
    );
  }

  const status = [short && `${entry.requiredCount - entry.memberIds.length}名不足`, conflict && "競合あり"]
    .filter(Boolean)
    .join("、");

  return (
    <>
    <button
      type="button"
      onClick={onOpen}
      {...tip.triggerProps(() =>
        entryTipData(entry, `${projectName} ${entry.title}${labelSuffix}`, fmtTipDate(entry.date), memberById),
      )}
      aria-label={`${projectName} ${fmtMd(entry.date)} ${entry.title} ${entry.start}-${entry.end} 割当${entry.memberIds.length}名/必要${entry.requiredCount}名${status ? `(${status})` : ""}`}
      style={{ borderTopColor: entryColor(entry).bg }}
      className={`relative flex h-[76px] w-full flex-col justify-between rounded-lg border border-t-4 border-[#e2e2e2] bg-white px-1.5 py-1 text-left transition hover:bg-[#f5f6f5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] ${
        short ? "ring-2 ring-[#e5484d]" : ""
      } ${dim ? "opacity-30" : ""}`}
    >
      <span className="flex min-w-0 items-center gap-1">
        <Icon className={`h-3.5 w-3.5 flex-shrink-0 ${meta.icon_}`} aria-hidden />
        <span className="truncate text-xs font-semibold text-[#1b1b1b]">{entry.title}</span>
      </span>
      <span className="text-[11px] text-[#5e5e5e]">
        {entry.start}-{entry.end}
      </span>
      <span className="flex items-center justify-between gap-1">
        <span
          className={`inline-flex items-center gap-0.5 rounded-full px-1.5 text-[11px] font-semibold ${
            short ? "bg-[#c62828] text-white" : "bg-white text-[#3a3a3a]"
          }`}
        >
          <Users className="h-2.5 w-2.5" aria-hidden />
          {entry.memberIds.length}/{entry.requiredCount}
        </span>
        {conflict && <TriangleAlert className="h-3.5 w-3.5 text-[#f08300]" aria-hidden />}
      </span>
    </button>
    {tip.node}
    </>
  );
}

/* ============================================================
   右パネル
   ============================================================ */

function TodayCard({
  entries,
  today,
  todayInWeek,
  projectById,
  onOpen,
}: {
  entries: ScheduleEntry[];
  today: string;
  /** 表示中の週に本日が含まれるか(DB モードでは表示中の週しか読み込まないため) */
  todayInWeek: boolean;
  projectById: Map<string, Site>;
  onOpen: (id: string) => void;
}) {
  const todays = entries.filter((e) => e.date === today && isStaffable(e));
  const people = new Set(todays.flatMap((e) => e.memberIds)).size;
  const missing = todays.reduce((s, e) => s + Math.max(0, e.requiredCount - e.memberIds.length), 0);

  return (
    <section className="rounded-xl bg-white shadow-[0_1px_2px_rgba(15,27,45,0.05),0_4px_16px_rgba(15,27,45,0.06)] p-3" aria-labelledby="today-heading">
      <h2 id="today-heading" className="mb-2 text-[15px] font-semibold text-[#1b1b1b]">
        本日のスケジュール
        <span className="ml-1 text-[13px] font-normal text-[#5e5e5e]">
          ({fmtMd(today)} {WEEKDAY[dayOfWeek(today)]})
        </span>
      </h2>
      <div className="mb-3 grid grid-cols-3 divide-x divide-[#ededed] rounded-lg border border-[#ededed] bg-[#f5f6f5] py-1.5 text-center">
        <Stat label="稼働現場" value={todays.length} unit="" />
        <Stat label="稼働人員" value={people} unit="名" />
        <Stat label="不足人数" value={missing} unit="名" alert={missing > 0} />
      </div>
      <div className="mb-1 text-xs font-semibold text-[#5e5e5e]">主な予定</div>
      <ul className="flex flex-col divide-y divide-[#ededed]">
        {!todayInWeek && <li className="py-2 text-xs text-[#8c8c8c]">表示中の週に本日は含まれません</li>}
        {todayInWeek && todays.length === 0 && <li className="py-2 text-xs text-[#8c8c8c]">本日の予定はありません</li>}
        {todays.slice(0, 4).map((e) => {
          const meta = KIND_META[e.kind];
          const Icon = meta.icon;
          return (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => onOpen(e.id)}
                className="flex w-full items-center gap-2 py-1.5 text-left hover:bg-[#f5f6f5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
              >
                <Icon className={`h-3.5 w-3.5 flex-shrink-0 ${meta.icon_}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-[#1b1b1b]">{e.title}</span>
                  <span className="block truncate text-[11px] text-[#5e5e5e]">
                    {shortName(projectById.get(e.projectId)?.name ?? "")}
                  </span>
                </span>
                <span className="text-[11px] text-[#5e5e5e]">
                  {e.start}-{e.end}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function IssueGroup({
  tone,
  title,
  desc,
  count,
  defaultOpen,
  children,
}: {
  tone: "rose" | "amber";
  title: string;
  desc: string;
  count: number;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(!!defaultOpen && count > 0);
  const color = tone === "rose" ? "text-[#c62828]" : "text-[#9a4f00]";
  return (
    <div className="rounded-lg border border-[#e2e2e2] bg-white">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        disabled={count === 0}
        className="flex w-full items-start gap-2 px-2 py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] disabled:cursor-default"
      >
        <TriangleAlert className={`mt-0.5 h-4 w-4 flex-shrink-0 ${color}`} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className={`block text-[13px] font-semibold ${color}`}>{title}</span>
          <span className="block text-[11px] text-[#5e5e5e]">{desc}</span>
        </span>
        <span className={`text-[13px] font-semibold ${count > 0 ? color : "text-[#8c8c8c]"}`}>{count}件</span>
        {count > 0 && (
          <ChevronDown className={`h-4 w-4 text-[#8c8c8c] transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden />
        )}
      </button>
      {open && count > 0 && <ul className="flex flex-col gap-1 border-t border-[#ededed] p-1.5">{children}</ul>}
    </div>
  );
}

function BookingItem({
  booking,
  memberName,
  entries,
  projectById,
  onOpen,
}: {
  booking: DoubleBooking;
  memberName: string;
  entries: ScheduleEntry[];
  projectById: Map<string, Site>;
  onOpen: (id: string) => void;
}) {
  return (
    <li className="rounded bg-[#fff1dd] px-2 py-1.5 text-xs">
      <div className="font-semibold text-[#1b1b1b]">
        {memberName}
        <span className="ml-1 font-normal text-[#5e5e5e]">
          {fmtMd(booking.date)}({WEEKDAY[dayOfWeek(booking.date)]})
        </span>
      </div>
      <div className="mt-0.5 flex flex-wrap gap-1">
        {booking.entryIds.map((id) => {
          const e = entries.find((x) => x.id === id);
          return (
            <button
              key={id}
              type="button"
              onClick={() => onOpen(id)}
              className="rounded border border-[#f5c98a] bg-white px-1.5 py-0.5 text-[11px] text-[#9a4f00] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
            >
              {shortName(projectById.get(e?.projectId ?? "")?.name ?? "")}
            </button>
          );
        })}
      </div>
    </li>
  );
}

function ShortageItem({
  shortage,
  projectName,
  onOpen,
}: {
  shortage: Shortage;
  projectName: string;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-2 rounded bg-[#fdecec] px-2 py-1.5 text-left text-xs hover:bg-[#fbdcdc] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-[#1b1b1b]">{projectName}</span>
          <span className="text-[11px] text-[#5e5e5e]">
            {fmtMd(shortage.date)}({WEEKDAY[dayOfWeek(shortage.date)]}) 割当 {shortage.assigned}/{shortage.required}名
          </span>
        </span>
        <span className="rounded-full bg-[#c62828] px-1.5 text-[11px] font-semibold text-white">{shortage.missing}名不足</span>
      </button>
    </li>
  );
}

/* ============================================================
   予定の詳細ダイアログ(人員の入れ替え・必要人数の変更)
   ============================================================ */

function EntryDialog({
  entry,
  project,
  members,
  memberById,
  weekEntries,
  projectById,
  conflictIds,
  labelNames,
  onRenameLabel,
  sameTitleCount,
  onColor,
  canEdit,
  onClose,
  onAssign,
  onUnassign,
  onTransfer,
  onRequired,
  onDelete,
}: {
  entry: ScheduleEntry;
  project: Site | undefined;
  members: Member[];
  memberById: Map<string, Member>;
  /** 同じ日の全予定(他現場の割当状況を出すため) */
  weekEntries: ScheduleEntry[];
  projectById: Map<string, Site>;
  conflictIds: Set<string>;
  labelNames: ColorLabelNames;
  onRenameLabel: (slot: number, name: string) => void;
  /** 読み込んである範囲で、同じ案件・同じタイトルの予定が何件あるか(この予定を含む) */
  sameTitleCount: number;
  onColor: (colorSlot: number | null, applyToSameTitle: boolean) => void;
  canEdit: boolean;
  onClose: () => void;
  onAssign: (memberId: string) => void;
  onUnassign: (memberId: string) => void;
  /** 時間帯が重なる別の現場から外して、この予定へ移す */
  onTransfer: (memberId: string, removeEntryIds: string[]) => void;
  onRequired: (count: number) => void;
  onDelete: () => void;
}) {
  const [q, setQ] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  // 色ラベルは、期間で作った予定をまとめて変えたいことが多いので、初期値は「すべてに付ける」
  const [applyAll, setApplyAll] = useState(true);
  // 数値の直接入力は確定(フォーカスが外れる / Enter)したときだけ保存する
  const [draftCount, setDraftCount] = useState(String(entry.requiredCount));
  useEffect(() => setDraftCount(String(entry.requiredCount)), [entry.requiredCount]);
  const commitDraft = () => {
    const n = Math.round(Number(draftCount));
    if (Number.isFinite(n) && n >= 1 && n <= MAX_REQUIRED) {
      if (n !== entry.requiredCount) onRequired(n);
    } else {
      setDraftCount(String(entry.requiredCount));
    }
  };
  const meta = KIND_META[entry.kind];
  const Icon = meta.icon;
  const missing = entry.requiredCount - entry.memberIds.length;
  const team = entry.foremanId ? memberById.get(entry.foremanId)?.team : undefined;

  /** その日、ほかの現場に入っているか */
  const otherSite = (memberId: string) =>
    weekEntries.find((e) => e.id !== entry.id && isStaffable(e) && e.memberIds.includes(memberId));
  /** この予定と時間帯が重なる現場(入れるには、そこから外して「移す」必要がある) */
  const blockers = (memberId: string) => blockingEntries(memberId, entry, weekEntries);

  const candidates = members
    .filter((m) => !entry.memberIds.includes(m.id))
    .filter((m) => !q || `${m.name}${m.team}${m.role}`.includes(q))
    .sort((a, b) => rank(a) - rank(b));
  function rank(m: Member) {
    const busy = blockers(m.id).length > 0 ? 2 : otherSite(m.id) ? 1 : 0;
    const sameTeam = m.team === team ? 0 : 1;
    return busy + sameTeam;
  }

  return (
    <Modal labelledBy="entry-dialog-title" onClose={onClose}>
      <div className="flex items-start gap-2 border-b border-[#ededed] px-4 py-3">
        <span className={`flex h-8 w-8 items-center justify-center rounded-lg border ${meta.card}`}>
          <Icon className={`h-4 w-4 ${meta.icon_}`} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-[#5e5e5e]">
            {meta.label}・{fmtMd(entry.date)}({WEEKDAY[dayOfWeek(entry.date)]}) {entry.start}-{entry.end}
          </div>
          <h2 id="entry-dialog-title" className="truncate text-base font-semibold text-[#1b1b1b]">
            {entry.title}
          </h2>
        </div>
        <IconButton label="閉じる" onClick={onClose}>
          <X className="h-4 w-4" />
        </IconButton>
      </div>

      <div className="max-h-[70vh] overflow-y-auto px-4 py-3">
        <dl className="grid grid-cols-[72px_1fr] gap-x-2 gap-y-1 text-[13px]">
          <dt className="text-[#5e5e5e]">案件</dt>
          <dd className="font-medium text-[#1b1b1b]">{project?.name}</dd>
          <dt className="text-[#5e5e5e]">職長</dt>
          <dd className="text-[#1b1b1b]">{entry.foremanId ? memberById.get(entry.foremanId)?.name : "未設定"}</dd>
          <dt className="text-[#5e5e5e]">状態</dt>
          <dd className="text-[#1b1b1b]">{STATUS_LABEL[entry.status]}</dd>
          <dt id="entry-color-label" className="text-[#5e5e5e]">
            色ラベル
          </dt>
          <dd className="flex flex-col gap-1.5">
            {canEdit ? (
              <>
                <ColorLabelSelect
                  value={entry.colorSlot}
                  names={labelNames}
                  labelledBy="entry-color-label"
                  onChange={(slot) => onColor(slot, applyAll)}
                  onRename={onRenameLabel}
                />
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[#3a3a3a]">
                  <input
                    type="checkbox"
                    checked={applyAll}
                    onChange={(e) => setApplyAll(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-[#cfcfcf] text-[#008767] focus:ring-[#008767]"
                  />
                  同じ案件・同じタイトルの予定すべてに付ける
                  {sameTitleCount > 1 && <span className="text-[#5e5e5e]">(表示中の範囲に {sameTitleCount}件)</span>}
                </label>
              </>
            ) : entry.colorSlot ? (
              <ColorLabelChip slot={entry.colorSlot} names={labelNames} className="self-start" />
            ) : (
              <span className="text-[#5e5e5e]">未設定</span>
            )}
          </dd>
          {project?.address && (
            <>
              <dt className="text-[#5e5e5e]">住所</dt>
              <dd className="flex items-center gap-1 text-[#1b1b1b]">
                <MapPin className="h-3 w-3 text-[#8c8c8c]" aria-hidden />
                {project.address}
              </dd>
            </>
          )}
          {entry.memo && (
            <>
              <dt className="text-[#5e5e5e]">メモ</dt>
              <dd className="whitespace-pre-wrap text-[#1b1b1b]">{entry.memo}</dd>
            </>
          )}
        </dl>

        {/* 必要人数 */}
        <div className="mt-3 flex items-center gap-3 rounded-lg border border-[#e2e2e2] bg-[#f5f6f5] px-3 py-2">
          <span className="text-[13px] font-semibold text-[#3a3a3a]">必要人数</span>
          {canEdit && (
          <div className="flex items-center gap-1">
            <IconButton label="必要人数を減らす" onClick={() => onRequired(entry.requiredCount - 1)} disabled={entry.requiredCount <= 1}>
              <Minus className="h-3.5 w-3.5" />
            </IconButton>
            <input
              type="number"
              min={1}
              max={MAX_REQUIRED}
              value={draftCount}
              onChange={(e) => setDraftCount(e.target.value)}
              onBlur={commitDraft}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitDraft();
              }}
              aria-label="必要人数"
              className="w-12 rounded border border-[#cfcfcf] bg-white px-1 py-1 text-center text-[15px] font-semibold focus:border-[#008767] focus:outline-none focus:ring-1 focus:ring-[#008767]"
            />
            <IconButton label="必要人数を増やす" onClick={() => onRequired(entry.requiredCount + 1)} disabled={entry.requiredCount >= MAX_REQUIRED}>
              <Plus className="h-3.5 w-3.5" />
            </IconButton>
            <span className="text-[13px] text-[#5e5e5e]">名</span>
          </div>
          )}
          {!canEdit && <span className="text-[15px] font-semibold text-[#1b1b1b]">{entry.requiredCount}名</span>}
          <span
            role="status"
            className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold ${
              missing > 0 ? "bg-[#fbdcdc] text-[#c62828]" : "bg-[#e6f4ea] text-[#1a6b3c]"
            }`}
          >
            割当 {entry.memberIds.length}/{entry.requiredCount}名{missing > 0 ? `・${missing}名不足` : missing < 0 ? `・${-missing}名超過` : "・充足"}
          </span>
        </div>

        {/* 割当済み */}
        <h3 className="mb-1 mt-3 text-[13px] font-semibold text-[#3a3a3a]">割り当て済み({entry.memberIds.length}名)</h3>
        <ul className="flex flex-col gap-1">
          {entry.memberIds.length === 0 && <li className="text-[13px] text-[#8c8c8c]">まだ誰も割り当てられていません</li>}
          {entry.memberIds.map((id) => {
            const m = memberById.get(id);
            const other = otherSite(id);
            return (
              <li key={id} className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 ${conflictIds.has(id) ? "border-[#f5c98a] bg-[#fff1dd]" : "border-[#ededed]"}`}>
                <Avatar name={m?.name ?? "?"} foreman={id === entry.foremanId} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-[#1b1b1b]">
                    {m?.name}
                    {id === entry.foremanId && <span className="ml-1 text-[11px] font-normal text-[#006c51]">職長</span>}
                  </span>
                  <span className="block text-[11px] text-[#5e5e5e]">
                    {m?.role}・{m?.team}
                  </span>
                  {other && (
                    <span className="flex items-center gap-0.5 text-[11px] font-semibold text-[#9a4f00]">
                      <TriangleAlert className="h-3 w-3" aria-hidden />
                      同日に「{shortName(projectById.get(other.projectId)?.name ?? "")}」にも入っています
                    </span>
                  )}
                </span>
                {canEdit && (
                <button
                  type="button"
                  onClick={() => onUnassign(id)}
                  className="inline-flex items-center gap-1 rounded border border-[#cfcfcf] bg-white px-2 py-1 text-xs text-[#3a3a3a] hover:bg-[#f5f6f5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
                >
                  <UserMinus className="h-3.5 w-3.5" aria-hidden />
                  外す
                </button>
                )}
              </li>
            );
          })}
        </ul>

        {/* 追加候補 */}
        {canEdit && (
        <>
        <div className="mb-1 mt-3 flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-[#3a3a3a]">メンバーを追加</h3>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[#8c8c8c]" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="名前・班で検索"
              aria-label="メンバー検索"
              className="w-40 rounded border border-[#cfcfcf] py-1 pl-6 pr-2 text-[13px] focus:border-[#008767] focus:outline-none focus:ring-1 focus:ring-[#008767]"
            />
          </div>
        </div>
        <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
          {candidates.map((m) => {
            const other = otherSite(m.id);
            const blocked = blockers(m.id);
            return (
              <li key={m.id} className="flex items-center gap-2 rounded-lg border border-[#ededed] px-2 py-1">
                <Avatar name={m.name} foreman={m.isForeman} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] text-[#1b1b1b]">
                    {m.name}
                    <span className="ml-1 text-[11px] text-[#5e5e5e]">
                      {m.role}・{m.team}
                    </span>
                  </span>
                  {blocked.length > 0 ? (
                    <span className="text-[11px] text-[#9a4f00]">
                      同じ時間帯に「{shortName(projectById.get(blocked[0]!.projectId)?.name ?? "")}」に入っています
                    </span>
                  ) : other ? (
                    <span className="text-[11px] text-[#5e5e5e]">
                      この日は「{shortName(projectById.get(other.projectId)?.name ?? "")}」にも入っています(時間帯は別)
                    </span>
                  ) : (
                    <span className="text-[11px] text-[#1a6b3c]">この日は空き</span>
                  )}
                </span>
                {blocked.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => onTransfer(m.id, blocked.map((e) => e.id))}
                    aria-label={`${m.name} を、いまの現場から外してこの予定に移す`}
                    className="inline-flex items-center gap-1 rounded border border-[#9a4f00] bg-white px-2 py-1 text-xs font-semibold text-[#9a4f00] hover:bg-[#fff1dd] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] focus-visible:ring-offset-1"
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden />
                    移す
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAssign(m.id)}
                    className="inline-flex items-center gap-1 rounded bg-[#008767] px-2 py-1 text-xs font-semibold text-white hover:bg-[#006c51] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] focus-visible:ring-offset-1"
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden />
                    入れる
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        </>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[#ededed] px-4 py-2.5">
        {canEdit ? (
          confirmDelete ? (
            <span className="flex items-center gap-2 text-[13px] text-[#c62828]">
              この予定と割り当てを削除しますか?
              <button
                type="button"
                onClick={onDelete}
                className="rounded-lg bg-[#c62828] px-3 py-1 text-[13px] font-semibold text-white hover:bg-[#c62828] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e5484d] focus-visible:ring-offset-1"
              >
                削除する
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg px-2 py-1 text-[13px] text-[#5e5e5e] hover:bg-[#ededed] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
              >
                やめる
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[13px] text-[#c62828] hover:bg-[#fdecec] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e5484d]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              予定を削除
            </button>
          )
        ) : (
          <span className="text-[11px] text-[#8c8c8c]">閲覧のみ</span>
        )}
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg bg-[#1b1b1b] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[#1b1b1b] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] focus-visible:ring-offset-1"
        >
          閉じる
        </button>
      </div>
    </Modal>
  );
}

/* ============================================================
   予定の追加ダイアログ
   ============================================================ */

const DEFAULT_TIMES: Record<EntryKind, [string, string]> = {
  process: ["08:00", "17:00"],
  fieldwork: ["08:00", "17:00"],
  inspection: ["09:00", "12:00"],
  meeting: ["14:00", "15:30"],
  move: ["08:00", "12:00"],
  off: ["", ""],
};

function AddEntryDialog({
  sites,
  members,
  weekDates,
  initial,
  existing,
  labelNames,
  onRenameLabel,
  onClose,
  onCreate,
}: {
  sites: Site[];
  members: Member[];
  weekDates: string[];
  initial: { projectId: string; date: string };
  existing: ScheduleEntry[];
  labelNames: ColorLabelNames;
  onRenameLabel: (slot: number, name: string) => void;
  onClose: () => void;
  /** 期間の各日ぶんの予定(1 日だけなら 1 件) */
  onCreate: (entries: ScheduleEntry[]) => void;
}) {
  const [projectId, setProjectId] = useState(initial.projectId);
  // 期間(開始日〜終了日)。クラフトバンクのスケジュール作成と同じく、同じ内容を期間でまとめて登録する
  const [from, setFrom] = useState(initial.date);
  const [to, setTo] = useState(initial.date);
  const [skipSat, setSkipSat] = useState(false);
  const [skipSun, setSkipSun] = useState(true);
  const [kind, setKind] = useState<EntryKind>("fieldwork");
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(DEFAULT_TIMES.fieldwork[0]);
  const [end, setEnd] = useState(DEFAULT_TIMES.fieldwork[1]);
  const [required, setRequired] = useState(3);
  const [foremanId, setForemanId] = useState("");
  const [memo, setMemo] = useState("");
  const [colorSlot, setColorSlot] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const foremen = members.filter((m) => m.isForeman);

  // 期間の中で実際に作る日(土日の除外と、すでに予定がある日を除く)
  const validRange = !!from && !!to && from <= to;
  const allDays = useMemo(() => {
    if (!validRange) return [];
    const days: string[] = [];
    for (let d = from; d <= to && days.length <= MAX_PERIOD_DAYS; d = addDays(d, 1)) days.push(d);
    return days;
  }, [validRange, from, to]);
  const tooLong = allDays.length > MAX_PERIOD_DAYS;
  const workDays = allDays.filter((d) => {
    const dow = dayOfWeek(d);
    return !(skipSat && dow === 6) && !(skipSun && dow === 0);
  });
  // 表示中の範囲で分かる分だけ先に除く(範囲外の日は、保存時にサーバー側で飛ばす)
  const taken = new Set(existing.filter((e) => e.projectId === projectId).map((e) => e.date));
  const newDays = workDays.filter((d) => !taken.has(d));
  const skippedKnown = workDays.length - newDays.length;

  const changeKind = (k: EntryKind) => {
    setKind(k);
    setStart(DEFAULT_TIMES[k][0]);
    setEnd(DEFAULT_TIMES[k][1]);
    if (k === "off" && !title) setTitle("休工");
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId) return setError("案件を選んでください。");
    if (!title.trim()) return setError("スケジュールタイトルを入力してください。");
    if (!validRange) return setError("終了日は、開始日と同じか後の日にしてください。");
    if (tooLong) return setError(`一度に作成できるのは ${MAX_PERIOD_DAYS} 日分までです。期間を短くしてください。`);
    if (newDays.length === 0) return setError("この期間には、作成できる日がありません(すべて予定があるか、除外されています)。");
    const isOff = kind === "off";
    onCreate(
      newDays.map((date) => ({
        id: crypto.randomUUID(),
        projectId,
        date,
        kind,
        title: title.trim(),
        start: isOff ? "" : start,
        end: isOff ? "" : end,
        requiredCount: isOff ? 0 : required,
        foremanId: foremanId || null,
        memberIds: foremanId && !isOff ? [foremanId] : [],
        status: "planned" as const,
        memo: memo.trim(),
        colorSlot,
      })),
    );
  };

  const field = "w-full rounded-lg border border-[#cfcfcf] px-2 py-1.5 text-[13px] focus:border-[#008767] focus:outline-none focus:ring-1 focus:ring-[#008767]";

  return (
    <Modal labelledBy="add-dialog-title" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="flex items-center gap-2 border-b border-[#ededed] px-4 py-3">
          <CalendarPlus className="h-4 w-4 text-[#008767]" aria-hidden />
          <h2 id="add-dialog-title" className="flex-1 text-base font-semibold text-[#1b1b1b]">
            スケジュール作成
          </h2>
          <IconButton label="閉じる" onClick={onClose}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
        <div className="grid max-h-[70vh] grid-cols-2 gap-x-3 gap-y-2 overflow-y-auto px-4 py-3 text-[13px]">
          <label className="col-span-2 flex flex-col gap-1">
            <span className="font-semibold text-[#3a3a3a]">案件名</span>
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className={field} required>
              <option value="">選択してください</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <div className="col-span-2 flex flex-col gap-1">
            <span id="add-color-label" className="font-semibold text-[#3a3a3a]">
              色ラベル
            </span>
            <ColorLabelSelect
              value={colorSlot}
              names={labelNames}
              labelledBy="add-color-label"
              onChange={setColorSlot}
              onRename={onRenameLabel}
            />
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-[#3a3a3a]">開始日</span>
            <input
              type="date"
              value={from}
              onChange={(e) => {
                const v = e.target.value;
                setFrom(v);
                // 開始日を後ろへ動かしたら、終了日も合わせる(1 日だけの予定を作りやすく)
                if (v && (!to || to < v)) setTo(v);
                setError(null);
              }}
              className={field}
              required
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-[#3a3a3a]">終了日</span>
            <input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => {
                setTo(e.target.value);
                setError(null);
              }}
              className={field}
              required
            />
          </label>
          <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={skipSat}
                onChange={(e) => setSkipSat(e.target.checked)}
                className="h-4 w-4 rounded border-[#cfcfcf] text-[#008767] focus:ring-[#008767]"
              />
              土曜は作らない
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={skipSun}
                onChange={(e) => setSkipSun(e.target.checked)}
                className="h-4 w-4 rounded border-[#cfcfcf] text-[#008767] focus:ring-[#008767]"
              />
              日曜は作らない
            </label>
          </div>
          <p className="col-span-2 rounded-lg bg-[#f5f6f5] px-3 py-2 text-[#3a3a3a]" aria-live="polite">
            {!validRange ? (
              "開始日と終了日を選んでください。"
            ) : tooLong ? (
              `期間が長すぎます(一度に ${MAX_PERIOD_DAYS} 日分まで)。`
            ) : (
              <>
                <strong className="tabular-nums">
                  {from === to ? fmtFull(from) : `${fmtFull(from)} 〜 ${fmtFull(to)}`}
                </strong>
                に、同じ内容で <strong className="tabular-nums">{newDays.length}日分</strong> 作成します。
                {skippedKnown > 0 && `(すでに予定がある ${skippedKnown}日は作りません)`}
              </>
            )}
          </p>
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-[#3a3a3a]">工程タイプ</span>
            <select value={kind} onChange={(e) => changeKind(e.target.value as EntryKind)} className={field}>
              {KIND_ORDER.map((k) => (
                <option key={k} value={k}>
                  {KIND_META[k].label}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            <span className="font-semibold text-[#3a3a3a]">スケジュールタイトル</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={100}
              placeholder="例: 給水管布設"
              className={field}
              required
            />
          </label>
          {kind !== "off" && (
            <>
              <label className="flex flex-col gap-1">
                <span className="font-semibold text-[#3a3a3a]">開始</span>
                <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={field} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-semibold text-[#3a3a3a]">終了</span>
                <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={field} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-semibold text-[#3a3a3a]">必要人数</span>
                <input
                  type="number"
                  min={1}
                  max={MAX_REQUIRED}
                  value={required}
                  onChange={(e) => setRequired(Math.max(1, Math.min(MAX_REQUIRED, Number(e.target.value) || 1)))}
                  className={field}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-semibold text-[#3a3a3a]">職長</span>
                <select value={foremanId} onChange={(e) => setForemanId(e.target.value)} className={field}>
                  <option value="">未設定</option>
                  {foremen.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label className="col-span-2 flex flex-col gap-1">
            <span className="font-semibold text-[#3a3a3a]">メモ(任意)</span>
            <textarea value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={2000} rows={2} className={field} />
          </label>
          {error && (
            <p role="alert" className="col-span-2 text-[#c62828]">
              {error}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-[#ededed] px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-[13px] text-[#5e5e5e] hover:bg-[#ededed] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
          >
            キャンセル
          </button>
          <button
            type="submit"
            disabled={!validRange || tooLong || newDays.length === 0}
            className="rounded-lg bg-[#008767] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[#006c51] disabled:cursor-not-allowed disabled:bg-[#cfcfcf] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] focus-visible:ring-offset-1"
          >
            {newDays.length > 1 ? `${newDays.length}日分を作成する` : "作成する"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ============================================================
   割り当てダイアログ(人別ビューの空き枠 / 一括割り当て)
   ============================================================ */

function AssignDialog({
  title,
  memberIds,
  memberNames,
  weekDates,
  initialDate,
  entries,
  projectById,
  onClose,
  onAssign,
}: {
  title: string;
  memberIds: string[];
  memberNames?: string[];
  weekDates: string[];
  initialDate: string;
  entries: ScheduleEntry[];
  projectById: Map<string, Site>;
  onClose: () => void;
  onAssign: (entryId: string) => void;
}) {
  const [date, setDate] = useState(initialDate);
  const options = entries.filter((e) => e.date === date && isStaffable(e));

  return (
    <Modal labelledBy="assign-dialog-title" onClose={onClose}>
      <div className="flex items-center gap-2 border-b border-[#ededed] px-4 py-3">
        <h2 id="assign-dialog-title" className="flex-1 text-base font-semibold text-[#1b1b1b]">
          {title}
        </h2>
        <IconButton label="閉じる" onClick={onClose}>
          <X className="h-4 w-4" />
        </IconButton>
      </div>
      <div className="px-4 py-3">
        {memberNames && <p className="mb-2 text-[13px] text-[#5e5e5e]">対象: {memberNames.join("、")}</p>}
        <div role="radiogroup" aria-label="日付" className="mb-3 flex flex-wrap gap-1">
          {weekDates.map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={d === date}
              onClick={() => setDate(d)}
              className={`rounded-lg border px-2 py-1 text-[13px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] ${
                d === date ? "border-[#008767] bg-[#008767] font-semibold text-white" : "border-[#cfcfcf] bg-white text-[#3a3a3a] hover:bg-[#f5f6f5]"
              }`}
            >
              {fmtMd(d)}({WEEKDAY[dayOfWeek(d)]})
            </button>
          ))}
        </div>
        <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
          {options.length === 0 && <li className="py-4 text-center text-[13px] text-[#8c8c8c]">この日の現場予定はありません</li>}
          {options.map((e) => {
            const meta = KIND_META[e.kind];
            const Icon = meta.icon;
            const already = memberIds.every((m) => e.memberIds.includes(m));
            const missing = e.requiredCount - e.memberIds.length;
            // 同じ時間帯に別の現場へ入っている人がいる現場には、割り当てできない
            const blocked = memberIds.filter(
              (m) => !e.memberIds.includes(m) && blockingEntries(m, e, entries).length > 0,
            ).length;
            return (
              <li key={e.id}>
                <button
                  type="button"
                  disabled={already || blocked > 0}
                  onClick={() => onAssign(e.id)}
                  className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] ${meta.card}`}
                >
                  <Icon className={`h-4 w-4 flex-shrink-0 ${meta.icon_}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-[#1b1b1b]">
                      {projectById.get(e.projectId)?.name}
                    </span>
                    <span className="block text-[11px] text-[#5e5e5e]">
                      {e.title} {e.start}-{e.end}
                    </span>
                    {blocked > 0 && (
                      <span className="block text-[11px] font-semibold text-[#9a4f00]">
                        同じ時間帯に別の現場へ入っている人が {blocked}名いるため、割り当てできません
                      </span>
                    )}
                  </span>
                  <span className={`rounded-full px-1.5 text-[11px] font-semibold ${missing > 0 ? "bg-[#c62828] text-white" : "bg-white text-[#5e5e5e]"}`}>
                    {already ? "割当済" : missing > 0 ? `${missing}名不足` : `${e.memberIds.length}/${e.requiredCount}名`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}

/* ============================================================
   小さな部品
   ============================================================ */

/** アクセシブルなモーダル(Esc で閉じる / 開いたら中にフォーカス / 閉じたら元に戻す) */
function Modal({ labelledBy, onClose, children }: { labelledBy: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("select, input, textarea, button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && ref.current) {
        // フォーカスをダイアログ内に閉じ込める
        const items = ref.current.querySelectorAll<HTMLElement>(
          "button:not([disabled]), input, select, textarea",
        );
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus();
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1b1b1b]/40 p-4" onMouseDown={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-xl bg-white shadow-xl"
      >
        {children}
      </div>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-7 w-7 items-center justify-center rounded-lg text-[#5e5e5e] hover:bg-[#ededed] disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
    >
      {children}
    </button>
  );
}

function FilterSelect({
  id,
  label,
  value,
  onChange,
  children,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col rounded-lg border border-[#e2e2e2] px-2 py-0.5">
      <label htmlFor={id} className="text-[11px] text-[#5e5e5e]">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-[150px] border-0 bg-transparent p-0 pr-6 text-[13px] font-medium text-[#1b1b1b] focus:ring-0"
      >
        {children}
      </select>
    </div>
  );
}

function ViewTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`-mb-px border-b-2 px-4 py-2.5 text-[15px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] ${
        active
          ? "border-[#008767] font-bold text-[#006c51]"
          : "border-transparent font-medium text-[#5e5e5e] hover:border-[#cfcfcf] hover:text-[#1b1b1b]"
      }`}
    >
      {children}
    </button>
  );
}

function ViewToggle({
  active,
  onClick,
  icon: Icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[13px] font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] ${
        active ? "bg-[#008767] text-white" : "text-[#5e5e5e] hover:bg-[#ededed]"
      }`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {children}
    </button>
  );
}

function Avatar({ name, foreman }: { name: string; foreman?: boolean }) {
  return (
    <span
      className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
        foreman ? "bg-[#008767] text-white" : "bg-[#e2e2e2] text-[#3a3a3a]"
      }`}
      aria-hidden
    >
      {name.charAt(0)}
    </span>
  );
}

function Stat({ label, value, unit, alert }: { label: string; value: number; unit: string; alert?: boolean }) {
  return (
    <div>
      <div className="text-[11px] text-[#5e5e5e]">{label}</div>
      <div className={`text-lg font-bold leading-tight ${alert ? "text-[#c62828]" : "text-[#1b1b1b]"}`}>
        {value}
        <span className="ml-0.5 text-[11px] font-normal">{unit}</span>
      </div>
    </div>
  );
}

function EmptyRow({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="px-3 py-10 text-center text-[13px] text-[#5e5e5e]">
        {children}
      </td>
    </tr>
  );
}

/* ============================================================
   ヘルパー
   ============================================================ */

/** 期間作成の結果の文言 */
function periodNotice(created: number, skipped: number): string {
  if (created === 0) {
    return `作成した予定はありません。指定した ${skipped}日は、すべてすでに予定があるため作りませんでした。`;
  }
  return skipped > 0
    ? `${created}日分の予定を作成しました。${skipped}日は、すでに予定があるため作りませんでした。`
    : `${created}日分の予定を作成しました。`;
}

function dayOfWeek(ymd: string): number {
  return new Date(`${ymd}T00:00:00`).getDay();
}

function fmtMd(ymd: string): string {
  const [, m, d] = ymd.split("-");
  return `${Number(m)}/${Number(d)}`;
}

function fmtFull(ymd: string): string {
  return `${ymd.replaceAll("-", "/")} (${WEEKDAY[dayOfWeek(ymd)]})`;
}

/** 表の中で長い案件名を短くする(「仙台駅前ビル給排水改修」→「仙台駅前ビル」) */
function shortName(name: string): string {
  const m = name.match(/^(.+?)(給排水|給湯|配管|排水|空調|改修|スプリンクラー|新築)/);
  return m?.[1] && m[1].length >= 2 ? m[1] : name.slice(0, 8);
}
