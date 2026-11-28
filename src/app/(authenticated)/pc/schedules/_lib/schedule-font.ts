import { Murecho } from "next/font/google";

/**
 * スケジュール画面(配置盤・週間表・人別の表・ダイアログ)で共通の書体。
 * DESIGN.md §11。next/font は 1 か所で読み込み、各部品はここから使う。
 */
export const scheduleFont = Murecho({
  subsets: ["latin"],
  weight: ["400", "500", "700", "900"],
  display: "swap",
  preload: false,
  fallback: ["Hiragino Sans", "Yu Gothic UI", "sans-serif"],
});
