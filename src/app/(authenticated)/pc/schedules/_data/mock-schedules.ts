/**
 * 手配表(スケジュール)用 Mock データ。
 *
 * 宮城県の配管現場(pc/projects の MOCK_PROJECTS)に対して、
 * 「現場 × 日」の予定(工程)と、各予定の必要人数・割り当てメンバーを持たせる。
 *
 * 本実装(P13-SCH-data)では Supabase の
 *   members / schedule_entries / schedule_assignments
 * から取得する想定(migration 案は supabase/migrations の draft を参照)。
 *
 * 生成は決定的(乱数なし)。毎回同じデータになるので、画面確認・スクショが安定する。
 */

import type { ProjectRow } from "../../projects/_data/mock-projects";

/* ============================================================
   型
   ============================================================ */

export type MemberRole = "職長" | "配管工" | "見習い";

export type Member = {
  id: string;
  name: string;
  role: MemberRole;
  /** 所属(班)。表示・絞り込み用 */
  team: string;
};

/** 予定の種別(参照画像の「工程タイプ」凡例に対応) */
export type EntryKind = "process" | "fieldwork" | "inspection" | "meeting" | "move" | "off";

export type ScheduleEntry = {
  id: string;
  projectId: string;
  /** YYYY-MM-DD */
  date: string;
  kind: EntryKind;
  title: string;
  /** HH:mm */
  start: string;
  /** HH:mm */
  end: string;
  /** 必要人数(職長含む)。休工は 0 */
  requiredCount: number;
  /** 職長(現場責任者)のメンバー ID */
  foremanId: string | null;
  /** 割り当てメンバー ID(職長含む) */
  memberIds: string[];
};

/* ============================================================
   メンバー(職長 7 名 + 作業員 19 名 + 応援 3 名)
   ============================================================ */

/** 案件 ID → 班の構成(先頭が職長) */
const TEAM_PLAN: Record<string, { team: string; foreman: [string, string]; workers: [string, string, MemberRole][] }> = {
  p1: {
    team: "仙台1班",
    foreman: ["m-tanaka", "田中 一郎"],
    workers: [
      ["m-ono", "小野 誠", "配管工"],
      ["m-kudo", "工藤 亮", "配管工"],
      ["m-abe", "阿部 大樹", "配管工"],
      ["m-chiba", "千葉 蓮", "見習い"],
    ],
  },
  p2: {
    team: "泉班",
    foreman: ["m-suzuki", "鈴木 健太"],
    workers: [
      ["m-sasaki", "佐々木 優", "配管工"],
      ["m-oikawa", "及川 翼", "配管工"],
      ["m-endo", "遠藤 陸", "見習い"],
    ],
  },
  p3: {
    team: "石巻班",
    foreman: ["m-takahashi", "高橋 健"],
    workers: [
      ["m-kikuchi", "菊地 剛", "配管工"],
      ["m-sato2", "佐藤 隼人", "配管工"],
      ["m-takeda", "武田 悠真", "見習い"],
    ],
  },
  p4: {
    team: "多賀城班",
    foreman: ["m-ito", "伊藤 翔太"],
    workers: [
      ["m-goto", "後藤 純", "配管工"],
      ["m-hatakeyama", "畠山 颯", "配管工"],
    ],
  },
  p7: {
    team: "気仙沼班",
    foreman: ["m-watanabe", "渡辺 直也"],
    workers: [
      ["m-onodera", "小野寺 聡", "配管工"],
      ["m-murakami", "村上 慎", "見習い"],
    ],
  },
  p10: {
    team: "塩竈班",
    foreman: ["m-saito", "斎藤 拓也"],
    workers: [
      ["m-kumagai", "熊谷 大地", "配管工"],
      ["m-yamauchi", "山内 楓", "配管工"],
    ],
  },
  p11: {
    team: "富谷班",
    foreman: ["m-kato", "加藤 翔"],
    workers: [
      ["m-ota", "太田 拓海", "配管工"],
      ["m-hayasaka", "早坂 瑛太", "配管工"],
      ["m-shoji", "庄司 海斗", "見習い"],
    ],
  },
};

/** どの現場にも固定されていない応援要員 */
const FLOATERS: Member[] = [
  { id: "m-nakamura", name: "中村 啓介", role: "職長", team: "応援" },
  { id: "m-morita", name: "森田 健", role: "配管工", team: "応援" },
  { id: "m-yamada", name: "山田 太郎", role: "見習い", team: "応援" },
];

export const MOCK_MEMBERS: Member[] = [
  ...Object.values(TEAM_PLAN).flatMap((t) => [
    { id: t.foreman[0], name: t.foreman[1], role: "職長" as const, team: t.team },
    ...t.workers.map(([id, name, role]) => ({ id, name, role, team: t.team })),
  ]),
  ...FLOATERS,
];

/* ============================================================
   予定生成
   ============================================================ */

/** 工種ごとの工程名(現場作業) */
const PROCESS_TITLES: Record<string, string[]> = {
  給排水工事: ["給水管布設", "排水管接続", "継手・支持金物", "通水試験"],
  給湯設備工事: ["給湯配管", "ボイラー据付", "保温工事", "試運転調整"],
  排水管工事: ["管路掘削", "管渠敷設", "埋戻し・復旧", "勾配確認"],
  配管点検工事: ["点検作業", "圧力試験", "漏水調査", "報告書作成"],
  改修工事: ["既設撤去", "新設配管", "復旧工事", "仕上げ"],
  ガス配管工事: ["ガス管敷設", "気密試験", "接続作業", "検査立会"],
};

export const DEMO_WEEK_START = "2026-05-25";
export const DEMO_TODAY = "2026-05-28";

/** 予定を生成する期間(デモ用:5/11 〜 6/21 の 6 週) */
const RANGE_START = "2026-05-11";
const RANGE_DAYS = 42;

export function buildMockEntries(projects: ProjectRow[]): ScheduleEntry[] {
  const entries: ScheduleEntry[] = [];
  const target = projects.filter((p) => TEAM_PLAN[p.id]);

  for (let i = 0; i < RANGE_DAYS; i++) {
    const date = addDays(RANGE_START, i);
    const dow = new Date(`${date}T00:00:00`).getDay(); // 0=日
    if (dow === 0) continue; // 日曜は予定なし

    target.forEach((p, idx) => {
      if (date < p.startedAt || date > p.dueAt) return;
      const plan = TEAM_PLAN[p.id]!;
      const teamIds = [plan.foreman[0], ...plan.workers.map((w) => w[0])];
      const seed = idx + i;
      const id = `e-${p.id}-${date}`;

      // 土曜は隔週で休工
      if (dow === 6 && seed % 2 === 0) {
        entries.push({
          id, projectId: p.id, date, kind: "off", title: "休工",
          start: "", end: "", requiredCount: 0, foremanId: null, memberIds: [],
        });
        return;
      }

      const kind: EntryKind =
        dow === 6 ? "move"
          : seed % 9 === 4 ? "inspection"
            : seed % 11 === 7 ? "meeting"
              : seed % 3 === 0 ? "process"
                : "fieldwork";

      const titles = PROCESS_TITLES[p.workType] ?? ["現場作業"];
      const title =
        kind === "inspection" ? "社内検査"
          : kind === "meeting" ? "元請定例会議"
            : kind === "move" ? "資材搬入・片付け"
              : titles[seed % titles.length]!;

      const [start, end] =
        kind === "inspection" ? ["09:00", "12:00"]
          : kind === "meeting" ? ["14:00", "15:30"]
            : kind === "move" ? ["08:00", "12:00"]
              : ["08:00", "17:00"];

      const required =
        kind === "meeting" ? 2
          : kind === "inspection" || kind === "move" ? Math.min(3, teamIds.length)
            : teamIds.length;

      entries.push({
        id, projectId: p.id, date, kind, title, start, end,
        requiredCount: required,
        foremanId: plan.foreman[0],
        memberIds: teamIds.slice(0, required),
      });
    });
  }

  applyDemoScenarios(entries);
  return entries;
}

/**
 * デモ用に「人員不足」「重複(ダブルブッキング)」をいくつか仕込む。
 * 実データでは当然この処理はなく、実際の割当がそのまま入る。
 */
function applyDemoScenarios(entries: ScheduleEntry[]) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const edit = (id: string, fn: (e: ScheduleEntry) => void) => {
    const e = byId.get(id);
    if (e && e.kind !== "off") fn(e);
  };

  // 人員不足: 富谷 5/27 は必要 6 名に増員(配管の立上り集中日)
  edit("e-p11-2026-05-27", (e) => { e.requiredCount = 6; });
  // 人員不足: 泉中央 5/29 は見習いが休み
  edit("e-p2-2026-05-29", (e) => { e.memberIds = e.memberIds.filter((m) => m !== "m-endo"); });

  // 重複: 小野 誠(仙台1班)を 5/28 に塩竈へも応援で入れてしまっている
  edit("e-p10-2026-05-28", (e) => { e.requiredCount += 1; e.memberIds.push("m-ono"); });
  // 重複: 菊地 剛(石巻班)を 5/26 に気仙沼にも入れている
  edit("e-p7-2026-05-26", (e) => { e.requiredCount += 1; e.memberIds.push("m-kikuchi"); });
}

/* ============================================================
   日付ヘルパー(タイムゾーンずれを避けるため文字列で扱う)
   ============================================================ */

export function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toYmd(d);
}

export function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
