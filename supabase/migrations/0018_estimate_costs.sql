-- =========================================
-- 0018_estimate_costs.sql
-- 見積作成(原価・上乗せ率・粗利つき)
--
-- 出典: お客様のデモ「SAKURA OS 見積・入金デモ」の「2. 見積作成」(2026-11-29 に畠中様から受領)
-- 畠中様の了承(2026-11-29): 人工の単価はデモのサンプル 4 職種を仮の値として入れる / お客様は顧客の台帳から選ぶ /
--   古い見積フォームは新しい画面に置き換える / 目標粗利率は 25% を初期値にして見積ごとに保存する
--
-- 設計方針:
--   1. 追加のみ。既存の列・データは変更しない。
--   2. お客様に見せる部分(見積書・明細)と、社内だけの部分(原価・上乗せ率・目標粗利率)を表で分ける。
--      estimates / estimate_items は「テナント全員が読める」設定のままなので、原価はそこに置かない。
--      原価は estimate_item_costs / estimate_costs に置き、読み書きとも 事務 / 管理者 / system だけにする。
--   3. 値引きは、明細の 1 行(kind = 'discount'、金額がマイナス)として持つ。
--      既存の PDF / Excel / 請求書への変換は明細をそのまま読むので、変更なしで値引きが出る。
--   4. 保存は関数 save_estimate で行う。見積書・明細・原価・監査ログを 1 トランザクションで保存し、
--      途中で失敗したら全部取り消す。
--   5. 見積の ID は画面側で先に決めて渡す。同じ内容を 2 回送っても、見積は 1 件のまま(2 回目は上書き)。
--   6. 金額(行の金額・小計・消費税・合計)は関数の中で計算し直す(画面から届いた合計は使わない)。
--      消費税は「小計(円)× 税率」の円未満を切り捨て(デモと同じ)。
--
-- 適用状況: 2026-11-29 に本番(SakuraOS)へ適用済み(名前 estimate_costs)
--
-- 既存依存: public.estimates / public.estimate_items / public.customers / public.projects / public.profiles /
--   public.cost_items(0017)/ public.next_doc_number() / public.user_tenant_id() / public.user_role() / public.tg_set_updated_at()
-- =========================================

-- =========================================
-- 見積書に足す列(お客様に見せる情報)
-- =========================================
alter table public.estimates
  add column if not exists site_address text,
  add column if not exists staff_id uuid references public.profiles(id) on delete set null,
  add column if not exists work_start_date date,
  add column if not exists work_end_date date;

alter table public.estimates drop constraint if exists estimates_site_address_length;
alter table public.estimates add constraint estimates_site_address_length check (char_length(site_address) <= 200);
alter table public.estimates drop constraint if exists estimates_work_dates_order;
alter table public.estimates add constraint estimates_work_dates_order
  check (work_start_date is null or work_end_date is null or work_start_date <= work_end_date);

comment on column public.estimates.site_address is '工事場所';
comment on column public.estimates.staff_id is '担当(profiles.id)';
comment on column public.estimates.work_start_date is '着工予定日';
comment on column public.estimates.work_end_date is '完工予定日';

-- =========================================
-- 明細に足す列(お客様に見せる情報)
-- =========================================
alter table public.estimate_items
  add column if not exists spec text not null default '',
  add column if not exists kind text not null default 'other';

alter table public.estimate_items drop constraint if exists estimate_items_spec_length;
alter table public.estimate_items add constraint estimate_items_spec_length check (char_length(spec) <= 120);
alter table public.estimate_items drop constraint if exists estimate_items_kind_check;
alter table public.estimate_items add constraint estimate_items_kind_check
  check (kind in ('material', 'labor', 'site', 'discount', 'other'));

comment on column public.estimate_items.spec is '規格';
comment on column public.estimate_items.kind is '行の種類: material 材料 / labor 人工 / site 現場経費 / discount 値引き / other その他(0018 より前の行)';

-- =========================================
-- estimate_item_costs: 明細ごとの原価(社内だけ)
-- =========================================
create table if not exists public.estimate_item_costs (
  item_id        uuid primary key references public.estimate_items(id) on delete cascade,
  tenant_id      uuid not null references public.tenants(id),
  unit_cost_yen  numeric(12,2) not null check (unit_cost_yen >= 0),
  markup_pct     numeric(7,2) not null check (markup_pct between -100 and 1000),
  cost_item_id   uuid references public.cost_items(id) on delete set null,
  cost_code      text check (char_length(cost_code) <= 80),
  created_at     timestamptz not null default now()
);

comment on table public.estimate_item_costs is '見積の明細ごとの原価と上乗せ率(社内だけ。事務 / 管理者 / system)';
comment on column public.estimate_item_costs.unit_cost_yen is '原価単価(見積を作った時点の値。原価表が改定されても自動では変わらない)';
comment on column public.estimate_item_costs.markup_pct is '上乗せ率(%)。見積単価 = 原価単価 ×(1 + 上乗せ率)を 10 円単位に切り上げ';
comment on column public.estimate_item_costs.cost_item_id is '原価表の材料(cost_items.id)。手入力の行・人工・現場経費は null';

create index if not exists estimate_item_costs_tenant_idx on public.estimate_item_costs (tenant_id);

-- =========================================
-- estimate_costs: 見積ごとの社内設定(社内だけ)
-- =========================================
create table if not exists public.estimate_costs (
  estimate_id        uuid primary key references public.estimates(id) on delete cascade,
  tenant_id          uuid not null references public.tenants(id),
  target_margin_pct  numeric(5,2) not null default 25 check (target_margin_pct between 0 and 90),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

comment on table public.estimate_costs is '見積ごとの社内設定(目標粗利率)。社内だけ';

drop trigger if exists estimate_costs_updated_at on public.estimate_costs;
create trigger estimate_costs_updated_at
  before update on public.estimate_costs
  for each row execute function public.tg_set_updated_at();

-- =========================================
-- labor_rates: 人工の単価(職種ごとの 1 人工あたりの原価。社内だけ)
-- =========================================
create table if not exists public.labor_rates (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id),
  name               text not null check (char_length(btrim(name)) between 1 and 40),
  cost_per_day_yen   numeric(12,2) not null check (cost_per_day_yen > 0),
  sort_order         integer not null default 0,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tenant_id, name)
);

comment on table public.labor_rates is '人工の単価(職種ごとの 1 人工あたりの原価)。見積の人工の行で選ぶ。社内だけ';

drop trigger if exists labor_rates_updated_at on public.labor_rates;
create trigger labor_rates_updated_at
  before update on public.labor_rates
  for each row execute function public.tg_set_updated_at();

-- 仮の値(デモのサンプル。「役職別単価は秋元様のデータ待ち」。届いたら差し替える)
insert into public.labor_rates (tenant_id, name, cost_per_day_yen, sort_order)
select t.id, v.name, v.cost, v.sort_order
from public.tenants t
cross join (values
  ('配管工', 20000, 1),
  ('配管工(手元)', 15000, 2),
  ('溶接工', 24000, 3),
  ('はつり・解体工', 18000, 4)
) as v(name, cost, sort_order)
on conflict (tenant_id, name) do nothing;

-- =========================================
-- RLS(3 つとも、読み書きは 事務 / 管理者 / system だけ)
-- =========================================
alter table public.estimate_item_costs enable row level security;
alter table public.estimate_costs enable row level security;
alter table public.labor_rates enable row level security;

drop policy if exists "office and ceo can use estimate_item_costs" on public.estimate_item_costs;
create policy "office and ceo can use estimate_item_costs"
  on public.estimate_item_costs for all
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'))
  with check (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

drop policy if exists "office and ceo can use estimate_costs" on public.estimate_costs;
create policy "office and ceo can use estimate_costs"
  on public.estimate_costs for all
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'))
  with check (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

drop policy if exists "office and ceo can use labor_rates" on public.labor_rates;
create policy "office and ceo can use labor_rates"
  on public.labor_rates for all
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'))
  with check (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

-- =========================================
-- save_estimate: 見積 1 件の保存(見積書 + 明細 + 原価 + 監査ログを 1 トランザクションで)
--
-- p_estimate_id: 画面側で決めた ID。無ければ作り、あれば上書きする(同じ送信を 2 回しても 1 件のまま)
-- p_header: { customer_id, project_id, title, status(省略可), issue_date, expiry_date, tax_rate, note,
--             site_address, staff_id, work_start_date, work_end_date, target_margin_pct }
-- p_items:  [{ kind, name, spec, description, quantity, unit, unit_price_yen,
--             unit_cost_yen, markup_pct, cost_item_id, cost_code }, ...]  ※ 並び順 = 配列の順
--           unit_cost_yen が null の行(値引きなど)は、原価の行を作らない
-- 戻り値: { estimate_id, estimate_no, subtotal_yen, tax_yen, total_yen, created }
-- =========================================
create or replace function public.save_estimate(p_estimate_id uuid, p_header jsonb, p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant    uuid := public.user_tenant_id();
  v_role      text := public.user_role()::text;
  v_customer  uuid := nullif(p_header->>'customer_id', '')::uuid;
  v_project   uuid := nullif(p_header->>'project_id', '')::uuid;
  v_staff     uuid := nullif(p_header->>'staff_id', '')::uuid;
  v_tax_rate  numeric := coalesce(nullif(p_header->>'tax_rate', '')::numeric, 0.1);
  v_target    numeric := coalesce(nullif(p_header->>'target_margin_pct', '')::numeric, 25);
  v_status    text := nullif(p_header->>'status', '');
  v_existing  uuid;
  v_created   boolean := false;
  v_no        text;
  v_count     integer;
  v_subtotal  bigint;
  v_tax       bigint;
begin
  if v_tenant is null or v_role is null or v_role not in ('office', 'ceo', 'system') then
    raise exception '見積を保存する権限がありません' using errcode = '42501';
  end if;
  if p_estimate_id is null then
    raise exception '見積の ID がありません' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception '明細の形が正しくありません' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count = 0 then
    raise exception '明細を 1 行以上入れてください' using errcode = '22023';
  end if;
  if v_count > 300 then
    raise exception '明細は 300 行までです' using errcode = '22023';
  end if;
  if v_tax_rate < 0 or v_tax_rate > 1 then
    raise exception '税率が正しくありません' using errcode = '22023';
  end if;

  -- 参照先が自分のテナントのものか(外部キーは「存在するか」しか見ない)
  if v_customer is null or not exists (select 1 from public.customers c where c.id = v_customer and c.tenant_id = v_tenant) then
    raise exception '選んだお客様が見つかりません' using errcode = '23503';
  end if;
  if v_project is not null and not exists (select 1 from public.projects p where p.id = v_project and p.tenant_id = v_tenant) then
    raise exception '選んだ案件が見つかりません' using errcode = '23503';
  end if;
  if v_staff is not null and not exists (select 1 from public.profiles p where p.id = v_staff and p.tenant_id = v_tenant) then
    raise exception '選んだ担当が見つかりません' using errcode = '23503';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as i(cost_item_id uuid)
    where i.cost_item_id is not null
      and not exists (select 1 from public.cost_items c where c.id = i.cost_item_id and c.tenant_id = v_tenant)
  ) then
    raise exception '原価表に無い材料が含まれています' using errcode = '23503';
  end if;

  -- 同じ ID の見積があるか(他のテナントの見積は RLS で見えないので、あれば下の insert が主キーの重複で失敗する)
  select e.id, e.estimate_no into v_existing, v_no
  from public.estimates e
  where e.id = p_estimate_id and e.tenant_id = v_tenant
  for update;

  if v_existing is null then
    v_created := true;
    v_no := public.next_doc_number(v_tenant, 'estimate', to_char(now() at time zone 'Asia/Tokyo', 'YYYYMM'));
    insert into public.estimates (
      id, tenant_id, customer_id, project_id, estimate_no, title, status, issue_date, expiry_date,
      subtotal_cents, tax_rate, tax_cents, total_cents, note,
      site_address, staff_id, work_start_date, work_end_date, created_by
    ) values (
      p_estimate_id, v_tenant, v_customer, v_project, v_no, btrim(p_header->>'title'), coalesce(v_status, 'draft')::estimate_status,
      (p_header->>'issue_date')::date, nullif(p_header->>'expiry_date', '')::date,
      0, v_tax_rate, 0, 0, nullif(btrim(coalesce(p_header->>'note', '')), ''),
      nullif(btrim(coalesce(p_header->>'site_address', '')), ''), v_staff,
      nullif(p_header->>'work_start_date', '')::date, nullif(p_header->>'work_end_date', '')::date, auth.uid()
    );
  else
    update public.estimates set
      customer_id = v_customer,
      project_id = v_project,
      title = btrim(p_header->>'title'),
      -- 状態は、渡されたときだけ変える
      status = coalesce(v_status::estimate_status, status),
      issue_date = (p_header->>'issue_date')::date,
      expiry_date = nullif(p_header->>'expiry_date', '')::date,
      tax_rate = v_tax_rate,
      note = nullif(btrim(coalesce(p_header->>'note', '')), ''),
      site_address = nullif(btrim(coalesce(p_header->>'site_address', '')), ''),
      staff_id = v_staff,
      work_start_date = nullif(p_header->>'work_start_date', '')::date,
      work_end_date = nullif(p_header->>'work_end_date', '')::date,
      updated_at = now()
    where id = p_estimate_id and tenant_id = v_tenant;
    -- 明細を入れ直す(原価の行は on delete cascade で一緒に消える)
    delete from public.estimate_items where estimate_id = p_estimate_id;
  end if;

  -- 明細と原価。行の金額はここで計算する(数量 × 単価。円未満は四捨五入)
  with src as (
    select
      gen_random_uuid() as id,
      (a.ord - 1)::integer as display_order,
      coalesce(nullif(i.kind, ''), 'other') as kind,
      btrim(i.name) as name,
      coalesce(btrim(i.spec), '') as spec,
      nullif(btrim(coalesce(i.description, '')), '') as description,
      i.quantity,
      nullif(btrim(coalesce(i.unit, '')), '') as unit,
      round(i.unit_price_yen)::bigint as unit_price_yen,
      i.unit_cost_yen,
      coalesce(i.markup_pct, 0) as markup_pct,
      i.cost_item_id,
      nullif(btrim(coalesce(i.cost_code, '')), '') as cost_code
    from jsonb_array_elements(p_items) with ordinality as a(elem, ord)
    cross join lateral jsonb_to_record(a.elem) as i(
      kind text, name text, spec text, description text, quantity numeric, unit text, unit_price_yen numeric,
      unit_cost_yen numeric, markup_pct numeric, cost_item_id uuid, cost_code text
    )
  ), ins as (
    insert into public.estimate_items (id, estimate_id, display_order, name, description, quantity, unit, unit_price_cents, amount_cents, spec, kind)
    select s.id, p_estimate_id, s.display_order, s.name, s.description, s.quantity, s.unit,
           s.unit_price_yen * 100, round(s.quantity * s.unit_price_yen)::bigint * 100, s.spec, s.kind
    from src s
    returning id
  )
  insert into public.estimate_item_costs (item_id, tenant_id, unit_cost_yen, markup_pct, cost_item_id, cost_code)
  select s.id, v_tenant, s.unit_cost_yen, s.markup_pct, s.cost_item_id, s.cost_code
  from src s
  join ins on ins.id = s.id
  where s.unit_cost_yen is not null;

  if exists (
    select 1 from public.estimate_items
    where estimate_id = p_estimate_id
      and (name is null or name = '' or quantity is null or quantity < 0 or (kind <> 'discount' and unit_price_cents < 0))
  ) then
    raise exception '明細に、品名が空・数量や単価がマイナスの行があります' using errcode = '22023';
  end if;

  select coalesce(sum(amount_cents), 0) into v_subtotal from public.estimate_items where estimate_id = p_estimate_id;
  if v_subtotal < 0 then
    raise exception '値引きが見積金額を超えています' using errcode = '22023';
  end if;
  -- 消費税: 小計(円)× 税率 の円未満を切り捨て
  v_tax := floor((v_subtotal / 100) * v_tax_rate)::bigint * 100;

  update public.estimates
  set subtotal_cents = v_subtotal, tax_cents = v_tax, total_cents = v_subtotal + v_tax
  where id = p_estimate_id and tenant_id = v_tenant;

  insert into public.estimate_costs (estimate_id, tenant_id, target_margin_pct)
  values (p_estimate_id, v_tenant, v_target)
  on conflict (estimate_id) do update set target_margin_pct = excluded.target_margin_pct;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(), case when v_created then 'estimate.created' else 'estimate.updated' end, 'estimate', p_estimate_id,
          jsonb_build_object('estimate_no', v_no, 'title', btrim(p_header->>'title'), 'item_count', v_count, 'total_yen', (v_subtotal + v_tax) / 100));

  return jsonb_build_object(
    'estimate_id', p_estimate_id, 'estimate_no', v_no,
    'subtotal_yen', v_subtotal / 100, 'tax_yen', v_tax / 100, 'total_yen', (v_subtotal + v_tax) / 100,
    'created', v_created);
end;
$$;

comment on function public.save_estimate(uuid, jsonb, jsonb) is
  '見積 1 件を保存する。見積書・明細・原価・監査ログを 1 トランザクションで。ID が無ければ作り、あれば上書き';

revoke all on function public.save_estimate(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_estimate(uuid, jsonb, jsonb) to authenticated;
