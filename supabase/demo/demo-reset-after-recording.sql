-- =========================================
-- 録画で変わったデータを、録画の前の状態に戻す(撮り直す前に流す)
--   - 動画で作った見積・案件(長町ハウス。id は自動なので客先で見分ける)
--   - 動画で取り込んだ CSV(単価を取り込む前に戻す・新しい 2 品目と取込の記録を消す)
--   - 動画でスマホから出した日報(テスト用の作業員 山田 太郎 が、デモの案件に出したもの)
--   - 体験版を作るときに手配表で入れた人(デモの手配に、id が自動の割当)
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
commit;
