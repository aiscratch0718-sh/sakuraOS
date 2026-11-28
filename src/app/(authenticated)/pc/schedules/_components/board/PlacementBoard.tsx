"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { scheduleFont } from "../../_lib/schedule-font";
import type { Member, ScheduleEntry, Site } from "@/features/schedules/types";
import {
  buildLanes,
  buildTodo,
  entriesByMember,
  familyName,
  idleMembers,
  summarizeDay,
  type Lane,
  type TodoItem,
} from "../../_lib/board-logic";
import { blockingEntries, timesOverlap } from "../../_lib/schedule-logic";
import { ConflictPipes, tokenKey, type PipeConflict } from "./ConflictPipes";
import { HowToDialog } from "./HowToDialog";
import styles from "./board.module.css";

const WEEKDAY = ["日", "月", "火", "水", "木", "金", "土"];
const HOWTO_SEEN_KEY = "sakura-os:schedule-board-howto:v1";
const TOAST_MS = 2600;

/** 選択中の駒。fromEntryId が null なら「待機中」から */
type Picked = { memberId: string; fromEntryId: string | null };

export type PlacementBoardProps = {
  /** 表示する日(YYYY-MM-DD)。親が持ち、週の表の「人員割当」やカレンダーからも切り替える */
  day: string;
  onDayChange: (day: string) => void;
  /** 編集できるロールか(作業員は閲覧のみ) */
  canEdit: boolean;
  /** 表示中の週の 7 日(YYYY-MM-DD) */
  weekDates: string[];
  /** 本日(YYYY-MM-DD、日本時間) */
  today: string;
  sites: Site[];
  members: Member[];
  /** 表示中の週の予定 */
  weekEntries: ScheduleEntry[];
  onAssign: (entryId: string, memberId: string) => void;
  onUnassign: (entryId: string, memberId: string) => void;
  /** 現場へ移す: toEntryId に入れ、removeEntryIds(元の現場・時間帯が重なる現場)から外す */
  onTransfer: (memberId: string, toEntryId: string, removeEntryIds: string[]) => void;
  /** 競合の解消: keepEntryId だけに残し、removeEntryIds から外す */
  onKeepOnly: (memberId: string, keepEntryId: string, removeEntryIds: string[]) => void;
  /** 予定の詳細(必要人数の変更・削除)を開く */
  onOpenEntry: (entryId: string) => void;
  onAddEntry: (projectId: string, date: string) => void;
};

/**
 * 人員割当 = 手配表の「日」表示。1 日分の手配を「人を選んで現場の枠に置く」操作で行う。
 * クラフトバンクの手配表にある「人員割当」(その日だけを開き、メンバーを現場へ割り当てる)に当たる。
 * (S35 では「配置盤」という独立した画面だったが、実画面の確認を受けて手配表の中に位置づけ直した)
 *
 * 操作の入口は 3 つ(DESIGN.md §10):
 *  1. 上の「やること」を上から押す(押すだけで解決)
 *  2. 駒を押して選び → 空き枠を押す(パソコンはドラッグでも可)
 *  3. 「? 使い方」の 3 ステップ案内
 *
 * データの保存・楽観更新・失敗時の巻き戻しは親(SchedulesClient)が行い、
 * この部品は「どの操作をしたいか」を on〜 で伝えるだけにしている。
 */
export function PlacementBoard({
  day,
  onDayChange,
  canEdit,
  weekDates,
  today,
  sites,
  members,
  weekEntries,
  onAssign,
  onUnassign,
  onTransfer,
  onKeepOnly,
  onOpenEntry,
  onAddEntry,
}: PlacementBoardProps) {
  const [picked, setPicked] = useState<Picked | null>(null);
  /** 時間帯が重なる現場に入っている人を置こうとしたときの確認(移す / やめる) */
  const [pendingMove, setPendingMove] = useState<{
    memberId: string;
    fromEntryId: string | null;
    toEntryId: string;
    blockerIds: string[];
  } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [howTo, setHowTo] = useState<{ open: boolean; firstTime: boolean }>({ open: false, firstTime: false });
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);

  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  // 週のどこかに予定がある現場だけを列にする(予定の無い案件まで並べると盤面が埋もれる)
  const boardSites = useMemo(() => {
    const active = new Set(weekEntries.map((e) => e.projectId));
    return sites.filter((s) => active.has(s.id));
  }, [sites, weekEntries]);

  const daySummaries = useMemo(
    () => weekDates.map((d) => ({ date: d, ...summarizeDay(weekEntries.filter((e) => e.date === d)) })),
    [weekDates, weekEntries],
  );

  const dayEntries = useMemo(() => weekEntries.filter((e) => e.date === day), [weekEntries, day]);
  const byMember = useMemo(() => entriesByMember(dayEntries), [dayEntries]);
  const idle = useMemo(() => idleMembers(members, byMember), [members, byMember]);
  const lanes = useMemo(() => buildLanes(boardSites, dayEntries, byMember), [boardSites, dayEntries, byMember]);
  const todo = useMemo(() => buildTodo(lanes, members, byMember), [lanes, members, byMember]);
  const summary = useMemo(() => summarizeDay(dayEntries), [dayEntries]);
  const siteNameByEntry = useMemo(
    () => new Map(lanes.flatMap((l) => (l.entry ? [[l.entry.id, l.site.name] as const] : []))),
    [lanes],
  );

  /* ---------- 通知(画面下に短く出す) ---------- */
  const notify = useCallback((text: string) => setToast({ id: Date.now(), text }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /* ---------- 使い方: 編集できる人には初回だけ自動で出す ---------- */
  useEffect(() => {
    if (!canEdit) return;
    try {
      if (window.localStorage.getItem(HOWTO_SEEN_KEY)) return;
      window.localStorage.setItem(HOWTO_SEEN_KEY, "1");
      setHowTo({ open: true, firstTime: true });
    } catch {
      // localStorage が使えない環境では自動表示しない(「? 使い方」からは開ける)
    }
  }, [canEdit]);

  /* ---------- 選択中は Esc でやめられる ---------- */
  useEffect(() => {
    if (!picked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPicked(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked]);

  const nameOf = (memberId: string) => memberById.get(memberId)?.name ?? "(登録のない人)";

  /* ---------- 操作 ---------- */
  const entryById = useMemo(() => new Map(dayEntries.map((e) => [e.id, e])), [dayEntries]);

  /** 実際に配置する。removeEntryIds があれば、そこから外して移す */
  const commitPlace = (memberId: string, toEntryId: string, removeEntryIds: string[]) => {
    if (removeEntryIds.length > 0) onTransfer(memberId, toEntryId, removeEntryIds);
    else onAssign(toEntryId, memberId);
    notify(
      `${nameOf(memberId)}さんを ${siteNameByEntry.get(toEntryId) ?? "現場"} に${removeEntryIds.length > 0 ? "移しました" : "配置しました"}`,
    );
  };
  const placeInto = (memberId: string, fromEntryId: string | null, toEntryId: string) => {
    setPicked(null);
    if (fromEntryId === toEntryId) return;
    const target = entryById.get(toEntryId);
    if (!target) return;
    // 同じ人を、時間帯の重なる 2 つの現場に入れることはできない。
    // 元の現場以外に重なる現場があれば、黙って二重にせず「移しますか?」と確認する
    const blockerIds = blockingEntries(memberId, target, dayEntries)
      .map((e) => e.id)
      .filter((id) => id !== fromEntryId);
    if (blockerIds.length > 0) {
      setPendingMove({ memberId, fromEntryId, toEntryId, blockerIds });
      return;
    }
    commitPlace(memberId, toEntryId, fromEntryId ? [fromEntryId] : []);
  };
  const backToTray = (memberId: string, fromEntryId: string | null) => {
    setPicked(null);
    if (!fromEntryId) return;
    onUnassign(fromEntryId, memberId);
    notify(`${nameOf(memberId)}さんを ${siteNameByEntry.get(fromEntryId) ?? "現場"} から外しました`);
  };
  const keepOnly = (memberId: string, keepEntryId: string, removeEntryIds: string[]) => {
    setPicked(null);
    onKeepOnly(memberId, keepEntryId, removeEntryIds);
    notify(`${nameOf(memberId)}さんを ${siteNameByEntry.get(keepEntryId) ?? "現場"} だけにしました`);
  };
  const togglePick = (memberId: string, fromEntryId: string | null) => {
    setPicked((prev) =>
      prev && prev.memberId === memberId && prev.fromEntryId === fromEntryId ? null : { memberId, fromEntryId },
    );
  };

  /* ---------- ドラッグ(パソコン向けの近道。同じ操作は押すだけでもできる) ---------- */
  const dragRef = useRef<Picked | null>(null);
  const dropHandlers = (targetId: string, onDropped: (p: Picked) => void) =>
    canEdit
      ? {
          onDragOver: (e: React.DragEvent) => {
            if (!dragRef.current) return;
            e.preventDefault();
            if (dropTarget !== targetId) setDropTarget(targetId);
          },
          onDragLeave: (e: React.DragEvent) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(null);
          },
          onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            const dragged = dragRef.current;
            dragRef.current = null;
            setDropTarget(null);
            if (dragged) onDropped(dragged);
          },
        }
      : {};

  /* ---------- 競合の線 ---------- */
  const lanesRef = useRef<HTMLDivElement>(null);
  const tokenEls = useRef(new Map<string, HTMLElement>());
  const conflicts = useMemo<PipeConflict[]>(() => {
    const laneOrder = new Map(lanes.flatMap((l, i) => (l.entry ? [[l.entry.id, i] as const] : [])));
    return todo.flatMap((t) =>
      t.kind === "duplicate"
        ? [
            {
              memberId: t.member.id,
              entryIds: t.places
                .map((p) => p.entry.id)
                .sort((a, b) => (laneOrder.get(a) ?? 0) - (laneOrder.get(b) ?? 0)),
            },
          ]
        : [],
    );
  }, [todo, lanes]);
  // 列の順番・各列の人数・選択状態が変わると駒の位置が動くので、測り直しのきっかけにする
  const layoutKey = useMemo(
    () => lanes.map((l) => `${l.site.id}:${l.entry?.memberIds.join(",") ?? ""}:${l.open}`).join("|") + `#${picked ? 1 : 0}`,
    [lanes, picked],
  );

  /* ---------- 駒 ---------- */
  const renderToken = (memberId: string, fromEntryId: string | null) => {
    const member = memberById.get(memberId);
    const name = member?.name ?? "(登録のない人)";
    // 競合 = 時間帯が重なる別の現場にも入っている(午前・午後で分かれている掛け持ちは競合ではない)
    const here = fromEntryId ? entryById.get(fromEntryId) : undefined;
    const others = here
      ? (byMember.get(memberId) ?? [])
          .filter((e) => e.id !== here.id && timesOverlap(e, here))
          .map((e) => siteNameByEntry.get(e.id) ?? "別の現場")
      : [];
    const isDup = others.length > 0;
    const isPicked = picked?.memberId === memberId && picked.fromEntryId === fromEntryId;
    const className = [styles.tok, member?.isForeman ? styles.tokLead : "", isDup ? styles.tokDup : ""].join(" ");
    const body = (
      <>
        <span className={styles.face} aria-hidden>
          {name.charAt(0)}
        </span>
        <span className={styles.tokMain}>
          <span className={styles.tokName}>{name}</span>
          {isDup && <span className={styles.tokNote}>{others.join("・")}にも配置</span>}
        </span>
        {isDup ? (
          <span className={`${styles.badge} ${styles.badgeDup}`}>競合</span>
        ) : (
          <span className={styles.tokRole}>{member?.role ?? ""}</span>
        )}
      </>
    );
    const setRef = fromEntryId
      ? (el: HTMLElement | null) => {
          const key = tokenKey(fromEntryId, memberId);
          if (el) tokenEls.current.set(key, el);
          else tokenEls.current.delete(key);
        }
      : undefined;

    if (!canEdit) {
      return (
        <div key={memberId} ref={setRef} className={className}>
          {body}
        </div>
      );
    }
    return (
      <button
        key={memberId}
        ref={setRef}
        type="button"
        className={className}
        draggable
        aria-pressed={isPicked}
        aria-label={`${name}(${member?.role ?? ""})${isDup ? `、${others.join("・")}と競合` : ""}。押して選び、移す先の枠を押します`}
        onClick={() => togglePick(memberId, fromEntryId)}
        onDragStart={(e) => {
          dragRef.current = { memberId, fromEntryId };
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", name);
        }}
        onDragEnd={() => {
          dragRef.current = null;
          setDropTarget(null);
        }}
      >
        {body}
      </button>
    );
  };

  /* ---------- 列 ---------- */
  const renderLane = (lane: Lane) => {
    const { site, entry } = lane;
    const address = site.address.replace("宮城県", "");

    if (!entry || lane.state === "off") {
      return (
        <section key={site.id} className={`${styles.lane} ${styles.laneOff}`} aria-label={site.name}>
          <div className={styles.laneHead}>
            <h3 title={address || undefined}>{site.name}</h3>
          </div>
          <div className={styles.offMsg}>
            <span>{entry ? `休工${entry.title && entry.title !== "休工" ? `(${entry.title})` : ""}` : "この日の予定はありません"}</span>
            {entry
              ? canEdit && (
                  <button type="button" className={styles.detail} style={{ marginLeft: 0 }} onClick={() => onOpenEntry(entry.id)}>
                    予定の詳細
                  </button>
                )
              : canEdit && (
                  <button type="button" className={styles.act} onClick={() => onAddEntry(site.id, day)}>
                    ＋ 予定を追加
                  </button>
                )}
          </div>
        </section>
      );
    }

    const pickedHere = !!picked && entry.memberIds.includes(picked.memberId);
    const laneClass = [
      styles.lane,
      lane.state === "short" ? styles.laneShort : "",
      lane.state === "conflict" ? styles.laneConflict : "",
    ].join(" ");
    const time = entry.start && entry.end ? `${entry.start}〜${entry.end}` : "";
    return (
      <section key={site.id} className={laneClass} aria-label={site.name}>
        <div className={styles.laneHead}>
          <h3 title={address || undefined}>{site.name}</h3>
          <div className={`${styles.laneMeta} ${styles.num}`}>{[entry.title, time].filter(Boolean).join(" ・ ")}</div>
          <div className={styles.need}>
            <b className={styles.num}>
              {entry.memberIds.length}
              <small>/{entry.requiredCount}名</small>
            </b>
            {lane.open > 0 ? (
              <span className={`${styles.badge} ${styles.badgeShort}`}>あと{lane.open}名</span>
            ) : lane.state === "conflict" ? (
              <span className={`${styles.badge} ${styles.badgeDup}`}>競合あり</span>
            ) : (
              <span className={`${styles.badge} ${styles.badgeOk}`}>そろっています</span>
            )}
            <button type="button" className={styles.detail} onClick={() => onOpenEntry(entry.id)}>
              詳細
              <span className="sr-only">({site.name}{canEdit ? "。必要人数の変更・予定の削除" : ""})</span>
            </button>
          </div>
        </div>
        <div
          className={`${styles.slots} ${dropTarget === entry.id ? styles.over : ""}`}
          {...dropHandlers(entry.id, (p) => placeInto(p.memberId, p.fromEntryId, entry.id))}
        >
          {entry.memberIds.map((m) => renderToken(m, entry.id))}
          {Array.from({ length: lane.open }, (_, i) =>
            canEdit ? (
              <button
                key={`open-${i}`}
                type="button"
                className={`${styles.slot} ${picked && !pickedHere ? styles.slotReady : ""}`}
                onClick={() => {
                  if (!picked) notify("先に、待機中の人(または他の現場の人)を押して選んでください");
                  else if (pickedHere) notify(`${nameOf(picked.memberId)}さんは、すでにこの現場に入っています`);
                  else placeInto(picked.memberId, picked.fromEntryId, entry.id);
                }}
              >
                {picked && !pickedHere ? `${familyName(nameOf(picked.memberId))}さんをここに置く` : "＋ 空き"}
              </button>
            ) : (
              <div key={`open-${i}`} className={styles.slot}>
                空き
              </div>
            ),
          )}
          {/* 定員に達している現場にも、選択中なら置けるようにする(応援を足したいとき) */}
          {canEdit && picked && !pickedHere && lane.open === 0 && (
            <button
              type="button"
              className={`${styles.slot} ${styles.slotExtra}`}
              onClick={() => placeInto(picked.memberId, picked.fromEntryId, entry.id)}
            >
              ここに追加(定員超)
            </button>
          )}
        </div>
      </section>
    );
  };

  const dayLabel = fmtDay(day);
  return (
    <section
      className={`${styles.root} ${scheduleFont.className} ${canEdit && picked ? styles.picking : ""}`}
      aria-labelledby="board-title"
    >
      <div className={styles.bar}>
        <h2 id="board-title" className={styles.title}>
          人員割当
        </h2>
        <p className={styles.brief} aria-live="polite">
          {summary.required === 0 ? (
            <>{dayLabel}は、人を配置する予定がありません。</>
          ) : summary.missing > 0 || summary.duplicates > 0 ? (
            <>
              {dayLabel}は
              {summary.missing > 0 && <strong> あと{summary.missing}名 必要</strong>}
              {summary.missing > 0 && summary.duplicates > 0 && "、"}
              {summary.duplicates > 0 && <strong> {summary.duplicates}名が2現場に競合</strong>}
              。{canEdit ? "上の「やること」を上から押すか、待機中の人を空いた枠へ置いてください。" : ""}
            </>
          ) : (
            <>{dayLabel}は全現場そろっています。</>
          )}
        </p>
        <button
          type="button"
          className={styles.help}
          aria-haspopup="dialog"
          onClick={() => setHowTo({ open: true, firstTime: false })}
        >
          ? 使い方
        </button>
      </div>

      <div className={styles.days} role="group" aria-label="日付">
        {daySummaries.map((s) => {
          const dow = new Date(`${s.date}T00:00:00`).getDay();
          return (
            <button
              key={s.date}
              type="button"
              className={`${styles.day} ${s.missing > 0 ? styles.dayShort : ""}`}
              aria-pressed={s.date === day}
              onClick={() => {
                onDayChange(s.date);
                setPicked(null);
              }}
            >
              <span className={styles.dayWeek}>
                {WEEKDAY[dow]}
                {s.date === today && <span className={styles.dayToday}>今日</span>}
              </span>
              <span className={`${styles.dayDate} ${styles.num}`}>{fmtMd(s.date)}</span>
              <span className={`${styles.daySub} ${styles.num}`}>
                {s.required > 0 ? `${s.assigned}/${s.required}名` : "予定なし"}
              </span>
              <span className={styles.dayFlags}>
                {s.missing > 0 && <span className={`${styles.badge} ${styles.badgeShort}`}>不足{s.missing}</span>}
                {s.duplicates > 0 && <span className={`${styles.badge} ${styles.badgeDup}`}>競合{s.duplicates}</span>}
                {s.required > 0 && s.missing === 0 && s.duplicates === 0 && (
                  <span className={`${styles.badge} ${styles.badgeOk}`}>OK</span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div className={styles.todoWrap}>
        <h3 className={styles.todoHead}>
          {dayLabel}のやること
          {canEdit && todo.length > 0 && <small>上から順に押せば、手配が終わります</small>}
        </h3>
        {todo.length === 0 ? (
          <div className={styles.todoDone}>
            {summary.required === 0
              ? "この日は、人を配置する予定がありません。"
              : "✓ 人の足りない現場も、競合もありません。手配は完了です。"}
          </div>
        ) : (
          <ol className={styles.todo}>
            {todo.map((item, i) => (
              <TodoRow
                key={item.kind === "shortage" ? `s-${item.entry.id}` : `d-${item.member.id}`}
                no={i + 1}
                item={item}
                canEdit={canEdit}
                onAssign={(entryId, memberId) => placeInto(memberId, null, entryId)}
                onKeep={keepOnly}
              />
            ))}
          </ol>
        )}
      </div>

      <div className={styles.stage}>
        <aside className={styles.tray} aria-label="待機中の人">
          <h3 className={styles.num}>待機中 {idle.length}名</h3>
          <p>
            {canEdit
              ? "自分で動かすとき:人を押して選び、赤い点線の枠を押す(パソコンはドラッグでも可)"
              : "この日、どの現場にも入っていない人です(閲覧のみ)"}
          </p>
          {canEdit && picked?.fromEntryId && (
            <button type="button" className={styles.back} onClick={() => backToTray(picked.memberId, picked.fromEntryId)}>
              {nameOf(picked.memberId)}さんを待機に戻す
            </button>
          )}
          <div
            className={`${styles.trayDrop} ${dropTarget === "tray" ? styles.over : ""}`}
            {...dropHandlers("tray", (p) => backToTray(p.memberId, p.fromEntryId))}
          >
            {idle.length === 0 ? (
              <div className={styles.trayEmpty}>全員がどこかの現場に入っています</div>
            ) : (
              idle.map((m) => renderToken(m.id, null))
            )}
          </div>
        </aside>

        <div className={styles.boardScroll}>
          {lanes.length === 0 ? (
            <div className={styles.offMsg}>
              <span>この週の予定はまだありません。{canEdit ? "上の「予定を追加」から作成してください。" : ""}</span>
            </div>
          ) : (
            <div className={styles.lanesWrap} ref={lanesRef}>
              <ConflictPipes containerRef={lanesRef} tokenEls={tokenEls} conflicts={conflicts} layoutKey={layoutKey} />
              <div className={styles.lanes}>{lanes.map(renderLane)}</div>
            </div>
          )}
        </div>
      </div>

      {conflicts.length > 0 && <p className={styles.hint}>オレンジの線で結ばれた 2 つの駒は同じ人です。</p>}

      {canEdit && picked && (
        <div className={styles.pickbar} role="status">
          <span>
            <b>{nameOf(picked.memberId)}さん</b>を選択中 → 赤い枠を押すと配置します
          </span>
          <span className={styles.pickActs}>
            {picked.fromEntryId && (
              <button type="button" onClick={() => backToTray(picked.memberId, picked.fromEntryId)}>
                待機に戻す
              </button>
            )}
            <button type="button" onClick={() => setPicked(null)}>
              やめる
            </button>
          </span>
        </div>
      )}

      <div className={`${styles.toast} ${toast ? styles.toastOn : ""}`} role="status" aria-live="polite">
        {toast?.text}
      </div>

      <ConfirmMoveDialog
        open={!!pendingMove}
        fontClassName={scheduleFont.className}
        memberName={pendingMove ? nameOf(pendingMove.memberId) : ""}
        fromNames={
          pendingMove
            ? pendingMove.blockerIds.map((id) => {
                const e = entryById.get(id);
                const time = e && e.start && e.end ? `(${e.start}〜${e.end})` : "";
                return `${siteNameByEntry.get(id) ?? "別の現場"}${time}`;
              })
            : []
        }
        toName={pendingMove ? siteNameByEntry.get(pendingMove.toEntryId) ?? "現場" : ""}
        onCancel={() => setPendingMove(null)}
        onConfirm={() => {
          if (!pendingMove) return;
          const { memberId, fromEntryId, toEntryId, blockerIds } = pendingMove;
          setPendingMove(null);
          commitPlace(memberId, toEntryId, [...(fromEntryId ? [fromEntryId] : []), ...blockerIds]);
        }}
      />

      <HowToDialog
        open={howTo.open}
        firstTime={howTo.firstTime}
        fontClassName={scheduleFont.className}
        onClose={() => setHowTo((prev) => ({ ...prev, open: false }))}
      />
    </section>
  );
}

/* ============================================================
   競合になる配置の確認(移す / やめる)
   ============================================================ */

function ConfirmMoveDialog({
  open,
  fontClassName,
  memberName,
  fromNames,
  toName,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  fontClassName: string;
  memberName: string;
  /** いま入っている、時間帯が重なる現場 */
  fromNames: string[];
  toName: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`${styles.coach} ${fontClassName}`}
      aria-labelledby="board-confirm-title"
      onClose={onCancel}
    >
      <div className={styles.coachBody}>
        <h2 id="board-confirm-title">{memberName}さんは、同じ時間帯に別の現場に入っています</h2>
        <p className={styles.coachLead}>
          同じ人を、時間帯の重なる 2 つの現場には配置できません。
          <br />
          <strong>{fromNames.join("、")}</strong> から外して、<strong>{toName}</strong> に移しますか?
        </p>
        <div className={styles.confirmActs}>
          <button type="button" className={styles.coachCancel} onClick={onCancel}>
            やめる
          </button>
          <button type="button" className={styles.coachGo} onClick={onConfirm} autoFocus>
            移す
          </button>
        </div>
      </div>
    </dialog>
  );
}

/* ============================================================
   「やること」の 1 行
   ============================================================ */

function TodoRow({
  no,
  item,
  canEdit,
  onAssign,
  onKeep,
}: {
  no: number;
  item: TodoItem;
  canEdit: boolean;
  onAssign: (entryId: string, memberId: string) => void;
  onKeep: (memberId: string, keepEntryId: string, removeEntryIds: string[]) => void;
}) {
  if (item.kind === "shortage") {
    return (
      <li className={styles.todoItem}>
        <span className={styles.todoNo} aria-hidden>
          {no}
        </span>
        <div className={styles.todoText}>
          <b>
            {item.site.name}に あと{item.missing}名
          </b>
          {canEdit && <span>空いている人のボタンを押すと、そのまま配置します</span>}
        </div>
        {canEdit && (
          <div className={styles.todoActs}>
            {item.candidates.length === 0 ? (
              <span className={styles.todoNone}>この日に空いている人がいません</span>
            ) : (
              item.candidates.map((m, i) => (
                <button
                  key={m.id}
                  type="button"
                  className={`${styles.act} ${i === 0 ? styles.actPrimary : ""}`}
                  onClick={() => onAssign(item.entry.id, m.id)}
                >
                  ＋ {m.name}を入れる
                </button>
              ))
            )}
          </div>
        )}
      </li>
    );
  }
  return (
    <li className={`${styles.todoItem} ${styles.todoDup}`}>
      <span className={styles.todoNo} aria-hidden>
        {no}
      </span>
      <div className={styles.todoText}>
        <b>
          {item.member.name}さんが {item.places.length}つの現場に入っています
        </b>
        {canEdit && <span>残す現場を押すと、ほかの現場から外します</span>}
      </div>
      {canEdit && (
        <div className={styles.todoActs}>
          {item.places.map((p) => (
            <button
              key={p.entry.id}
              type="button"
              className={styles.act}
              onClick={() =>
                onKeep(
                  item.member.id,
                  p.entry.id,
                  item.places.filter((o) => o.entry.id !== p.entry.id).map((o) => o.entry.id),
                )
              }
            >
              {p.site.name}に残す
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

function fmtMd(ymd: string): string {
  const [, m, d] = ymd.split("-");
  return `${Number(m)}/${Number(d)}`;
}

function fmtDay(ymd: string): string {
  return `${fmtMd(ymd)}(${WEEKDAY[new Date(`${ymd}T00:00:00`).getDay()]})`;
}
