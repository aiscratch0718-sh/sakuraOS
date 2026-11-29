/**
 * 手配表(スケジュール)の共通型。
 * 画面(pc/schedules)・読み込み(queries.ts)・書き込み(actions.ts)・mock で共有する。
 * DB との対応は supabase/migrations/0014_schedules.sql を参照。
 */

/** 工程タイプ(schedule_entries.kind) */
export type EntryKind = "process" | "fieldwork" | "inspection" | "meeting" | "move" | "off";
export const ENTRY_KINDS: EntryKind[] = ["process", "fieldwork", "inspection", "meeting", "move", "off"];

/** 必要人数の上限(画面の ± と Server Action の検証で共通) */
export const MAX_REQUIRED_COUNT = 20;

/** 期間でまとめて作るときの上限日数(約 3 か月。誤って長期間を指定したときの歯止め)。画面と Server Action の検証で共通 */
export const MAX_PERIOD_DAYS = 93;

/** 予定の状態(schedule_entries.status) */
export type EntryStatus = "planned" | "confirmed" | "done" | "cancelled";
export const ENTRY_STATUSES: EntryStatus[] = ["planned", "confirmed", "done", "cancelled"];

export type Member = {
  id: string;
  name: string;
  /** 表示用の役割名(職長 / 作業員 / 配管工 など) */
  role: string;
  /** 所属(班)。表示・並び替え用 */
  team: string;
  /** 職長(現場責任者)になれる人か */
  isForeman: boolean;
};

/** 手配表の行 = 現場(案件) */
export type Site = {
  id: string;
  name: string;
  address: string;
  /** 工種(色分け用。DB 由来では空のことがある) */
  workType: string;
  /** 職長名(表示・絞り込み用) */
  leader: string;
};

export type ScheduleEntry = {
  id: string;
  projectId: string;
  /** YYYY-MM-DD */
  date: string;
  kind: EntryKind;
  title: string;
  /** HH:mm(休工などは空文字) */
  start: string;
  end: string;
  /** 必要人数(職長含む) */
  requiredCount: number;
  foremanId: string | null;
  /** 割り当てメンバー ID */
  memberIds: string[];
  status: EntryStatus;
  memo: string;
  /** 色ラベルの番号(1〜30)。null = 未設定(案件ごとの自動の色で表示)。定義は color-labels.ts */
  colorSlot: number | null;
};

/** "live" = Supabase のテーブルから読み書き / "demo" = テーブル未作成のため見本データ(保存なし) */
export type ScheduleMode = "live" | "demo";
