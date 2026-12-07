-- =========================================
-- 0025_project_labor_recount.sql
-- 案件の「人工実績」(project_cost_aggregates)を、足し込みではなく「日報から数え直す」形にする
--
-- 畠中様の指示(2026-12-07): 「差し戻しの日報が引かれない点も直す」
--
-- これまで:
--   日報を出したとき(submit_report3_atomic)にだけ、時間と人件費を足し込んでいた。
--   差し戻し・削除・SQL での直接の投入では数字が変わらず、案件の一覧・詳細の「人工実績」が
--   施工中の予実(差し戻しを除いて日報から数える)と食い違った。
--
-- これから:
--   1. recount_project_labor(案件): その案件の日報から、時間と人件費を数え直して集計表に入れる。
--        時間   = 差し戻されていない日報の作業時間の合計
--        人件費 = 作業時間 × その人のいまの時給(施工中の予実 project_actual_costs と同じ数え方)
--   2. 日報(report3_entries)・日報の行(report3_rows)・時給(profiles.hourly_rate_cents)が
--      変わったら、トリガーが同じトランザクションの中で数え直す。
--   3. submit_report3_atomic からは足し込みをやめる(トリガーが数え直すので、残すと 2 重になる)。
--      それ以外の処理(日報・行・通算・XP・二重送信防止・監査ログ)は変えない。
--   4. いまある数字を 1 回数え直す。
--
-- 設計方針:
--   - 表・列は足さない。消さない。集計表を読む側(案件の一覧・詳細・経費の画面)は変えない。
--   - 数え直しは、案件ごとにロックを取ってから数える(同時に 2 人が日報を出しても、片方が抜けない)。
--   - 何度呼んでも結果は同じ。
--   - 関数は security definer(集計表は利用者から書けないため)。利用者からは直接呼べない。
--
-- 適用状況: 2026-12-07 に本番(SakuraOS)へ適用済み(名前 project_labor_recount)
--
-- 既存依存: public.projects / public.profiles / public.report3_entries / public.report3_rows /
--           public.project_cost_aggregates / public.user_career_totals / public.gamification_events /
--           public.report3_idempotency_log / public.audit_log
-- =========================================

-- 1. 数え直し
create or replace function public.recount_project_labor(p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid;
begin
  if p_project_id is null then
    return;
  end if;
  -- 案件ごとに順番に数える(ロックはトランザクションの終わりに外れる)
  perform pg_advisory_xact_lock(hashtextextended('project_labor:' || p_project_id::text, 0));

  select p.tenant_id into v_tenant from public.projects p where p.id = p_project_id;
  if v_tenant is null then
    return;  -- 案件ごと消されたとき(集計表の行は案件と一緒に消える)
  end if;

  insert into public.project_cost_aggregates (project_id, tenant_id, total_hours, total_labor_cost_cents, last_updated_at)
  select p_project_id, v_tenant,
         coalesce(sum(r.hours), 0),
         coalesce(round(sum(r.hours * coalesce(pr.hourly_rate_cents, 0))), 0)::bigint,
         now()
  from public.report3_entries e
  join public.report3_rows r on r.entry_id = e.id
  left join public.profiles pr on pr.id = e.user_id
  where e.project_id = p_project_id and e.rejected_at is null
  on conflict (project_id) do update
    set total_hours = excluded.total_hours,
        total_labor_cost_cents = excluded.total_labor_cost_cents,
        last_updated_at = excluded.last_updated_at;
end;
$$;

comment on function public.recount_project_labor(uuid) is
  '案件の人工実績(時間・人件費)を日報から数え直して project_cost_aggregates に入れる。差し戻しは数えない';

-- 2-a. 日報が変わったとき(差し戻し・差し戻しの取り消し・案件の付け替え・削除)
create or replace function public.tg_report3_entries_recount_labor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.recount_project_labor(old.project_id);
    return old;
  end if;
  if tg_op = 'UPDATE' and old.project_id is distinct from new.project_id then
    perform public.recount_project_labor(old.project_id);
  end if;
  perform public.recount_project_labor(new.project_id);
  return new;
end;
$$;

drop trigger if exists report3_entries_recount_labor_upd on public.report3_entries;
create trigger report3_entries_recount_labor_upd
  after update of rejected_at, project_id, user_id on public.report3_entries
  for each row
  when (old.rejected_at is distinct from new.rejected_at
        or old.project_id is distinct from new.project_id
        or old.user_id is distinct from new.user_id)
  execute function public.tg_report3_entries_recount_labor();

drop trigger if exists report3_entries_recount_labor_del on public.report3_entries;
create trigger report3_entries_recount_labor_del
  after delete on public.report3_entries
  for each row execute function public.tg_report3_entries_recount_labor();

-- 2-b. 日報の行が変わったとき(追加・時間の修正・削除)
create or replace function public.tg_report3_rows_recount_labor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry   uuid := case when tg_op = 'DELETE' then old.entry_id else new.entry_id end;
  v_project uuid;
begin
  select e.project_id into v_project from public.report3_entries e where e.id = v_entry;
  -- 日報ごと消されたときは日報の側のトリガーが数え直すので、ここでは何もしない
  if v_project is not null then
    perform public.recount_project_labor(v_project);
  end if;
  if tg_op = 'UPDATE' and old.entry_id is distinct from new.entry_id then
    select e.project_id into v_project from public.report3_entries e where e.id = old.entry_id;
    if v_project is not null then
      perform public.recount_project_labor(v_project);
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists report3_rows_recount_labor on public.report3_rows;
create trigger report3_rows_recount_labor
  after insert or delete or update of hours, entry_id on public.report3_rows
  for each row execute function public.tg_report3_rows_recount_labor();

-- 2-c. 時給が変わったとき(その人が日報を出した案件だけ数え直す)
create or replace function public.tg_profiles_recount_labor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project uuid;
begin
  for v_project in
    select distinct e.project_id from public.report3_entries e
    where e.user_id = new.id and e.project_id is not null
    order by e.project_id
  loop
    perform public.recount_project_labor(v_project);
  end loop;
  return null;
end;
$$;

drop trigger if exists profiles_recount_labor on public.profiles;
create trigger profiles_recount_labor
  after update of hourly_rate_cents on public.profiles
  for each row
  when (old.hourly_rate_cents is distinct from new.hourly_rate_cents)
  execute function public.tg_profiles_recount_labor();

-- 利用者からは直接呼べないようにする(トリガーからだけ動く)
revoke all on function public.recount_project_labor(uuid) from public, anon, authenticated;
revoke all on function public.tg_report3_entries_recount_labor() from public, anon, authenticated;
revoke all on function public.tg_report3_rows_recount_labor() from public, anon, authenticated;
revoke all on function public.tg_profiles_recount_labor() from public, anon, authenticated;

-- 3. 日報の提出: 集計表への足し込みをやめる(行を入れた時点でトリガーが数え直す)。ほかは変えない
create or replace function public.submit_report3_atomic(
  p_user_id uuid, p_tenant_id uuid, p_project_id uuid, p_work_date date, p_rows jsonb,
  p_idempotency_key text, p_total_hours numeric, p_requires_approval boolean)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_entry_id uuid;
  v_existing_id uuid;
  v_row jsonb;
begin
  -- 冪等性チェック
  select entry_id into v_existing_id
  from public.report3_idempotency_log
  where idempotency_key = p_idempotency_key;

  if v_existing_id is not null then
    return v_existing_id;
  end if;

  -- (1) entries
  insert into public.report3_entries(tenant_id, user_id, project_id, work_date, requires_leader_approval)
  values (p_tenant_id, p_user_id, p_project_id, p_work_date, p_requires_approval)
  returning id into v_entry_id;

  -- (2) rows
  for v_row in select * from jsonb_array_elements(p_rows)
  loop
    insert into public.report3_rows(entry_id, l1, l2, l3, hours, memo, photo_url, photo_lat, photo_lng, photo_taken_at)
    values (
      v_entry_id,
      v_row->>'l1',
      v_row->>'l2',
      v_row->>'l3',
      (v_row->>'hours')::numeric,
      nullif(v_row->>'memo', ''),
      nullif(v_row->>'photo_url', ''),
      case when v_row ? 'photo_lat' and v_row->>'photo_lat' <> '' then (v_row->>'photo_lat')::numeric else null end,
      case when v_row ? 'photo_lng' and v_row->>'photo_lng' <> '' then (v_row->>'photo_lng')::numeric else null end,
      case when v_row ? 'photo_taken_at' and v_row->>'photo_taken_at' <> '' then (v_row->>'photo_taken_at')::timestamptz else null end
    );
  end loop;

  -- (3) project_cost_aggregates: 行を入れた時点で、トリガー(report3_rows_recount_labor)が
  --     同じトランザクションの中で日報から数え直す。ここでは足し込まない(0025)

  -- (4) user_career_totals の更新
  insert into public.user_career_totals(user_id, tenant_id, total_hours, total_reports, last_report_date, last_updated_at)
  values (p_user_id, p_tenant_id, p_total_hours, 1, p_work_date, now())
  on conflict (user_id) do update
    set total_hours = public.user_career_totals.total_hours + excluded.total_hours,
        total_reports = public.user_career_totals.total_reports + 1,
        last_report_date = greatest(public.user_career_totals.last_report_date, excluded.last_report_date),
        last_updated_at = now();

  -- (5) gamification_events: 提出ボーナス +10 XP
  insert into public.gamification_events(tenant_id, user_id, event_type, xp_delta, source_type, source_id)
  values (p_tenant_id, p_user_id, 'report3.submitted', 10, 'report3_entry', v_entry_id);

  -- 冪等性ログ
  insert into public.report3_idempotency_log(idempotency_key, entry_id, user_id)
  values (p_idempotency_key, v_entry_id, p_user_id);

  -- 監査ログ
  insert into public.audit_log(tenant_id, actor_id, action, target_type, target_id, diff)
  values (p_tenant_id, p_user_id, 'report3.submitted', 'report3_entry', v_entry_id, jsonb_build_object('rows', p_rows, 'totalHours', p_total_hours));

  return v_entry_id;
end;
$function$;

-- 4. いまある数字を 1 回数え直す(日報がある案件と、集計表に行がある案件)
do $$
declare
  v_project uuid;
begin
  for v_project in
    select e.project_id from public.report3_entries e where e.project_id is not null
    union
    select a.project_id from public.project_cost_aggregates a
  loop
    perform public.recount_project_labor(v_project);
  end loop;
end $$;
