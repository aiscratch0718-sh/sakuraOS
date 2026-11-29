// 0015_schedule_color_labels.sql のローカル検証スクリプト(本番 DB には接続しない)
//
// WASM 版 Postgres(PGlite)をメモリ上で起動し、0001 → 0014 → 0015 を流して、
// 色ラベルの制約・RLS・冪等な名前の付け替え・ロールバックを確認する。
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
await run("0014", fs.readFileSync(`${repo}/supabase/migrations/0014_schedules.sql`, "utf8"));

const T1 = "11111111-1111-1111-1111-111111111111", T2 = "22222222-2222-2222-2222-222222222222";
const U = (n) => `00000000-0000-0000-0000-00000000000${n}`;
const P1 = "aaaaaaaa-0000-0000-0000-000000000001";
const E1 = "eeeeeeee-0000-0000-0000-000000000001";
await run("seed(0015 より前からある予定を 1 件)", `
 insert into tenants(id,name) values ('${T1}','さくら'),('${T2}','他社');
 insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}'),('${U(4)}');
 insert into profiles(id,tenant_id,display_name,role) values
  ('${U(1)}','${T1}','事務 花子','office'),('${U(2)}','${T1}','作業 太郎','worker'),
  ('${U(3)}','${T2}','他社 次郎','office'),('${U(4)}','${T1}','職長 一郎','leader');
 insert into projects(id,tenant_id,name) values ('${P1}','${T1}','仙台駅前');
 insert into schedule_entries(id,tenant_id,project_id,work_date,title) values ('${E1}','${T1}','${P1}','2026-12-01','配管');`);

await run("0015", fs.readFileSync(`${repo}/supabase/migrations/0015_schedule_color_labels.sql`, "utf8"));
await run("権限", `create role app nologin; grant usage on schema public, auth to app; grant all on all tables in schema public, auth to app;`);

const before = await db.query(`select color_slot from schedule_entries where id='${E1}'`);
check("既存の予定はそのまま(color_slot は null)", before.rows[0].color_slot === null);

const as = async (uid) => { await db.exec(`reset role; set app.uid = '${uid}'; set role app;`); };

await as(U(1));
await run("事務が予定に色ラベル 5 を付ける", `update schedule_entries set color_slot=5 where id='${E1}'`);
await expectFail("番号 0 は付けられない", `update schedule_entries set color_slot=0 where id='${E1}'`);
await expectFail("番号 31 は付けられない", `update schedule_entries set color_slot=31 where id='${E1}'`);
await run("色ラベルを外す(null)", `update schedule_entries set color_slot=null where id='${E1}'`);
await run("事務がラベル 5 の名前を付ける", `insert into schedule_color_labels(tenant_id,slot,name) values ('${T1}',5,'製造部')`);
await run("同じ番号の名前を付け替える(upsert。何度実行しても同じ結果)",
  `insert into schedule_color_labels(tenant_id,slot,name) values ('${T1}',5,'プラント部')
   on conflict (tenant_id, slot) do update set name = excluded.name`);
const renamed = await db.query(`select name from schedule_color_labels where tenant_id='${T1}' and slot=5`);
check("付け替えた名前になっている", renamed.rows.length === 1 && renamed.rows[0].name === "プラント部");
await expectFail("空白だけの名前", `insert into schedule_color_labels(tenant_id,slot,name) values ('${T1}',6,'   ')`);
await expectFail("21 文字の名前", `insert into schedule_color_labels(tenant_id,slot,name) values ('${T1}',6,'${"あ".repeat(21)}')`);
await expectFail("番号 31 の名前", `insert into schedule_color_labels(tenant_id,slot,name) values ('${T1}',31,'x')`);
await expectFail("他社のテナントに名前を書く", `insert into schedule_color_labels(tenant_id,slot,name) values ('${T2}',1,'乗っ取り')`);

await as(U(4));
await run("職長も名前を付けられる", `insert into schedule_color_labels(tenant_id,slot,name) values ('${T1}',7,'休日')`);

await as(U(2));
const seen = await db.query(`select count(*)::int c from schedule_color_labels`);
check("作業員は名前を見られる", seen.rows[0].c === 2);
await expectFail("作業員は名前を付けられない", `insert into schedule_color_labels(tenant_id,slot,name) values ('${T1}',8,'x')`);
const upd = await db.query(`update schedule_color_labels set name='勝手に変更' returning slot`);
check("作業員は名前を変えられない", upd.rows.length === 0);
const col = await db.query(`update schedule_entries set color_slot=9 where id='${E1}' returning id`);
check("作業員は予定の色ラベルを変えられない", col.rows.length === 0);

await as(U(3));
const other = await db.query(`select count(*)::int c from schedule_color_labels`);
check("他社からは見えない", other.rows[0].c === 0);
const hijack = await db.query(`update schedule_color_labels set name='乗っ取り' returning slot`);
check("他社は変えられない", hijack.rows.length === 0);

await db.exec("reset role");
await run("ロールバック手順", `drop table if exists public.schedule_color_labels; alter table public.schedule_entries drop column if exists color_slot;`);
const after = await db.query(`select count(*)::int c from schedule_entries`);
check("ロールバック後も予定は残る", after.rows[0].c === 1);

console.log(failed === 0 ? "\n全項目 OK" : `\n失敗 ${failed} 件`);
process.exit(failed === 0 ? 0 : 1);
