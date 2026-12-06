import Link from "next/link";
import { redirect } from "next/navigation";
import {
  BadgeCheck,
  Briefcase,
  Building2,
  ChevronRight,
  IdCard,
  JapaneseYen,
  Network,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { requireSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";

type MasterLink = { href: string; label: string; icon: LucideIcon; desc: string };

/**
 * マスタ管理(各マスタの画面へのリンク集)。
 *
 * アイコンはサイドバーと同じ線のアイコン(lucide)・同じ色にそろえる。
 * 2026-12-06 畠中様: 絵文字のアイコンは「いかにも AI で作った感じ」がするので使わない。
 */
const GROUPS: { title: string; items: MasterLink[] }[] = [
  {
    title: "取引・案件",
    items: [
      { href: "/pc/customers", label: "客先マスタ", icon: Building2, desc: "取引先・元請けの管理" },
      { href: "/pc/projects", label: "案件", icon: Briefcase, desc: "案件・現場の登録" },
      { href: "/pc/price-items", label: "単価マスタ", icon: JapaneseYen, desc: "見積項目の単価設定" },
      { href: "/pc/work-classifications", label: "工種マスタ", icon: Wrench, desc: "工事種別の分類" },
    ],
  },
  {
    title: "社員・組織",
    items: [
      { href: "/pc/users", label: "ユーザー管理", icon: Users, desc: "社員アカウント・役割" },
      { href: "/pc/org-departments", label: "部署マスタ", icon: Network, desc: "組織の部署設定" },
      { href: "/pc/org-positions", label: "役職マスタ", icon: IdCard, desc: "役職の定義" },
      { href: "/pc/qualifications", label: "資格マスタ", icon: BadgeCheck, desc: "保有資格の定義" },
    ],
  },
];

export default async function MastersHubPage() {
  const session = await requireSession();
  if (!["office", "ceo", "system"].includes(session.role)) {
    redirect("/pc/home");
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-8 py-8">
      <header className="mb-6">
        <h1 className="text-[22px] font-black text-slate-950">マスタ管理</h1>
        <p className="mt-1 text-[13px] text-slate-600">各マスタの画面へ移動します。</p>
      </header>

      <div className="flex flex-col gap-6">
        {GROUPS.map((group) => (
          <section key={group.title} aria-labelledby={`group-${group.title}`}>
            <h2 id={`group-${group.title}`} className="mb-2 text-[12px] font-bold text-slate-500">
              {group.title}
            </h2>
            <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {group.items.map((m) => {
                const Icon = m.icon;
                return (
                  <li key={m.href}>
                    <Link
                      href={m.href}
                      className="group flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 transition-colors hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      <Icon className="h-5 w-5 shrink-0 text-slate-500" strokeWidth={1.75} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-bold text-slate-900">{m.label}</span>
                        <span className="block text-[12px] text-slate-500">{m.desc}</span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
