import { requireSession } from "@/server/auth/session";
import { loadMyNotifications } from "@/features/notifications/queries";
import { NotificationsClient } from "./NotificationsClient";

export const dynamic = "force-dynamic";

/**
 * 通知(PC)。自分あての通知を実データで表示する(notifications テーブル)。
 *
 * 通知は、ほかの処理(ヒヤリハットの報告・領収書の提出など)が作成する。
 * この画面は「読む・既読にする・関連する画面へ進む」だけを行い、通知そのものは作らない。
 * 未読の件数は、サイドバーとホームのベルにも同じ数字が出る(pc/layout.tsx・pc/home)。
 */
export default async function PcNotificationsPage() {
  const session = await requireSession();
  const { items, total, failed } = await loadMyNotifications(session);
  return <NotificationsClient notifications={items} total={total} failed={failed} />;
}
