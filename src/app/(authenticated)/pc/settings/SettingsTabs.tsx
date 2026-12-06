import Link from "next/link";

/** 設定の画面どうしを行き来するタブ(自社情報 / 外観) */
const TABS = [
  { href: "/pc/settings/company", label: "自社情報" },
  { href: "/pc/settings/branding", label: "外観(ブランディング)" },
] as const;

export function SettingsTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <nav aria-label="設定の種類" className="mb-4 flex gap-1 border-b border-slate-200">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={current === t.href ? "page" : undefined}
          className={`-mb-px border-b-2 px-3 py-2 text-[13px] font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            current === t.href ? "border-blue-700 text-blue-800" : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
