-- =========================================
-- デモ動画用のデータを消す
--   - id が de000000- で始まる行(客先・案件・見積・原価表・手配・日報・クラフトバンクから取り込んだメンバーと所属)
--   - デモ用の仕入の請求(demo-supplier-invoices.sql)と、デモの案件の実行予算・残りの見込み
--   - 完工したデモの案件に入れたもの(demo-completed-project.sql。日報・仕入は id で、台帳・確定の記録は案件と一緒に消える)
--   - 動画の中でデモの客先に作った見積・案件(id は自動なので、客先で見分ける)
--   - 動画の中で見本の CSV から取り込んだ新しい品目(PEX-20 / RV-20)と、その取込の記録
-- 消さないもの: 自社情報(正しい会社の情報のため)/ 監査ログ(追記のみの記録のため)
-- 本番で流す前に、件数を select で確かめること
-- =========================================
begin;
delete from public.report3_idempotency_log where entry_id in (select id from public.report3_entries where id::text like 'de000000-%'
  or project_id in (select id from public.projects where customer_id::text like 'de000000-%'));
delete from public.report3_entries where id::text like 'de000000-%'
  or project_id in (select id from public.projects where customer_id::text like 'de000000-%');
delete from public.schedule_assignments where id::text like 'de000000-%'
  or entry_id in (select id from public.schedule_entries where project_id in (select id from public.projects where customer_id::text like 'de000000-%'));
delete from public.schedule_entries where id::text like 'de000000-%'
  or project_id in (select id from public.projects where customer_id::text like 'de000000-%');
-- デモ用の仕入の請求(案件を指しているので、案件より先に消す)。実行予算・残りの見込みは、案件と一緒に消える
delete from public.supplier_invoices where id::text like 'de000000-%'
  or project_id in (select id from public.projects where customer_id::text like 'de000000-%');
delete from public.estimates where id::text like 'de000000-%' or customer_id::text like 'de000000-%';
delete from public.projects where id::text like 'de000000-%' or customer_id::text like 'de000000-%';
delete from public.customers where id::text like 'de000000-%';
delete from public.cost_items where id::text like 'de000000-%'
  or (tenant_id = '00000000-0000-0000-0000-000000000001' and code in ('PEX-20', 'RV-20'));
delete from public.cost_item_imports where tenant_id = '00000000-0000-0000-0000-000000000001' and file_name = 'genka-sample.csv';
-- 事務のテスト用アカウントは、デモの間だけ取り込んだメンバー(管理部の方)の名前・所属にしている。元のテスト用の名前に戻す
update public.profiles set display_name = '佐藤 花子', department_id = null
 where id = '75439812-0ac8-4f3a-a522-57590403604c';
delete from public.profiles where id::text like 'de000000-%';
delete from auth.users where id::text like 'de000000-%';
delete from public.org_departments where id::text like 'de000000-%';
commit;
