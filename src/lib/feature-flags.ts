/**
 * 機能の出し入れ(いまは使わない機能を、コードを消さずに隠す)。
 *
 * 2026-11-29 畠中様: 「クエストシステム、車両工具、配置マップは、とりあえず今はいらないので除外。あとで追加するかもしれない」
 *
 * false にした機能は:
 *  - メニュー(サイドバー)とホームの欄・リンクから消える
 *  - URL を直接開いてもホームへ戻される(src/middleware.ts)
 *  - ホームのためのデータ読み込みも行わない
 * 画面やテーブル、保存の処理は残してあるので、true に戻せば元どおり使える。
 *
 * ※ サーバー・ブラウザ・middleware のどこからでも読むため、ここには環境変数や DB を使わず、定数だけを置く。
 */
export const FEATURES = {
  /** クエスト・バッジ・ポイント(ゲーミフィケーション) */
  quests: false,
  /** 車両・工具(運転日報を含む) */
  fleet: false,
  /** 配置マップ */
  dispatchMap: false,
} as const;

export type FeatureKey = keyof typeof FEATURES;

/** 機能ごとの画面の URL(前方一致) */
const FEATURE_PATHS: Record<FeatureKey, string[]> = {
  quests: ["/pc/quests-badges", "/pc/gamification", "/pc/points", "/sp/gamification"],
  fleet: ["/pc/fleet", "/pc/vehicles", "/pc/tools", "/pc/vehicle-runs", "/sp/tools", "/sp/vehicle-runs"],
  dispatchMap: ["/pc/dispatch-map"],
};

const matches = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** その URL が、いま無効にしている機能の画面か */
export function isDisabledFeaturePath(pathname: string): boolean {
  return (Object.keys(FEATURE_PATHS) as FeatureKey[]).some(
    (key) => !FEATURES[key] && FEATURE_PATHS[key].some((prefix) => matches(pathname, prefix)),
  );
}
