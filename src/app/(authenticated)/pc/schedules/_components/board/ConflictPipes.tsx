"use client";

import { useCallback, useEffect, useState, type RefObject } from "react";
import styles from "./board.module.css";

export type PipeConflict = {
  memberId: string;
  /** 線の上に出す文字(例:「鈴木 重複」) */
  label: string;
  /** 重複している予定 ID(列の並び順) */
  entryIds: string[];
};

type Pipe = { key: string; d: string; jx: number; jy: number; label: string | null; lx: number; ly: number };

/** 駒の DOM を引くキー */
export function tokenKey(entryId: string, memberId: string): string {
  return `${entryId}|${memberId}`;
}

/**
 * 同じ人が 2 現場に入っているとき、2 つの駒を配管のような線で結ぶ(装飾。意味は駒の「⚠ ○○と重複」の文字で伝える)。
 * 駒の位置を実測して描くため、列の並び替え・幅の変化・書体の読み込み完了のたびに測り直す。
 */
export function ConflictPipes({
  containerRef,
  tokenEls,
  conflicts,
  layoutKey,
}: {
  /** 線を重ねる領域(position: relative)。駒はこの中にあること */
  containerRef: RefObject<HTMLDivElement | null>;
  tokenEls: RefObject<Map<string, HTMLElement>>;
  conflicts: PipeConflict[];
  /** 盤面の並びが変わったら変わる文字列(測り直しのきっかけ) */
  layoutKey: string;
}) {
  const [pipes, setPipes] = useState<Pipe[]>([]);

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const box = container.getBoundingClientRect();
    const next: Pipe[] = [];
    for (const c of conflicts) {
      const rects = c.entryIds
        .map((id) => tokenEls.current.get(tokenKey(id, c.memberId))?.getBoundingClientRect())
        .filter((r): r is DOMRect => !!r);
      for (let k = 0; k < rects.length - 1; k++) {
        const pipe = route(rects[k]!, rects[k + 1]!, box);
        next.push({ ...pipe, key: `${c.memberId}|${k}`, label: pipe.showLabel ? c.label : null });
      }
    }
    setPipes((prev) => (samePipes(prev, next) ? prev : next));
  }, [containerRef, tokenEls, conflicts]);

  // useEffect で測る: この部品は列より先に描かれるため、useLayoutEffect の時点では
  // 親や兄弟(駒)の ref がまだ入っておらず、初回表示で線が出ない
  useEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [measure, containerRef, layoutKey]);

  if (pipes.length === 0) return null;
  return (
    <svg className={styles.pipes} aria-hidden>
      {pipes.map((p) => {
        const width = p.label ? p.label.length * 12 + 14 : 0;
        return (
          <g key={p.key}>
            <path d={p.d} />
            <circle className={styles.pipeJoint} cx={p.jx} cy={p.jy} r={4} />
            {p.label && (
              <>
                <rect className={styles.pipeLabelBox} x={p.lx - width / 2} y={p.ly - 11} width={width} height={22} rx={2} />
                <text className={styles.pipeLabel} x={p.lx} y={p.ly + 4} textAnchor="middle">
                  {p.label}
                </text>
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** 2 つの駒を、直角に曲がる線(角は 8px の丸み)で結ぶ。座標は領域の左上が原点 */
function route(a: DOMRect, b: DOMRect, box: DOMRect) {
  const ox = -box.left;
  const oy = -box.top;
  const R = 8;

  // 縦並び(スマホ幅): 駒の右外を回す。文字を置く幅が無いので線だけにする
  if (Math.abs(a.left - b.left) < 10) {
    const [top, bottom] = a.top <= b.top ? [a, b] : [b, a];
    const x1 = top.right + ox;
    const y1 = top.top + top.height / 2 + oy;
    const y2 = bottom.top + bottom.height / 2 + oy;
    const x = x1 + 14;
    return {
      d: `M${x1} ${y1} H${x - R} Q${x} ${y1} ${x} ${y1 + R} V${y2 - R} Q${x} ${y2} ${x - R} ${y2} H${x1}`,
      jx: x1,
      jy: y1,
      lx: x,
      ly: (y1 + y2) / 2,
      showLabel: false,
    };
  }

  // 横並び: 左の駒の右端 → 右の駒の左端
  const [left, right] = a.left < b.left ? [a, b] : [b, a];
  const x1 = left.right + ox;
  const y1 = left.top + left.height / 2 + oy;
  const x2 = right.left + ox;
  const y2 = right.top + right.height / 2 + oy;
  const mx = (x1 + x2) / 2;
  const dy = y2 > y1 ? R : -R;
  const d =
    Math.abs(y2 - y1) < 2 * R
      ? `M${x1} ${y1} L${x2} ${y2}`
      : `M${x1} ${y1} H${mx - R} Q${mx} ${y1} ${mx} ${y1 + dy} V${y2 - dy} Q${mx} ${y2} ${mx + R} ${y2} H${x2}`;
  return { d, jx: x1, jy: y1, lx: mx, ly: (y1 + y2) / 2, showLabel: true };
}

function samePipes(a: Pipe[], b: Pipe[]): boolean {
  return a.length === b.length && a.every((p, i) => p.key === b[i]!.key && p.d === b[i]!.d && p.label === b[i]!.label);
}
