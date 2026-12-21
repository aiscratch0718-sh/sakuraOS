"use client";

import { Check, CircleAlert, CircleCheck } from "lucide-react";
import {
  SHEET_CATEGORY_LABEL,
  formatPercent,
  formatYen,
  summarizeByJob,
  summarizeDay,
  type AutoCheck,
  type SheetRow,
} from "@/features/factory-report/cost";
import { CATEGORY_LABEL, formatHours, formatTime, type ReportRow } from "@/features/factory-report/timeline";
import type { Job, SampleWorker } from "@/features/factory-report/sample-masters";

export type Stage = "input" | "manager" | "sheet";

/** 行の左のふちの色(入力の画面と同じ: 通常=青 / 手直し=赤 / 手待ち=橙 / 間接=紫 / 休憩=緑) */
const EDGE: Record<ReportRow["category"], string> = {
  normal: "border-l-blue",
  rework: "border-l-red",
  waiting: "border-l-amber",
  indirect: "border-l-purple",
  break: "border-l-teal",
};

const STAGES: { key: Stage; label: string; who: string }[] = [
  { key: "input", label: "入力", who: "作業者" },
  { key: "manager", label: "確認", who: "工場長" },
  { key: "sheet", label: "原価管理表", who: "自動" },
];

/** いま 3 段のどこにいるか */
export function StageSteps({ stage }: { stage: Stage }) {
  const current = STAGES.findIndex((s) => s.key === stage);
  return (
    <ol aria-label="日報の流れ" className="mb-4 grid grid-cols-3 gap-1.5">
      {STAGES.map((s, i) => {
        const state = i < current ? "done" : i === current ? "now" : "next";
        return (
          <li
            key={s.key}
            aria-current={state === "now" ? "step" : undefined}
            className={`rounded-btn border px-2 py-1.5 text-center ${
              state === "now"
                ? "border-blue bg-blue text-white"
                : state === "done"
                  ? "border-teal/40 bg-teal-bg text-teal"
                  : "border-line bg-white text-ink-3"
            }`}
          >
            <div className="text-[10px] font-bold opacity-90">
              {i + 1}. {s.who}
            </div>
            <div className="flex items-center justify-center gap-1 text-[12px] font-extrabold">
              {state === "done" && <Check aria-hidden className="h-3 w-3" />}
              {s.label}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** 2 段目: 工場長が確認する画面 */
export function ManagerView({
  today,
  writerName,
  worker,
  clockIn,
  clockOut,
  rows,
  checks,
  jobs,
  fixedIds,
  onAssignJob,
  onBack,
  onApprove,
}: {
  jobs: Job[];
  /** 工場長が工番を直した行 */
  fixedIds: string[];
  onAssignJob: (rowId: string, jobNo: string) => void;
  today: string;
  /** 日報を入れた人(本人、または代わりに入れたリーダー) */
  writerName: string;
  worker: SampleWorker;
  clockIn: number;
  clockOut: number;
  rows: ReportRow[];
  checks: AutoCheck[];
  onBack: () => void;
  onApprove: () => void;
}) {
  const attention = checks.filter((c) => !c.ok);
  return (
    <div className="space-y-4">
      <p className="rounded-btn border border-amber/30 bg-amber-bg/50 px-3 py-2 text-[11px] leading-relaxed text-ink-2">
        ここからは、工場長(管理者)の画面の見本です。作業者が提出した日報が、そのまま届きます。スキャンは要りません。
      </p>

      <section className="panel-pad space-y-2" aria-labelledby="mgr-head">
        <h2 id="mgr-head" className="text-[13px] font-extrabold text-navy">
          届いた日報
        </h2>
        <dl className="grid grid-cols-[5.5rem_1fr] gap-y-1 text-[12px]">
          <dt className="font-bold text-ink-3">日付</dt>
          <dd>{today}</dd>
          <dt className="font-bold text-ink-3">氏名</dt>
          <dd>
            {worker.name}({worker.code}・{worker.grade})
          </dd>
          {writerName !== worker.name && (
            <>
              <dt className="font-bold text-ink-3">記入者</dt>
              <dd>{writerName}(代わりに入力)</dd>
            </>
          )}
          <dt className="font-bold text-ink-3">出勤・退勤</dt>
          <dd>
            {formatTime(clockIn)} 〜 {formatTime(clockOut)}
          </dd>
        </dl>
      </section>

      <section className="panel-pad space-y-2" aria-labelledby="check-head">
        <h2 id="check-head" className="text-[13px] font-extrabold text-navy">
          画面が自動で確かめたこと
        </h2>
        <p className="text-[11px] text-ink-3">紙の手順で「要確認」になっていた項目です。</p>
        <ul className="space-y-1.5">
          {checks.map((c) => (
            <li key={c.key} className="flex items-start gap-2 text-[12px]">
              {c.ok ? (
                <CircleCheck aria-hidden className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" />
              ) : (
                <CircleAlert aria-hidden className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber" />
              )}
              <div>
                <div className="font-bold text-ink">
                  <span className="sr-only">{c.ok ? "問題なし: " : "要確認: "}</span>
                  {c.label}
                </div>
                <div className="text-[11px] text-ink-3">{c.detail}</div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="mgr-rows">
        <h2 id="mgr-rows" className="mb-2 px-1 text-[12px] font-bold text-ink-2">
          作業の行({rows.length} 行)
        </h2>
        <ol className="space-y-2">
          {rows.map((r) => {
            const needsLook = r.jobNo === null && r.processNo !== null && r.processNo < 900;
            return (
              <li key={r.id} className={`panel border-l-[6px] px-3 py-3 text-[12px] ${EDGE[r.category]} ${needsLook ? "bg-amber-bg/40" : ""}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-extrabold text-navy">
                    {formatTime(r.start)} 〜 {formatTime(r.end)}
                  </span>
                  <span className="text-ink-3">{formatHours(r.end - r.start)} 時間</span>
                </div>
                <div className="mt-0.5 font-bold text-ink">
                  {r.processNo !== null && <span className="mr-1 text-ink-3">{r.processNo}</span>}
                  {r.content}
                </div>
                <div className="mt-0.5 text-ink-2">
                  {CATEGORY_LABEL[r.category]}
                  {r.jobNo ? ` / 工番 ${r.jobNo}` : needsLook ? " / 工番 空欄(要確認)" : ""}
                  {r.quantity !== null ? ` / ${r.quantity} ${r.unit}` : ""}
                  {r.unexpected ? " / 突発" : ""}
                </div>
                {r.memo && <div className="mt-0.5 text-[11px] text-ink-3">メモ: {r.memo}</div>}
                {fixedIds.includes(r.id) && <span className="pill-teal mt-1.5">確認済</span>}
                {needsLook && (
                  <div className="mt-2">
                    <div className="mb-1.5 text-[11px] font-bold text-amber">メモの現場名を見て、工番を選んでください</div>
                    <div className="grid grid-cols-3 gap-2">
                      {jobs.map((j) => (
                        <button
                          key={j.no}
                          type="button"
                          onClick={() => onAssignJob(r.id, j.no)}
                          className="min-h-[44px] rounded-btn border border-teal/40 bg-teal-bg text-[13px] font-bold text-teal"
                        >
                          {j.no}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {attention.length > 0 && (
        <p role="status" className="rounded-btn bg-amber-bg px-3 py-2 text-[12px] font-bold text-amber">
          要確認が {attention.length} 件あります。工番のボタンが出ている行で選ぶと、直せます(空欄のまま承認もできます)。
        </p>
      )}

      <div className="grid grid-cols-[1fr_2fr] gap-2">
        <button type="button" onClick={onBack} className="btn-ghost py-3 text-[13px]">
          差戻す
        </button>
        <button type="button" onClick={onApprove} className="btn-teal py-3 text-[14px]">
          確認して承認する
        </button>
      </div>
    </div>
  );
}

/** 3 段目: 原価管理表に入った結果。エクセルの「作業日報」シートと同じ列 */
export function SheetView({
  dateLabel,
  writerName,
  worker,
  rows,
  fixedIds,
  onReset,
  onNext,
}: {
  fixedIds: string[];
  dateLabel: string;
  writerName: string;
  worker: SampleWorker;
  rows: SheetRow[];
  onReset: () => void;
  /** 代わりに入れているとき: 次の人の入力へ */
  onNext?: () => void;
}) {
  const jobs = summarizeByJob(rows);
  const day = summarizeDay(rows);
  const cell = "border border-line px-1.5 py-1 whitespace-nowrap";
  return (
    <div className="space-y-4">
      <div role="status" className="panel-pad flex items-start gap-3 border-emerald-200 bg-emerald-50">
        <CircleCheck aria-hidden className="mt-0.5 h-6 w-6 flex-shrink-0 text-emerald-600" />
        <div>
          <div className="text-[14px] font-extrabold text-emerald-800">原価管理表に入りました(見本)</div>
          <p className="mt-0.5 text-[12px] leading-relaxed text-emerald-900">
            承認と同時に、日報の 1 行が原価管理表の 1 行になります。転記の作業はありません。
          </p>
        </div>
      </div>

      <section className="panel-pad space-y-2" aria-labelledby="sheet-head">
        <h2 id="sheet-head" className="text-[13px] font-extrabold text-navy">
          「作業日報」シートと同じ列
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[72rem] border-collapse text-[11px]">
            <thead>
              <tr className="bg-graybg text-left text-ink-2">
                {[
                  "日付",
                  "工番",
                  "工程No",
                  "工程名",
                  "作業者コード",
                  "表示名",
                  "等級",
                  "作業区分",
                  "作業時間(h)",
                  "作業量",
                  "標準時間換算(h)",
                  "単価(円/h)",
                  "実際原価(円)",
                  "メモ",
                  "読取チェック",
                  "突発",
                  "記入者",
                ].map((h) => (
                  <th key={h} scope="col" className={`${cell} font-bold`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={cell}>{dateLabel}</td>
                  <td className={cell}>{r.jobNo}</td>
                  <td className={cell}>{r.processNo ?? ""}</td>
                  <td className={cell}>{r.processName}</td>
                  <td className={cell}>{worker.code}</td>
                  <td className={cell}>{worker.name}</td>
                  <td className={cell}>{worker.grade}</td>
                  <td className={cell}>{SHEET_CATEGORY_LABEL[r.category]}</td>
                  <td className={`${cell} text-right`}>{r.hours}</td>
                  <td className={`${cell} text-right`}>{r.quantity ?? ""}</td>
                  <td className={`${cell} text-right`}>{r.standardHours ?? ""}</td>
                  <td className={`${cell} text-right`}>{r.rateYen?.toLocaleString("ja-JP") ?? ""}</td>
                  <td className={`${cell} text-right`}>{r.costYen ? r.costYen.toLocaleString("ja-JP") : ""}</td>
                  <td className={cell}>{r.memo}</td>
                  <td className={cell}>
                    {fixedIds.includes(r.id)
                      ? "確認済"
                      : r.jobNo === "" && r.processNo !== null && r.processNo < 900
                        ? "要確認"
                        : ""}
                  </td>
                  <td className={cell}>{r.unexpected ? "○" : ""}</td>
                  <td className={cell}>{writerName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-ink-3">
          表は横に動かせます。標準時間と単価は見本の数字です。「読取チェック」は、紙の読み取りがないので、工場長が直した行(確認済)と、工番が空欄のままの行(要確認)だけに入ります。
        </p>
      </section>

      <section className="panel-pad space-y-2" aria-labelledby="job-head">
        <h2 id="job-head" className="text-[13px] font-extrabold text-navy">
          工番ごとの集計
        </h2>
        {jobs.length === 0 ? (
          <p className="text-[12px] text-ink-3">工番の付いた作業がありません。</p>
        ) : (
          <ul className="space-y-2">
            {jobs.map((j) => (
              <li key={j.jobNo} className="rounded-btn border border-line px-3 py-2 text-[12px]">
                <div className="flex items-baseline justify-between">
                  <span className="text-[13px] font-extrabold text-navy">工番 {j.jobNo}</span>
                  <span className="font-bold text-ink">{formatYen(j.costYen)}</span>
                </div>
                <div className="mt-0.5 text-ink-2">
                  実績 {j.hours} 時間 / 標準 {j.efficiency === null ? "—" : `${j.standardHours} 時間`} / 能率{" "}
                  <span className="font-bold">{formatPercent(j.efficiency)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-line pt-2 text-[12px] text-ink-2">
          この日の就業 {day.workedHours} 時間(休憩を除く)/ 通常の作業 {day.normalHours} 時間 / 稼働率{" "}
          <span className="font-bold">{formatPercent(day.utilization)}</span> / 原価 {formatYen(day.costYen)}
        </div>
        <p className="text-[11px] text-ink-3">
          能率 = 標準時間 ÷ 実績時間(通常の作業で、作業量のある行)。本番では、個人別ではなく等級別に集計します。
        </p>
      </section>

      <section className="panel-pad space-y-1.5" aria-labelledby="gone-head">
        <h2 id="gone-head" className="text-[13px] font-extrabold text-navy">
          紙の手順から、なくなる作業
        </h2>
        <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-ink-2">
          <li>翌朝のスキャン(向きをそろえる・PDF にまとめる)</li>
          <li>AI の読み取りと、「要確認」の行の紙との照合</li>
          <li>エクセルへの転記と、紙の日報の保管</li>
        </ul>
      </section>

      {onNext && (
        <button type="button" onClick={onNext} className="btn-primary w-full py-3 text-[14px]">
          次の人の分を入れる
        </button>
      )}
      <button type="button" onClick={onReset} className="btn-ghost w-full py-3 text-[13px]">
        はじめから試す
      </button>
    </div>
  );
}
