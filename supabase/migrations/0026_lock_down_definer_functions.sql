-- =========================================
-- 0026_lock_down_definer_functions.sql
-- ログインしていない人や、権限の無い人から呼べてしまう関数をふさぐ
--
-- 畠中様の指示(2026-12-07): 日報の提出がログインなしでも呼べる穴を「直す」
--
-- 見つかったこと(どれも security definer で、anon にも実行が許されていて、中で呼び出した人を確かめていない):
--   submit_report3_atomic        誰の日報かを引数で受け取る → 他人の名前で日報を入れられる
--   award_points                 誰にでもポイントを足し引きできる
--   recalculate_skill_parameters 誰のスキル値でも 0 に戻せる(アプリからは呼んでいない)
--   evaluate_badges_for_user     誰のバッジ判定でも走らせられる
--   next_doc_number              ほかのテナントの見積・請求の件数が分かる
--
-- 直し方:
--   1. 5 つとも、anon(ログインなし)と public から実行の許可を外す。
--   2. 関数の中で、呼び出した人を確かめる。
--        submit_report3_atomic    … 本人(auth.uid())の日報だけ。テナントと案件も確かめる
--        award_points             … 事務 / 管理者 / system が、同じテナントの人にだけ
--        evaluate_badges_for_user … 本人か、同じテナントの 事務 / 管理者 / system
--        next_doc_number          … 自分のテナントだけ
--      auth.uid() が無い呼び出し(DB の管理者・service_role・pg_cron)は、anon を外したので
--      利用者からは届かない。award_points / evaluate_badges_for_user / next_doc_number は、
--      将来のバッチのためにそのまま通す。submit_report3_atomic は通さない(日報は必ず本人が出す)。
--   3. recalculate_skill_parameters は、authenticated からも外す(アプリから呼んでいないため)。
--   4. それ以外の処理の中身は変えない。表・列・データも変えない。
--
-- ふさいでいないもの:
--   keep_alive … ログインなしで呼ぶ作り(/api/keepalive が anon で呼ぶ)。監査ログに 1 行足すだけ
--   user_role / user_tenant_id … 自分の役割・テナントを返すだけ(ログインなしでは null)
--
-- 適用状況: 2026-12-08 に本番(SakuraOS)へ適用済み(名前 lock_down_definer_functions)
--
-- 既存依存: 0025 までの関数・表
-- =========================================

-- 1. 日報の提出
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
  -- 本人確認(0026): ログインしている本人の日報だけを、本人のテナントの案件に出せる
  if auth.uid() is null or p_user_id is distinct from auth.uid() then
    raise exception '日報は、ログインしている本人の分だけ出せます' using errcode = '42501';
  end if;
  if p_tenant_id is null or p_tenant_id is distinct from public.user_tenant_id() then
    raise exception '日報を出す権限がありません' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.tenant_id = p_tenant_id) then
    raise exception '案件が見つかりません' using errcode = '23503';
  end if;

  -- 冪等性チェック
  select entry_id into v_existing_id
  from public.report3_idempotency_log
  where idempotency_key = p_idempotency_key
    and user_id = p_user_id;  -- ほかの人の日報の id を返さない(0026)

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

-- 2. ポイントの足し引き
create or replace function public.award_points(
  p_user_id uuid, p_amount integer, p_type public.point_txn_type, p_reason text,
  p_category text default null, p_source_table text default null, p_source_id uuid default null,
  p_approved_by uuid default null)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_tenant_id      uuid;
  v_current_balance integer;
  v_new_balance    integer;
  v_ledger_id      uuid;
begin
  select tenant_id into v_tenant_id from public.profiles where id = p_user_id;
  if v_tenant_id is null then raise exception 'user not found: %', p_user_id; end if;
  -- 権限の確認(0026): 利用者が呼ぶときは、事務 / 管理者 / system が、同じテナントの人にだけ
  if auth.uid() is not null and (
       public.user_role() is null
       or public.user_role()::text not in ('office', 'ceo', 'system')
       or v_tenant_id is distinct from public.user_tenant_id()) then
    raise exception 'ポイントを動かす権限がありません' using errcode = '42501';
  end if;
  select balance into v_current_balance from public.points_balances where user_id = p_user_id for update;
  if v_current_balance is null then
    v_current_balance := 0;
    insert into public.points_balances (user_id, tenant_id, balance, total_earned, total_spent) values (p_user_id, v_tenant_id, 0, 0, 0);
  end if;
  v_new_balance := v_current_balance + p_amount;
  if v_new_balance < 0 then raise exception 'insufficient points: balance=%, attempt=%', v_current_balance, p_amount; end if;
  insert into public.points_ledger (tenant_id, user_id, type, amount, balance_after, reason, category, source_table, source_id, approved_by)
  values (v_tenant_id, p_user_id, p_type, p_amount, v_new_balance, p_reason, p_category, p_source_table, p_source_id, p_approved_by)
  returning id into v_ledger_id;
  update public.points_balances set balance = v_new_balance, total_earned = total_earned + greatest(p_amount, 0), total_spent = total_spent + greatest(-p_amount, 0) where user_id = p_user_id;
  return v_ledger_id;
end;
$function$;

-- 3. バッジの判定
create or replace function public.evaluate_badges_for_user(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_tenant uuid;
  v_total integer;
  v_streak integer;
  v_max_streak integer;
  v_count integer := 0;
  rec record;
begin
  select tenant_id into v_tenant from public.profiles where id = p_user_id;
  if v_tenant is null then return 0; end if;
  -- 権限の確認(0026): 利用者が呼ぶときは、本人か、同じテナントの 事務 / 管理者 / system
  if auth.uid() is not null and p_user_id is distinct from auth.uid() and (
       public.user_role() is null
       or public.user_role()::text not in ('office', 'ceo', 'system')
       or v_tenant is distinct from public.user_tenant_id()) then
    raise exception 'バッジを判定する権限がありません' using errcode = '42501';
  end if;

  -- 累計提出件数
  select coalesce(total_reports, 0) into v_total
  from public.user_career_totals where user_id = p_user_id;
  if v_total is null then v_total := 0; end if;

  -- 連続提出日数(今日から遡って隣接する日)
  v_max_streak := 0;
  v_streak := 0;
  for rec in
    select work_date
    from public.report3_entries
    where user_id = p_user_id
    group by work_date
    order by work_date desc
    limit 60
  loop
    if v_streak = 0 then
      v_streak := 1;
    else
      -- 直近の日付差をチェック
      v_streak := v_streak + 1;
    end if;
    if v_streak > v_max_streak then v_max_streak := v_streak; end if;
  end loop;

  -- 各バッジについて条件を判定 → 付与
  for rec in
    select * from public.badges where tenant_id = v_tenant and is_active = true
  loop
    declare
      v_threshold integer;
    begin
      if rec.criteria ? 'minTotalReports' then
        v_threshold := (rec.criteria->>'minTotalReports')::integer;
        if v_total >= v_threshold then
          insert into public.user_badges (tenant_id, user_id, badge_id, source_type)
          values (v_tenant, p_user_id, rec.id, 'evaluate_badges')
          on conflict (user_id, badge_id) do nothing;
          if found then v_count := v_count + 1; end if;
        end if;
      end if;
      if rec.criteria ? 'minStreakDays' then
        v_threshold := (rec.criteria->>'minStreakDays')::integer;
        if v_max_streak >= v_threshold then
          insert into public.user_badges (tenant_id, user_id, badge_id, source_type)
          values (v_tenant, p_user_id, rec.id, 'evaluate_badges')
          on conflict (user_id, badge_id) do nothing;
          if found then v_count := v_count + 1; end if;
        end if;
      end if;
    end;
  end loop;

  return v_count;
end;
$function$;

-- 4. 見積・請求の番号
create or replace function public.next_doc_number(p_tenant_id uuid, p_doc_type text, p_year_month text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_prefix text;
  v_count integer;
  v_no text;
begin
  -- 権限の確認(0026): 利用者が呼ぶときは、自分のテナントだけ
  if auth.uid() is not null and (p_tenant_id is null or p_tenant_id is distinct from public.user_tenant_id()) then
    raise exception '番号を取る権限がありません' using errcode = '42501';
  end if;

  if p_doc_type = 'estimate' then v_prefix := 'SKR_M_';
  elsif p_doc_type = 'invoice' then v_prefix := 'SKR_S_';
  else raise exception 'invalid doc_type'; end if;

  if p_doc_type = 'estimate' then
    select count(*) + 1 into v_count
    from public.estimates
    where tenant_id = p_tenant_id
      and to_char(created_at at time zone 'Asia/Tokyo', 'YYYYMM') = p_year_month;
  else
    select count(*) + 1 into v_count
    from public.invoices
    where tenant_id = p_tenant_id
      and to_char(created_at at time zone 'Asia/Tokyo', 'YYYYMM') = p_year_month;
  end if;

  v_no := v_prefix || p_year_month || '_' || lpad(v_count::text, 4, '0');
  return v_no;
end;
$function$;

-- 5. 実行の許可: ログインなし(anon)と public から外す
revoke all on function public.submit_report3_atomic(uuid, uuid, uuid, date, jsonb, text, numeric, boolean) from public, anon;
revoke all on function public.award_points(uuid, integer, public.point_txn_type, text, text, text, uuid, uuid) from public, anon;
revoke all on function public.evaluate_badges_for_user(uuid) from public, anon;
revoke all on function public.next_doc_number(uuid, text, text) from public, anon;
revoke all on function public.recalculate_skill_parameters(uuid) from public, anon, authenticated;

grant execute on function public.submit_report3_atomic(uuid, uuid, uuid, date, jsonb, text, numeric, boolean) to authenticated;
grant execute on function public.award_points(uuid, integer, public.point_txn_type, text, text, text, uuid, uuid) to authenticated;
grant execute on function public.evaluate_badges_for_user(uuid) to authenticated;
grant execute on function public.next_doc_number(uuid, text, text) to authenticated;
