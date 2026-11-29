// 0016_project_fields.sql のローカル検証スクリプト(本番 DB には接続しない)
//
// WASM 版 Postgres(PGlite)をメモリ上で起動し、0001 → 0016 を流して、
// 追加した列・制約・RLS・2 回流しても同じ結果になることを確認する。
//
// 実行方法(リポジトリ外の作業フォルダで):
//   npm init -y && npm install @electric-sql/pglite@0.2
//   node <このファイル> <リポジトリのパス>
//
// 注意: auth スキーマは最小限のスタブ。Supabase 本体の auth / PostgREST は再現しない。
import { PGlite } from "@electric-sql/pglite";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import fs from "node:fs";

const repo = process.argv[2];
const db = new PGlite({ extensions: { uuid_ossp } });
let failed = 0;
const ok = (label, extra = "") => console.log("OK  ", label, extra);
const ng = (label, extra = "") => { failed += 1; console.log("FAIL", label, extra); };
const run = async (label, sql) => { try { await db.exec(sql); ok(label); } catch (e) { ng(label, "→ " + e.message); } };
const expectFail = async (label, sql) => {
  try { await db.exec(sql); ng(label, "(通ってしまった)"); } catch (e) { ok(label, "→ 拒否: " + e.message.slice(0, 80)); }
};
const check = (label, cond) => (cond ? ok(label) : ng(label));

await run("auth stub", `create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;`);
await run("0001", fs.readFileSync(`${repo}/supabase/migrations/0001_initial.sql`, "utf8"));
await run("projects 実DB列", `alter table projects add column code text, add column started_at date, add column ended_at date, add column note text;`);

const T1 = "11111111-1111-1111-1111-111111111111", T2 = "22222222-2222-2222-2222-222222222222";
const U = (n) => `00000000-0000-0000-0000-00000000000${n}`;
const P1 = "aaaaaaaa-0000-0000-0000-000000000001";
await run("seed(0016 より前からある案件を 1 件)", `
 insert into tenants(id,name) values ('${T1}','さくら'),('${T2}','他社');
 insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}');
 insert into profiles(id,tenant_id,display_name,role) values
  ('${U(1)}','${T1}','事務 花子','office'),('${U(2)}','${T1}','作業 太郎','worker'),('${U(3)}','${T2}','他社 次郎','office');
 insert into projects(id,tenant_id,name,status) values ('${P1}','${T1}','仙台駅前','active');`);

const sql0016 = fs.readFileSync(`${repo}/supabase/migrations/0016_project_fields.sql`, "utf8");
await run("0016", sql0016);
await run("0016 をもう一度流しても通る", sql0016);
await run("権限", `create role app nologin; grant usage on schema public, auth to app; grant all on all tables in schema public, auth to app;`);

const before = await db.query(`select status, manager_id, site_name, planned_man_days from projects where id='${P1}'`);
check("既存の案件はそのまま(status は active、新しい列は null)",
  before.rows[0].status === "active" && before.rows[0].manager_id === null && before.rows[0].site_name === null && before.rows[0].planned_man_days === null);

const as = async (uid) => { await db.exec(`reset role; set app.uid = '${uid}'; set role app;`); };

await as(U(1));
await run("事務が新しい項目を入れる", `update projects set manager_id='${U(2)}', site_name='仙台駅前ビル', site_address='宮城県仙台市青葉区中央1-1-1',
  estimate_due_date='2026-12-20', planned_man_days=12.5 where id='${P1}'`);
await run("ステータスを「見積」にする", `update projects set status='estimate' where id='${P1}'`);
await expectFail("知らないステータスは入らない", `update projects set status='draft' where id='${P1}'`);
await expectFail("想定人工にマイナスは入らない", `update projects set planned_man_days=-1 where id='${P1}'`);
await expectFail("現場名 121 文字は入らない", `update projects set site_name='${"あ".repeat(121)}' where id='${P1}'`);
await expectFail("現場住所 201 文字は入らない", `update projects set site_address='${"あ".repeat(201)}' where id='${P1}'`);
await expectFail("存在しないメンバーを責任者にできない", `update projects set manager_id='99999999-9999-9999-9999-999999999999' where id='${P1}'`);
await run("想定人工 0 と空(null)は入る", `update projects set planned_man_days=0 where id='${P1}'; update projects set planned_man_days=null where id='${P1}'; update projects set planned_man_days=12.5 where id='${P1}'`);

await as(U(2));
const workerRead = await db.query(`select site_name from projects where id='${P1}'`);
check("作業員も案件を読める", workerRead.rows.length === 1 && workerRead.rows[0].site_name === "仙台駅前ビル");
await db.exec(`update projects set site_name='書き換え' where id='${P1}'`);
await as(U(1));
const afterWorker = await db.query(`select site_name from projects where id='${P1}'`);
check("作業員は案件を書き換えられない", afterWorker.rows[0].site_name === "仙台駅前ビル");

await as(U(3));
const otherRead = await db.query(`select id from projects where id='${P1}'`);
check("他社からは見えない", otherRead.rows.length === 0);

await db.exec(`reset role;`);
await run("責任者のメンバーを消す", `delete from profiles where id='${U(2)}'`);
const afterDelete = await db.query(`select manager_id, name from projects where id='${P1}'`);
check("案件は残り、責任者だけ空に戻る", afterDelete.rows.length === 1 && afterDelete.rows[0].manager_id === null);

console.log(failed === 0 ? "\n全項目 OK" : `\n失敗 ${failed} 件`);
process.exit(failed === 0 ? 0 : 1);
