/** 「2026年12月13日」。未入力は「　年　月　日」(画面側で使う。サーバー専用の document.ts と同じ形) */
export function jpLongDateClient(ymd: string | null | undefined): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return "　年　月　日";
  return `${Number(ymd.slice(0, 4))}年${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8, 10))}日`;
}
