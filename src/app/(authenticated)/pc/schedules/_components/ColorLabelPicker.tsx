"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Pencil, Tag, X } from "lucide-react";
import {
  COLOR_LABELS,
  COLOR_LABEL_NAME_MAX,
  colorLabelDef,
  colorLabelName,
  readableTextColor,
  type ColorLabelNames,
} from "@/features/schedules/color-labels";

/**
 * 色ラベルの部品(選ぶ / 名前を付け替える / 絞り込む)。
 * クラフトバンクの色ラベルと同じく、色は 30 色で固定、名前は会社ごとに付け替えられる。
 * 色だけで区別させないよう、どこでも必ず名前を文字で併記する。
 */

/** 色ラベル 1 つ分の見た目(色の地 + 名前) */
export function ColorLabelChip({
  slot,
  names,
  className = "",
}: {
  slot: number;
  names: ColorLabelNames;
  className?: string;
}) {
  const def = colorLabelDef(slot);
  if (!def) return null;
  return (
    <span
      style={{ backgroundColor: def.color, color: readableTextColor(def.color) }}
      className={`inline-flex min-w-0 items-center rounded px-2 py-0.5 text-xs font-bold ${className}`}
    >
      <span className="truncate">{colorLabelName(slot, names)}</span>
    </span>
  );
}

/**
 * 色ラベルを 1 つ選ぶ(スケジュール作成・予定の詳細で使う)。
 * 開くと 30 色が並び、各行の鉛筆で名前を付け替えられる(onRename があるとき)。
 */
export function ColorLabelSelect({
  value,
  names,
  onChange,
  onRename,
  disabled,
  labelledBy,
}: {
  /** 選んでいる番号。null = 未設定 */
  value: number | null;
  names: ColorLabelNames;
  onChange: (slot: number | null) => void;
  /** 名前の付け替え。渡さなければ鉛筆を出さない(閲覧のみの人) */
  onRename?: (slot: number, name: string) => void;
  disabled?: boolean;
  /** この欄の見出しの要素 ID */
  labelledBy?: string;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  // 外側を押したら閉じる
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const startEdit = (slot: number) => {
    setEditing(slot);
    setDraft(colorLabelName(slot, names));
  };
  const commitEdit = () => {
    if (editing === null) return;
    const name = draft.trim();
    // 空にしたら初期の名前に戻す(親が「付け替えを消す」として扱う)
    if (name !== colorLabelName(editing, names)) onRename?.(editing, name);
    setEditing(null);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={labelledBy}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
        className="flex w-full items-center gap-2 rounded-lg border border-[#cfcfcf] bg-white px-2 py-1.5 text-left text-[13px] hover:border-[#008767] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {value ? (
          <ColorLabelChip slot={value} names={names} className="flex-1 py-1" />
        ) : (
          <span className="flex flex-1 items-center gap-1.5 text-[#5e5e5e]">
            <Tag className="h-4 w-4" aria-hidden />
            未設定(案件ごとの色で表示)
          </span>
        )}
        <ChevronDown className={`h-4 w-4 flex-shrink-0 text-[#5e5e5e] ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>

      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-labelledby={labelledBy}
          className="absolute left-0 right-0 z-20 mt-1 flex max-h-64 flex-col gap-1 overflow-y-auto rounded-lg border border-[#e2e2e2] bg-white p-1.5 shadow-lg"
        >
          <li role="option" aria-selected={value === null}>
            <button
              type="button"
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] text-[#3a3a3a] hover:bg-[#f5f6f5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
            >
              <span className="flex h-4 w-4 items-center justify-center">
                {value === null && <Check className="h-4 w-4 text-[#008767]" aria-hidden />}
              </span>
              未設定(案件ごとの色で表示)
            </button>
          </li>
          {COLOR_LABELS.map((def) => {
            const selected = value === def.slot;
            const fg = readableTextColor(def.color);
            const name = colorLabelName(def.slot, names);
            return (
              <li key={def.slot} role="option" aria-selected={selected} className="flex items-center gap-1">
                {editing === def.slot ? (
                  // <form> にはしない: この部品はスケジュール作成の <form> の中でも使うため、
                  // 入れ子の form になると、保存を押したときに外側の画面ごと送信されてしまう
                  <div className="flex flex-1 items-center gap-1">
                    <span className="h-7 w-2 flex-shrink-0 rounded-sm" style={{ backgroundColor: def.color }} aria-hidden />
                    <input
                      autoFocus
                      value={draft}
                      maxLength={COLOR_LABEL_NAME_MAX}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          // 外側の form(スケジュール作成)を送信させない
                          e.preventDefault();
                          e.stopPropagation();
                          commitEdit();
                        } else if (e.key === "Escape") {
                          e.stopPropagation();
                          setEditing(null);
                        }
                      }}
                      aria-label={`色ラベル「${name}」の名前`}
                      placeholder={def.defaultName}
                      className="min-w-0 flex-1 rounded border border-[#008767] px-2 py-1 text-[13px] focus:outline-none focus:ring-1 focus:ring-[#008767]"
                    />
                    <button
                      type="button"
                      onClick={commitEdit}
                      className="rounded bg-[#008767] px-2 py-1 text-xs font-bold text-white hover:bg-[#006c51] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] focus-visible:ring-offset-1"
                    >
                      保存
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(null)}
                      aria-label="名前の変更をやめる"
                      className="rounded p-1 text-[#5e5e5e] hover:bg-[#f5f6f5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
                    >
                      <X className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onChange(def.slot);
                        setOpen(false);
                      }}
                      style={{ backgroundColor: def.color, color: fg }}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] font-bold hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1b1b1b] focus-visible:ring-offset-1"
                    >
                      <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center">
                        {selected && <Check className="h-4 w-4" aria-hidden />}
                      </span>
                      <span className="truncate">{name}</span>
                    </button>
                    {onRename && (
                      <button
                        type="button"
                        onClick={() => startEdit(def.slot)}
                        aria-label={`色ラベル「${name}」の名前を変える`}
                        className="rounded p-1.5 text-[#5e5e5e] hover:bg-[#f5f6f5] hover:text-[#1b1b1b] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
                      >
                        <Pencil className="h-4 w-4" aria-hidden />
                      </button>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** 絞り込みの対象。0 は「未設定」 */
export type ColorLabelFilterValue = ReadonlySet<number>;

/**
 * 色ラベルでの絞り込み(複数選べる)。カレンダー・ホワイトボード・手配表で共通。
 * 何も選んでいなければ「すべて表示」。
 */
export function ColorLabelFilter({
  value,
  names,
  /** いま表示している予定で使われている番号(0 = 未設定)。使われているものを上に出す */
  usedSlots,
  onChange,
}: {
  value: ColorLabelFilterValue;
  names: ColorLabelNames;
  usedSlots: ReadonlySet<number>;
  onChange: (next: Set<number>) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = (slot: number) => {
    const next = new Set(value);
    if (next.has(slot)) next.delete(slot);
    else next.add(slot);
    onChange(next);
  };
  // 使われているラベルを先に、そのあと残りを番号順に
  const ordered = [
    ...COLOR_LABELS.filter((d) => usedSlots.has(d.slot)),
    ...COLOR_LABELS.filter((d) => !usedSlots.has(d.slot)),
  ];

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767] ${
          value.size > 0
            ? "border-[#008767] bg-[#e5f3ef] font-bold text-[#006c51]"
            : "border-[#e2e2e2] bg-white text-[#3a3a3a] hover:bg-[#f5f6f5]"
        }`}
      >
        <Tag className="h-4 w-4" aria-hidden />
        色ラベル{value.size > 0 && `(${value.size})`}
        <ChevronDown className={`h-4 w-4 ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <div
          id={panelId}
          role="group"
          aria-label="色ラベルで絞り込み"
          className="absolute left-0 z-30 mt-1 flex max-h-72 w-60 flex-col gap-0.5 overflow-y-auto rounded-lg border border-[#e2e2e2] bg-white p-1.5 shadow-lg"
        >
          <button
            type="button"
            disabled={value.size === 0}
            onClick={() => onChange(new Set())}
            className="mb-1 self-start rounded px-2 py-1 text-xs text-[#006c51] hover:bg-[#e5f3ef] disabled:text-[#8c8c8c] disabled:hover:bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-[#008767]"
          >
            すべてクリア
          </button>
          <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[13px] hover:bg-[#f5f6f5]">
            <input
              type="checkbox"
              checked={value.has(0)}
              onChange={() => toggle(0)}
              className="h-4 w-4 rounded border-[#cfcfcf] text-[#008767] focus:ring-[#008767]"
            />
            未設定
          </label>
          {ordered.map((def) => (
            <label key={def.slot} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[13px] hover:bg-[#f5f6f5]">
              <input
                type="checkbox"
                checked={value.has(def.slot)}
                onChange={() => toggle(def.slot)}
                className="h-4 w-4 rounded border-[#cfcfcf] text-[#008767] focus:ring-[#008767]"
              />
              <span className="h-4 w-4 flex-shrink-0 rounded-sm" style={{ backgroundColor: def.color }} aria-hidden />
              <span className="min-w-0 truncate">{colorLabelName(def.slot, names)}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
