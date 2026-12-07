-- =========================================
-- デモの案件の「人工実績」を、日報から数え直す
--
-- なぜ要るか:
--   案件の一覧・詳細の「人工実績」は、集計表 project_cost_aggregates を読む。
--   この表は、アプリから日報を出したときにだけ足され、日報を消しても減らない。
--   デモでは、日報を SQL で直接入れたり、録画のあとに消したりするので、数字がずれる。
--
-- すること:
--   デモの案件(id が de000000- で始まるもの)だけを、いまある日報から数え直す。
--   差し戻された日報は数えない(施工中の予実の画面と同じ数え方)。
--   何度流しても結果は同じ。デモ以外の案件には触らない。
--
-- migration 0025 を適用したあとは、日報が変わるたびにトリガーが数え直すので、ふつうは流さなくてよい
-- (流しても結果は同じ。ずれを見つけたときの手直し用に残す)
-- いつ流すか: デモの日報を SQL で入れたあと / 録画・体験版づくりのあと(リセットの SQL にも同じ文が入っている)
-- =========================================
insert into public.project_cost_aggregates (project_id, tenant_id, total_hours, total_labor_cost_cents, last_updated_at)
select p.id, p.tenant_id, coalesce(x.hours, 0), coalesce(x.cents, 0), now()
from public.projects p
left join public.project_cost_aggregates a on a.project_id = p.id
left join lateral (
  select sum(r.hours) as hours,
         round(sum(r.hours * coalesce(pr.hourly_rate_cents, 0)))::bigint as cents
  from public.report3_entries e
  join public.report3_rows r on r.entry_id = e.id
  left join public.profiles pr on pr.id = e.user_id
  where e.project_id = p.id and e.rejected_at is null
) x on true
where p.id::text like 'de000000-%'
  and (x.hours is not null or a.project_id is not null)
on conflict (project_id) do update
  set total_hours = excluded.total_hours,
      total_labor_cost_cents = excluded.total_labor_cost_cents,
      last_updated_at = excluded.last_updated_at;
