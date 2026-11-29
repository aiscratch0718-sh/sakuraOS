import styles from "./schedule-font.module.css";

/**
 * スケジュール管理(カレンダー・ホワイトボード・手配表・人員割当・ダイアログ)で共通の書体。
 * 端末の標準書体を使う(定義と理由は schedule-font.module.css)。外部からの書体の取得はしない。
 * 使い方: className に scheduleFont.className を付ける。
 */
export const scheduleFont: { className: string } = { className: styles.font ?? "" };
