import type { MonthlyFinance } from "@/features/dashboard/metrics";
import { EmptyNote } from "./EmptyNote";

/**
 * 月ごとの売上・原価・利益(直近の数か月。実データ)。
 * 売上 = 発行した請求書(税抜)、原価 = 人件費(日報の時間 × 時給)+ 外注・仕入 + 経費。会計上の確定値ではなく概算。
 * 図が読めない人のために、同じ数字を表でも出す(sr-only)。
 */
export function RevenueCostProfitChart({ data, hasData }: { data: MonthlyFinance[]; hasData: boolean }) {
  if (!hasData) {
    return (
      <EmptyNote>
        まだ請求・原価のデータがありません。請求書を発行するか、日報・経費が登録されると表示されます
      </EmptyNote>
    );
  }

  const W = 430;
  const H = 150;
  const PAD = { l: 58, r: 10, t: 10, b: 24 };
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const top = Math.max(1, ...data.map((d) => Math.max(d.revenueYen, d.costYen, d.profitYen)));
  const bottom = Math.min(0, ...data.map((d) => d.profitYen));
  const span = top - bottom;
  const y = (yen: number) => PAD.t + innerH - ((yen - bottom) / span) * innerH;
  const groupW = innerW / data.length;
  const barW = Math.min(12, groupW / 4);
  const man = (yen: number) => Math.round(yen / 10_000).toLocaleString("ja-JP");
  const ticks = [bottom, bottom + span / 2, top];

  return (
    <div className="w-full">
      <div className="mb-1 flex items-center justify-center gap-4 text-[11px] font-medium text-slate-700">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-sm bg-blue-600" aria-hidden />
          売上
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-sm bg-orange-500" aria-hidden />
          原価
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-1 w-4 rounded-sm bg-emerald-700" aria-hidden />
          利益
        </span>
        <span className="text-slate-500">単位: 万円(概算)</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="月ごとの売上・原価・利益のグラフ">
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={PAD.l} y1={y(v)} x2={W - PAD.r} y2={y(v)} stroke="#e2e8f0" strokeWidth="1" />
            <text x={PAD.l - 6} y={y(v) + 4} fontSize="12" fill="#475569" textAnchor="end">
              {man(v)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = PAD.l + groupW * i + groupW / 2;
          return (
            <g key={d.month}>
              <rect
                x={cx - barW - 1}
                y={y(d.revenueYen)}
                width={barW}
                height={Math.max(0, y(0) - y(d.revenueYen))}
                fill="#2563eb"
                rx="1.5"
              />
              <rect
                x={cx + 1}
                y={y(d.costYen)}
                width={barW}
                height={Math.max(0, y(0) - y(d.costYen))}
                fill="#f97316"
                rx="1.5"
              />
              <text x={cx} y={H - 6} fontSize="12" fill="#475569" textAnchor="middle">
                {d.label}
              </text>
            </g>
          );
        })}
        <polyline
          points={data.map((d, i) => `${PAD.l + groupW * i + groupW / 2},${y(d.profitYen)}`).join(" ")}
          fill="none"
          stroke="#047857"
          strokeWidth="2"
        />
        {data.map((d, i) => (
          <circle
            key={d.month}
            cx={PAD.l + groupW * i + groupW / 2}
            cy={y(d.profitYen)}
            r="3"
            fill="#047857"
            stroke="#fff"
            strokeWidth="1"
          />
        ))}
      </svg>
      <table className="sr-only">
        <caption>月ごとの売上・原価・利益(円、概算)</caption>
        <thead>
          <tr>
            <th scope="col">月</th>
            <th scope="col">売上</th>
            <th scope="col">原価</th>
            <th scope="col">利益</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.month}>
              <th scope="row">{d.label}</th>
              <td>{d.revenueYen.toLocaleString("ja-JP")}</td>
              <td>{d.costYen.toLocaleString("ja-JP")}</td>
              <td>{d.profitYen.toLocaleString("ja-JP")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
