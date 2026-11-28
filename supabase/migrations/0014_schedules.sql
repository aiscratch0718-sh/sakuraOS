-- =========================================
-- 0014_schedules.sql
-- 手配表(現場 × 日の予定)と人員割り当て
--
-- 出典: docs/rebuild/CRAFTBANK-PARITY.md #4〜#6(クラフトバンクの手配表・ホワイトボード・予定の詳細)
--
-- 設計方針:
--   1. 予定は「案件 × 日」に 1 件(unique)。手配表の 1 マス = 1 予定。
--      1 日に複数予定を持たせたくなったら unique 制約を外すだけで拡張できる。
--   2. 割り当ては 予定 × メンバー(profiles)。同じ予定に同じ人は 1 回だけ(unique)。
--   3. 同じ人が同じ日に複数現場へ入る「重複」は DB では禁止しない(警告のみ、2026-11-28 畠中様決定)。
--      検出はアプリ側(src/app/(authenticated)/pc/schedules/_lib/schedule-logic.ts)。
--   4. 協力会社の作業員は今回対象外。将来は schedule_assignments に
--      external_worker_id を追加し、profile_id を nullable +「どちらか一方」の check に変更する。
--   5. tenant_id は両テーブルに持たせ、RLS で必ずテナントに閉じる。
--      割り当て ↔ 予定 のテナント一致は複合外部キーで DB レベル保証する。
--   6. 書き込みは 現場リーダー / 事務 / 管理者 / system。閲覧はテナント全員(作業員も自分の予定を見る)。
--   7. 既存テーブルは変更しない(追加のみ)。
--
-- 既存依存:
--   - public.tenants / public.profiles / public.projects
--   - public.user_tenant_id() / public.user_role()
--   - public.tg_set_updated_at()
--
-- 適用前の確認:
--   本番 DB には repo に無い migration(0002〜0011 等)が直接適用されている。
--   適用前に本番の migration 一覧を確認し、番号が衝突する場合はリネームすること。
-- =========================================

-- =========================================
-- schedule_entries: 予定(案件 × 日)
-- =========================================
create table public.schedule_entries (
  id              uuid primary key default uuid_generate_v4(),
  tenant_id       uuid not null references public.tenants(id),
  project_id      uuid not null references public.projects(id),
  work_date       date not null,
  -- 工程タイプ: 工程 / 現場作業 / 点検 / 会議 / 移動 / 休工
  kind            text not null default 'fieldwork'
                  check (kind in ('process', 'fieldwork', 'inspection', 'meeting', 'move', 'off')),
  title           text not null check (char_length(title) between 1 and 100),
  -- 夜間工事(21:00-05:00)があるため start < end は強制しない
  start_time      time,
  end_time        time,
  required_count  smallint not null default 1 check (required_count between 0 and 99),
  foreman_id      uuid references public.profiles(id) on delete set null,
  status          text not null default 'planned'
                  check (status in ('planned', 'confirmed', 'done', 'cancelled')),
  color_label     text check (color_label in ('blue', 'green', 'amber', 'violet', 'rose', 'slate')),
  address         text check (char_length(address) <= 200),
  memo            text check (char_length(memo) <= 2000),
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (tenant_id, project_id, work_date),
  -- schedule_assignments から (id, tenant_id) で参照するための一意キー
  unique (id, tenant_id)
);

comment on table public.schedule_entries is '手配表の予定(案件 × 日)。必要人数・職長・状態を持つ';

-- 手配表の主クエリ: 「テナントの 1 週間分を日付順に」
create index idx_schedule_entries_tenant_date
  on public.schedule_entries(tenant_id, work_date);
create index idx_schedule_entries_project
  on public.schedule_entries(project_id, work_date);

create trigger schedule_entries_updated_at
  before update on public.schedule_entries
  for each row execute function public.tg_set_updated_at();

-- =========================================
-- schedule_assignments: 割り当て(予定 × メンバー)
-- =========================================
create table public.schedule_assignments (
  id          uuid primary key default uuid_generate_v4(),
  tenant_id   uuid not null references public.tenants(id),
  entry_id    uuid not null,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  -- 予定と同じテナントであることを DB で保証(予定削除で割り当ても消える)
  foreign key (entry_id, tenant_id)
    references public.schedule_entries(id, tenant_id) on delete cascade,
  -- 同じ予定に同じ人を二重登録しない
  unique (entry_id, profile_id)
);

comment on table public.schedule_assignments is '手配表の人員割り当て。重複(同日複数現場)は警告のみで許可';

-- 人別(ホワイトボード)表示・重複検出用
create index idx_schedule_assignments_profile
  on public.schedule_assignments(tenant_id, profile_id);

-- =========================================
-- RLS
-- =========================================
alter table public.schedule_entries enable row level security;
alter table public.schedule_assignments enable row level security;

-- 予定: テナント全員が閲覧
create policy "tenant members can read schedule_entries"
  on public.schedule_entries for select
  using (tenant_id = public.user_tenant_id());

-- 予定: リーダー以上が作成・更新・削除。案件も同じテナントのものに限る
create policy "leader/office/ceo can write schedule_entries"
  on public.schedule_entries for all
  using (
    tenant_id = public.user_tenant_id()
    and public.user_role() in ('leader', 'office', 'ceo', 'system')
  )
  with check (
    tenant_id = public.user_tenant_id()
    and public.user_role() in ('leader', 'office', 'ceo', 'system')
    and exists (
      select 1 from public.projects p
      where p.id = schedule_entries.project_id
        and p.tenant_id = public.user_tenant_id()
    )
    and (
      foreman_id is null
      or exists (
        select 1 from public.profiles f
        where f.id = schedule_entries.foreman_id
          and f.tenant_id = public.user_tenant_id()
      )
    )
  );

-- 割り当て: テナント全員が閲覧
create policy "tenant members can read schedule_assignments"
  on public.schedule_assignments for select
  using (tenant_id = public.user_tenant_id());

-- 割り当て: リーダー以上が追加・削除。割り当てる人も同じテナントに限る
create policy "leader/office/ceo can write schedule_assignments"
  on public.schedule_assignments for all
  using (
    tenant_id = public.user_tenant_id()
    and public.user_role() in ('leader', 'office', 'ceo', 'system')
  )
  with check (
    tenant_id = public.user_tenant_id()
    and public.user_role() in ('leader', 'office', 'ceo', 'system')
    and exists (
      select 1 from public.profiles m
      where m.id = schedule_assignments.profile_id
        and m.tenant_id = public.user_tenant_id()
    )
  );

-- =========================================
-- 元に戻す場合(ロールバック手順。通常は実行しない)
-- =========================================
-- drop table if exists public.schedule_assignments;
-- drop table if exists public.schedule_entries;
