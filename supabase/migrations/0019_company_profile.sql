-- =========================================
-- 0019_company_profile.sql
-- 自社情報(見積書・請求書・契約書の発行元)
--
-- 経緯: 見積書・請求書の PDF の発行元(住所・電話・登録番号・振込先)が、プログラムに書いた仮の値
--   (「東京都〇〇区〇〇 1-2-3」「T0000000000000」「〇〇銀行」など)のままだった。
-- 畠中様の了承(2026-12-06): 「自社情報」の設定画面を作り、DB に保存する(クラフトバンクにも「自社情報」がある)
--
-- 設計方針:
--   1. 追加のみ。既存の表・データは変更しない。
--   2. テナントごとに 1 行(主キー = tenant_id)。行が無いあいだは、書類には会社名(tenants.name)だけを出す。
--   3. 閲覧はテナント全員(書類に印字する公開情報のため)。書き込みは 事務 / 管理者 / system だけ。
--   4. 保存は関数 save_company_profile で行い、自社情報の更新と監査ログを 1 トランザクションで残す。
--      何度保存しても 1 行のまま(上書き)。
--   5. 適格請求書発行事業者の登録番号は「T + 13 桁の数字」か空。
--
-- 適用状況: 2026-12-06 に本番(SakuraOS)へ適用済み(名前 company_profile)
--
-- 既存依存: public.tenants / public.profiles / public.audit_log / public.user_tenant_id() / public.user_role() / public.tg_set_updated_at()
-- =========================================

create table if not exists public.company_profiles (
  tenant_id            uuid primary key references public.tenants(id),
  company_name         text not null check (char_length(btrim(company_name)) between 1 and 120),
  representative       text not null default '' check (char_length(representative) <= 80),
  postal_code          text not null default '' check (postal_code = '' or postal_code ~ '^[0-9]{3}-?[0-9]{4}$'),
  address              text not null default '' check (char_length(address) <= 200),
  tel                  text not null default '' check (char_length(tel) <= 30),
  fax                  text not null default '' check (char_length(fax) <= 30),
  email                text not null default '' check (char_length(email) <= 120),
  registration_number  text not null default '' check (registration_number = '' or registration_number ~ '^T[0-9]{13}$'),
  bank_name            text not null default '' check (char_length(bank_name) <= 60),
  bank_branch          text not null default '' check (char_length(bank_branch) <= 60),
  bank_account_type    text not null default '' check (bank_account_type in ('', '普通', '当座')),
  bank_account_number  text not null default '' check (bank_account_number = '' or bank_account_number ~ '^[0-9]{1,8}$'),
  bank_account_holder  text not null default '' check (char_length(bank_account_holder) <= 80),
  updated_by           uuid references public.profiles(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

comment on table public.company_profiles is '自社情報(見積書・請求書・契約書の発行元)。テナントごとに 1 行';
comment on column public.company_profiles.registration_number is '適格請求書発行事業者の登録番号(T + 13 桁)';
comment on column public.company_profiles.representative is '代表者(契約書の記名に使う)';

drop trigger if exists company_profiles_updated_at on public.company_profiles;
create trigger company_profiles_updated_at
  before update on public.company_profiles
  for each row execute function public.tg_set_updated_at();

alter table public.company_profiles enable row level security;

drop policy if exists "tenant members can read company_profiles" on public.company_profiles;
create policy "tenant members can read company_profiles"
  on public.company_profiles for select
  using (tenant_id = public.user_tenant_id());

drop policy if exists "office and ceo can write company_profiles" on public.company_profiles;
create policy "office and ceo can write company_profiles"
  on public.company_profiles for all
  using (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'))
  with check (tenant_id = public.user_tenant_id() and public.user_role() in ('office', 'ceo', 'system'));

-- =========================================
-- save_company_profile: 自社情報の保存(上書き)+ 監査ログを 1 トランザクションで
-- p: { company_name, representative, postal_code, address, tel, fax, email, registration_number,
--      bank_name, bank_branch, bank_account_type, bank_account_number, bank_account_holder }
-- =========================================
create or replace function public.save_company_profile(p jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant uuid := public.user_tenant_id();
  v_role   text := public.user_role()::text;
  v_t      text := '';
begin
  if v_tenant is null or v_role is null or v_role not in ('office', 'ceo', 'system') then
    raise exception '自社情報を保存する権限がありません' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception '自社情報の形が正しくありません' using errcode = '22023';
  end if;

  insert into public.company_profiles as c (
    tenant_id, company_name, representative, postal_code, address, tel, fax, email, registration_number,
    bank_name, bank_branch, bank_account_type, bank_account_number, bank_account_holder, updated_by
  ) values (
    v_tenant,
    btrim(coalesce(p->>'company_name', '')),
    btrim(coalesce(p->>'representative', v_t)),
    btrim(coalesce(p->>'postal_code', v_t)),
    btrim(coalesce(p->>'address', v_t)),
    btrim(coalesce(p->>'tel', v_t)),
    btrim(coalesce(p->>'fax', v_t)),
    btrim(coalesce(p->>'email', v_t)),
    upper(btrim(coalesce(p->>'registration_number', v_t))),
    btrim(coalesce(p->>'bank_name', v_t)),
    btrim(coalesce(p->>'bank_branch', v_t)),
    btrim(coalesce(p->>'bank_account_type', v_t)),
    btrim(coalesce(p->>'bank_account_number', v_t)),
    btrim(coalesce(p->>'bank_account_holder', v_t)),
    auth.uid()
  )
  on conflict (tenant_id) do update set
    company_name = excluded.company_name,
    representative = excluded.representative,
    postal_code = excluded.postal_code,
    address = excluded.address,
    tel = excluded.tel,
    fax = excluded.fax,
    email = excluded.email,
    registration_number = excluded.registration_number,
    bank_name = excluded.bank_name,
    bank_branch = excluded.bank_branch,
    bank_account_type = excluded.bank_account_type,
    bank_account_number = excluded.bank_account_number,
    bank_account_holder = excluded.bank_account_holder,
    updated_by = excluded.updated_by;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(), 'company_profile.updated', 'company_profile', v_tenant,
          jsonb_build_object('company_name', btrim(coalesce(p->>'company_name', ''))));
end;
$$;

comment on function public.save_company_profile(jsonb) is '自社情報を保存する(テナントに 1 行・上書き)。監査ログも同じトランザクションで残す';

revoke all on function public.save_company_profile(jsonb) from public, anon;
grant execute on function public.save_company_profile(jsonb) to authenticated;
