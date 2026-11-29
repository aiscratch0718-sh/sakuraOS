import { requireSession } from "@/server/auth/session";
import { loadProjectList } from "@/features/projects/queries";
import { ProjectsListClient } from "./ProjectsListClient";

export const dynamic = "force-dynamic";

/**
 * 案件一覧(PC)。
 *
 * 表示する案件・数字はすべて実データ(src/features/projects/queries.ts)。
 * データが無いときは 0 件・「—」をそのまま出し、見本の数字では埋めない
 * (2026-11-29。それまでは見本の 15 件を表示していた)。
 *
 * 画面の構成はクラフトバンクの「案件一覧」に合わせている(docs/rebuild/CRAFTBANK-PARITY.md)。
 *
 * 役割による出し分け:
 *  - 金額の列(請負金額・売上・原価・粗利)と「詳細」表示: 事務 / 管理者 / system だけ(データも読み込まない)
 *  - 新規登録・ステータス変更・案件の編集: 事務 / 管理者 / system だけ
 */
export default async function PcProjectsPage() {
  const session = await requireSession();
  const data = await loadProjectList(session);

  return (
    <ProjectsListClient rows={data.rows} canEdit={data.canSeeFinance} canSeeFinance={data.canSeeFinance} warnings={data.warnings} />
  );
}
