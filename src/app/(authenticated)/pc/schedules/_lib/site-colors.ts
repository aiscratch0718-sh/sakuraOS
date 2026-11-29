/**
 * 案件ごとの色(カレンダーの帯・ホワイトボードのマス・手配表のカード上端で共通)。
 *
 * クラフトバンクの「色ラベル」(予定ごとに色を選ぶ)に当たる機能はまだ無いため、
 * 案件 ID から自動で決める。同じ案件はどの画面・どの週でも同じ色になる。
 * 文字はすべて濃色で、地との明度差を 7:1 以上にしてある。色だけでは区別できないので、
 * 使う側は必ず案件名を文字で併記すること。
 */

import { colorLabelDef, readableTextColor } from "@/features/schedules/color-labels";

export type SiteColor = { bg: string; fg: string };

export const SITE_COLORS: SiteColor[] = [
  { bg: "#86d4b0", fg: "#06281c" }, // 緑
  { bg: "#ffbe73", fg: "#3d1f00" }, // 橙
  { bg: "#94c0f7", fg: "#0b2545" }, // 青
  { bg: "#f8a5b8", fg: "#4a0d1c" }, // 桃
  { bg: "#e8e254", fg: "#2e2b00" }, // 黄
  { bg: "#b9dc6f", fg: "#1f3300" }, // 黄緑
  { bg: "#84d6e3", fg: "#06313a" }, // 水色
  { bg: "#cdbcf2", fg: "#26124d" }, // 藤
  { bg: "#f4a47f", fg: "#421500" }, // 朱
  { bg: "#c3cac8", fg: "#1b1b1b" }, // 灰
];

/** 案件 ID → 色(ID の文字から決めるので、並び順や件数が変わっても同じ色のまま) */
export function siteColor(projectId: string): SiteColor {
  let hash = 0;
  for (let i = 0; i < projectId.length; i++) hash = (hash * 31 + projectId.charCodeAt(i)) >>> 0;
  return SITE_COLORS[hash % SITE_COLORS.length]!;
}

/**
 * 予定の色。色ラベルが付いていればその色、付いていなければ案件ごとの自動の色。
 * 画面(カレンダーの帯・ホワイトボードのマス・手配表カードの上端)はすべてこれを使う。
 */
export function entryColor(entry: { projectId: string; colorSlot: number | null }): SiteColor {
  const def = entry.colorSlot ? colorLabelDef(entry.colorSlot) : undefined;
  return def ? { bg: def.color, fg: readableTextColor(def.color) } : siteColor(entry.projectId);
}
