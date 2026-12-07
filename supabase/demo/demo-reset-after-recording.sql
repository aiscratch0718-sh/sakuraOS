-- =========================================
-- 録画で変わったデータを、録画の前の状態に戻す(撮り直す前に流す)
--   - 動画で作った見積・案件(長町ハウス。id は自動なので客先で見分ける)
--   - 動画で取り込んだ CSV(単価を取り込む前に戻す・新しい 2 品目と取込の記録を消す)
--   - 動画でスマホから出した日報(テスト用の作業員 山田 太郎 が、デモの案件に出したもの)
--   - 体験版を作るときに手配表で入れた人(デモの手配に、id が自動の割当)
--   - デモの案件の「人工実績」(集計表)を、残った日報から数え直す(demo-recount-labor.sql と同じ文)
-- 監査ログは消さない
-- =========================================
begin;
delete from public.estimates
 where customer_id = 'de000000-0000-4000-8001-000000000001' and id::text not like 'de000000-%';
delete from public.projects
 where customer_id = 'de000000-0000-4000-8001-000000000001' and id::text not like 'de000000-%';
update public.cost_items
   set cost_yen = previous_cost_yen, previous_cost_yen = null, cost_changed_at = null
 where id::text like 'de000000-%' and previous_cost_yen is not null;
delete from public.cost_items
 where tenant_id = '00000000-0000-0000-0000-000000000001' and code in ('PEX-20', 'RV-20') and id::text not like 'de000000-%';
delete from public.cost_item_imports
 where tenant_id = '00000000-0000-0000-0000-000000000001' and file_name = 'genka-sample.csv';
-- 二重送信防止の記録が日報を指しているので、先に消す(日報の行 report3_rows は日報と一緒に消える)
delete from public.schedule_assignments
 where entry_id::text like 'de000000-%' and id::text not like 'de000000-%';
delete from public.report3_idempotency_log
 where entry_id in (select id from public.report3_entries
                     where user_id = '55f73ab9-16f2-4dc1-85c8-9faf79138690'
                       and project_id::text like 'de000000-%' and id::text not like 'de000000-%');
delete from public.report3_entries
 where user_id = '55f73ab9-16f2-4dc1-85c8-9faf79138690'
   and project_id::text like 'de000000-%' and id::text not like 'de000000-%';
-- 日報を消しても集計表は減らないので、デモの案件ぶんを数え直す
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
commit;
