import Link from "next/link";
import { Award, Target } from "lucide-react";
import { EmptyNote } from "./EmptyNote";

type Quest = { id: string; name: string; description: string; targetCount: number; rewardXp: number };

/**
 * クエスト・バッジ。登録されているクエストと、自分のバッジの獲得数だけを出す。
 * レベル・XP・クエストの進み具合は、まだ集計の仕組みが無いため表示しない(見本の数字を出さない)。
 */
export function QuestBadgeSummary({
  quests,
  badgeOwned,
  badgeTotal,
}: {
  quests: Quest[];
  badgeOwned: number;
  badgeTotal: number;
}) {
  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex items-center gap-2 rounded-md bg-slate-50 px-2 py-1.5">
        <Award className="h-4 w-4 flex-shrink-0 text-amber-600" aria-hidden />
        <span className="text-[11px] font-bold text-slate-800">獲得したバッジ</span>
        <span className="ml-auto text-[13px] font-black tabular-nums text-slate-950">
          {badgeOwned}
          <span className="text-[11px] font-medium text-slate-500"> / {badgeTotal}種類</span>
        </span>
      </div>
      {quests.length === 0 ? (
        <EmptyNote>進行中のクエストはありません</EmptyNote>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col divide-y divide-slate-100 overflow-hidden">
          {quests.map((q) => (
            <li key={q.id} className="flex items-start gap-2 py-1.5">
              <Target className="mt-0.5 h-4 w-4 flex-shrink-0 text-blue-600" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-bold text-slate-900">{q.name}</span>
                {q.description && <span className="block truncate text-[11px] text-slate-500">{q.description}</span>}
              </span>
              <span className="whitespace-nowrap text-[11px] tabular-nums text-slate-600">
                目標 {q.targetCount}回・{q.rewardXp.toLocaleString("ja-JP")} XP
              </span>
            </li>
          ))}
        </ul>
      )}
      <Link href="/pc/quests-badges" className="self-end text-[11px] font-bold text-blue-700 hover:underline">
        クエスト・バッジを見る ›
      </Link>
    </div>
  );
}
