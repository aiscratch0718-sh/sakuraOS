import { requireSession } from "@/server/auth/session";
import { SchedulesClient } from "./SchedulesClient";
import { MOCK_PROJECTS } from "../projects/_data/mock-projects";
import { buildMockEntries, MOCK_MEMBERS } from "./_data/mock-schedules";

export const dynamic = "force-dynamic";

/**
 * スケジュール画面(PC desktop 版)= 手配表 + ホワイトボード。
 *
 * 参照画像「スケジュール.png」準拠:
 *  - 上部: 週ナビ + 絞り込み(案件 / 職長 / 工程タイプ / 警告のみ)+ 表示切替
 *  - 中央: 現場 × 日(手配表)/ 人 × 日(ホワイトボード)
 *  - 右:   本日のスケジュール + 未解決の競合・課題(人員不足 / ダブルブッキング)
 *
 * 各予定は必要人数と割当メンバーを持ち、予定を押すと入れ替え・必要人数変更ができる。
 *
 * TODO(P13-SCH-data): members / schedule_entries / schedule_assignments テーブルから取得し、
 * 編集は Server Action(tenant_id スコープ + 保存前に schedule-logic で検証)で永続化する。
 * 現状は mock(画面内 state のみ、保存されない)。
 */
export default async function SchedulesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  await requireSession();
  const { view } = await searchParams;

  return (
    <SchedulesClient
      projects={MOCK_PROJECTS}
      members={MOCK_MEMBERS}
      initialEntries={buildMockEntries(MOCK_PROJECTS)}
      initialView={view === "member" ? "member" : "site"}
    />
  );
}
