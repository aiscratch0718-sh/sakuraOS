-- =========================================
-- 0023_project_change_orders.sql
-- 追加工事・仕様変更の台帳(1 行に、追加原価と追加請求額を対で持つ)
--
-- 出典: さくら株式会社様への提案資料「予実原価管理」の「③ 施工: 追加工事・仕様変更は、追加原価と追加請求額を対で持ちます」
-- 畠中様の指示(2026-12-07): 「追加工事の台帳」を作る
--   - 1 行に 追加原価 と 追加請求額 を並べ、差額と、元請けとの合意状況を残す
--   - 請求額が決まっていない行は、目立つように残す(画面では赤と「未定」の文字)
--
-- 設計方針:
--   1. 追加のみ。既存の表・列・データは変更しない。
--   2. 表は読み取りだけ許可し、書き込みは関数だけが行う(security definer。中で テナント・役割を確かめる)。
--      監査ログも同じトランザクション。
--   3. 行の id は画面で先に決める。同じ id で 2 回保存しても 1 行のまま(2 回目は上書き)。
--   4. 番号(No.)は案件ごとの通し番号。関数の中で、案件の行をロックしてから振る(同時に入れても重ならない)。
--   5. 合意状況と請求額の決まり:
--        pending  協議中   … 請求額は未定(null)でもよい
--        agreed   合意済み … 請求額が必ず入っている
--        declined 請求しない(自社負担)… 請求額は 0 円にする
--
-- 適用状況: 2026-12-07 に本番(SakuraOS)へ適用済み(名前 project_change_orders)
--
-- 既存依存: public.projects / public.profiles / public.tenants / public.audit_log /
--           public.user_tenant_id() / public.user_role() / public.tg_set_updated_at()
-- =========================================

create table if not exists public.project_change_orders (
  id                uuid primary key,
  tenant_id         uuid not null references public.tenants(id),
  project_id        uuid not null references public.projects(id) on delete cascade,
  seq               integer not null check (seq >= 1),
  kind              text not null check (kind in ('additional', 'spec_change')),
  title             text not null check (char_length(btrim(title)) between 1 and 120),
  category          text not null check (category in ('labor', 'subcontract', 'material', 'expense')),
  occurred_on       date not null,
  cost_yen          numeric(14,0) not null check (cost_yen >= 0),
  billing_yen       numeric(14,0) check (billing_yen >= 0),
  agreement_status  text not null default 'pending' check (agreement_status in ('pending', 'agreed', 'declined')),
  note              text not null default '' check (char_length(note) <= 300),
  created_by        uuid references public.profiles(id) on delete set null,
  updated_by        uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (project_id, seq),
  check (agreement_status <> 'agreed' or billing_yen is not null),
  check (agreement_status <> 'declined' or (billing_yen is not null and billing_yen = 0))
);

comment on table public.project_change_orders is '追加工事・仕様変更の台帳。社内だけ(事務 / 管理者 / system)';
comment on column public.project_change_orders.seq is '案件ごとの通し番号(No.)';
comment on column public.project_change_orders.kind is 'additional 追加工事 / spec_change 仕様変更';
comment on column public.project_change_orders.category is '追加原価の主な費目: labor 労務費 / subcontract 外注費 / material 材料費 / expense 諸経費';
comment on column public.project_change_orders.cost_yen is '追加原価(円・見込み)';
comment on column public.project_change_orders.billing_yen is '追加請求額(税抜・円)。null は未定';
comment on column public.project_change_orders.agreement_status is '元請けとの合意: pending 協議中 / agreed 合意済み / declined 請求しない(自社負担)';

create index if not exists project_change_orders_tenant_project_idx on public.project_change_orders (tenant_id, project_id);

drop trigger if exists project_change_orders_updated_at on public.project_change_orders;
create trigger project_change_orders_updated_at
  before update on public.project_change_orders
  for each row execute function public.tg_set_updated_at();

alter table public.project_change_orders enable row level security;

drop policy if exists "office and ceo can read project_change_orders" on public.project_change_orders;
create policy "office and ceo can read project_change_orders"
  on public.project_change_orders for select
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

revoke insert, update, delete, truncate on public.project_change_orders from authenticated, anon;

-- =========================================
-- save_project_change_order: 台帳の 1 行を足す・直す(id が同じなら上書き)
--   p_data: { kind, title, category, occurred_on, cost_yen, billing_yen(未定は null), agreement_status, note }
-- 戻り値: { id, seq, created }
-- =========================================
create or replace function public.save_project_change_order(p_project_id uuid, p_id uuid, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant   uuid := public.user_tenant_id();
  v_role     text := public.user_role()::text;
  v_kind     text := p_data->>'kind';
  v_title    text := btrim(coalesce(p_data->>'title', ''));
  v_cat      text := p_data->>'category';
  v_date     date;
  v_cost     numeric;
  v_bill     numeric;
  v_status   text := coalesce(p_data->>'agreement_status', 'pending');
  v_note     text := btrim(coalesce(p_data->>'note', ''));
  v_existing record;
  v_seq      integer;
  v_created  boolean := false;
begin
  if v_tenant is null or v_role is null or v_role not in ('office', 'ceo', 'system') then
    raise exception '台帳を保存する権限がありません' using errcode = '42501';
  end if;
  if p_id is null or p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception '台帳の内容の形が正しくありません' using errcode = '22023';
  end if;

  -- 案件の行をロックして、番号が重ならないようにする
  perform 1 from public.projects p where p.id = p_project_id and p.tenant_id = v_tenant for update;
  if not found then
    raise exception '案件が見つかりません' using errcode = '23503';
  end if;

  begin
    v_date := (p_data->>'occurred_on')::date;
    v_cost := (p_data->>'cost_yen')::numeric;
    v_bill := (p_data->>'billing_yen')::numeric;
  exception when others then
    raise exception '日付か金額が正しくありません' using errcode = '22023';
  end;

  if v_kind is null or v_kind not in ('additional', 'spec_change')
     or v_cat is null or v_cat not in ('labor', 'subcontract', 'material', 'expense')
     or v_status not in ('pending', 'agreed', 'declined') then
    raise exception '種類・費目・合意状況のどれかが正しくありません' using errcode = '22023';
  end if;
  if char_length(v_title) not between 1 and 120 then
    raise exception '件名を 1〜120 文字で入れてください' using errcode = '22023';
  end if;
  if char_length(v_note) > 300 then
    raise exception 'メモは 300 文字までです' using errcode = '22023';
  end if;
  if v_date is null then
    raise exception '発生日を入れてください' using errcode = '22023';
  end if;
  if v_cost is null or v_cost < 0 or v_cost > 99999999999 or (v_bill is not null and (v_bill < 0 or v_bill > 99999999999)) then
    raise exception '金額は 0 以上の数字で入れてください' using errcode = '22023';
  end if;
  if v_status = 'declined' then
    v_bill := 0;
  end if;
  if v_status = 'agreed' and v_bill is null then
    raise exception '合意済みにするには、追加請求額を入れてください' using errcode = '22023';
  end if;

  select c.id, c.project_id, c.seq into v_existing
  from public.project_change_orders c
  where c.id = p_id;

  if v_existing.id is not null then
    if v_existing.project_id <> p_project_id or not exists (
      select 1 from public.project_change_orders c where c.id = p_id and c.tenant_id = v_tenant
    ) then
      raise exception '台帳の行が見つかりません' using errcode = '23503';
    end if;
    v_seq := v_existing.seq;
    update public.project_change_orders
    set kind = v_kind, title = v_title, category = v_cat, occurred_on = v_date,
        cost_yen = round(v_cost), billing_yen = round(v_bill), agreement_status = v_status, note = v_note,
        updated_by = auth.uid()
    where id = p_id;
  else
    select coalesce(max(c.seq), 0) + 1 into v_seq
    from public.project_change_orders c where c.project_id = p_project_id;
    insert into public.project_change_orders
      (id, tenant_id, project_id, seq, kind, title, category, occurred_on, cost_yen, billing_yen, agreement_status, note, created_by, updated_by)
    values (p_id, v_tenant, p_project_id, v_seq, v_kind, v_title, v_cat, v_date, round(v_cost), round(v_bill), v_status, v_note, auth.uid(), auth.uid());
    v_created := true;
  end if;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(),
          case when v_created then 'project_change_order.created' else 'project_change_order.updated' end,
          'project_change_order', p_id,
          jsonb_build_object('project_id', p_project_id, 'seq', v_seq, 'title', v_title, 'cost_yen', round(v_cost),
                             'billing_yen', round(v_bill), 'agreement_status', v_status));

  return jsonb_build_object('id', p_id, 'seq', v_seq, 'created', v_created);
end;
$$;

comment on function public.save_project_change_order(uuid, uuid, jsonb) is
  '追加工事・仕様変更の台帳の 1 行を足す・直す(同じ id は上書き)。監査ログも同じトランザクションで';

-- =========================================
-- delete_project_change_order: 台帳の 1 行を消す(間違えて入れた行のため。消した内容は監査ログに残る)
--   すでに無い行を消しても、エラーにしない(2 回押しても同じ)
-- 戻り値: { id, deleted }
-- =========================================
create or replace function public.delete_project_change_order(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant  uuid := public.user_tenant_id();
  v_role    text := public.user_role()::text;
  v_row     record;
begin
  if v_tenant is null or v_role is null or v_role not in ('office', 'ceo', 'system') then
    raise exception '台帳の行を消す権限がありません' using errcode = '42501';
  end if;

  delete from public.project_change_orders c
  where c.id = p_id and c.tenant_id = v_tenant
  returning c.project_id, c.seq, c.title, c.cost_yen, c.billing_yen, c.agreement_status into v_row;

  if v_row.project_id is null then
    return jsonb_build_object('id', p_id, 'deleted', false);
  end if;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(), 'project_change_order.deleted', 'project_change_order', p_id,
          jsonb_build_object('project_id', v_row.project_id, 'seq', v_row.seq, 'title', v_row.title, 'cost_yen', v_row.cost_yen,
                             'billing_yen', v_row.billing_yen, 'agreement_status', v_row.agreement_status));

  return jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

comment on function public.delete_project_change_order(uuid) is
  '追加工事・仕様変更の台帳の 1 行を消す。消した内容は監査ログに残る';

revoke all on function public.save_project_change_order(uuid, uuid, jsonb) from public, anon;
revoke all on function public.delete_project_change_order(uuid) from public, anon;
grant execute on function public.save_project_change_order(uuid, uuid, jsonb) to authenticated;
grant execute on function public.delete_project_change_order(uuid) to authenticated;
