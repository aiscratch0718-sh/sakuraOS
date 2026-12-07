-- =========================================
-- 0027_report3_review_functions.sql
-- 現場リーダーが、日報を承認・差戻しできるようにする
--
-- 見つかったこと(2026-12-08、スマホの体験版を作っているとき):
--   画面とアプリは「現場リーダー / 事務 / 管理者が承認できる」作りだが、表 report3_entries の
--   更新の許可(RLS)は 事務 / 管理者 / system だけ。現場リーダーが「承認する」「差戻し」を押すと、
--   1 行も書き換わらないのにエラーにならず、画面は変わらないまま、監査ログにだけ「承認した」と残っていた。
--
-- 直し方:
--   承認と差戻しを、それぞれ 1 つの関数にする(security definer)。
--     - 呼び出した人の役割(leader / office / ceo / system)とテナントを、関数の中で確かめる
--     - 書き換えるのは、承認・差戻しの列だけ(現場リーダーに、日報のほかの列を直す許可は出さない)
--     - 日報の更新と監査ログを 1 つのトランザクションで行う(片方だけ残らない)
--     - 承認済みをもう一度承認しても、何も起きない(二重に押しても安全)
--   それ以外の動き(承認済みは差戻せない、など)は、これまでのアプリの決まりのまま。
--   表の RLS は変えない(事務の修正用の許可はそのまま)。表・列・データも変えない。
--
-- 既存依存: 0026 までの関数・表
-- =========================================

create or replace function public.approve_report3_entry(p_entry_id uuid)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_tenant uuid := public.user_tenant_id();
  v_approved_at timestamptz;
  v_now timestamptz := now();
begin
  if auth.uid() is null
     or public.user_role() not in ('leader', 'office', 'ceo', 'system') then
    raise exception '承認する権限がありません' using errcode = '42501';
  end if;

  select e.approved_at into v_approved_at
    from public.report3_entries e
   where e.id = p_entry_id and e.tenant_id = v_tenant
     for update;
  if not found then
    raise exception '対象の日報が見つかりません' using errcode = 'P0002';
  end if;

  if v_approved_at is not null then
    return 'already_approved';
  end if;

  update public.report3_entries
     set approved_at = v_now, approved_by = auth.uid()
   where id = p_entry_id;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(), 'report3.approved', 'report3_entry', p_entry_id,
          jsonb_build_object('approved_at', v_now));

  return 'approved';
end;
$function$;

create or replace function public.reject_report3_entry(p_entry_id uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_tenant uuid := public.user_tenant_id();
  v_approved_at timestamptz;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_now timestamptz := now();
begin
  if auth.uid() is null
     or public.user_role() not in ('leader', 'office', 'ceo', 'system') then
    raise exception '差戻しの権限がありません' using errcode = '42501';
  end if;
  if v_reason = '' or char_length(v_reason) > 500 then
    raise exception '差戻しの理由は 1〜500 文字で入れてください' using errcode = '22023';
  end if;

  select e.approved_at into v_approved_at
    from public.report3_entries e
   where e.id = p_entry_id and e.tenant_id = v_tenant
     for update;
  if not found then
    raise exception '対象の日報が見つかりません' using errcode = 'P0002';
  end if;
  if v_approved_at is not null then
    raise exception '承認済みの日報は差戻せません' using errcode = 'P0001';
  end if;

  update public.report3_entries
     set rejected_at = v_now, rejected_by = auth.uid(), rejection_reason = v_reason
   where id = p_entry_id;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, diff)
  values (v_tenant, auth.uid(), 'report3.rejected', 'report3_entry', p_entry_id,
          jsonb_build_object('rejected_at', v_now, 'reason', v_reason));

  return 'rejected';
end;
$function$;

-- ログインしていない人からは呼べないようにする(0026 と同じ)
revoke all on function public.approve_report3_entry(uuid) from public, anon;
revoke all on function public.reject_report3_entry(uuid, text) from public, anon;
grant execute on function public.approve_report3_entry(uuid) to authenticated;
grant execute on function public.reject_report3_entry(uuid, text) to authenticated;
