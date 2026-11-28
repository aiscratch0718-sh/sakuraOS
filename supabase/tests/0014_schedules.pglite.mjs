// 0014_schedules.sql のローカル検証スクリプト(本番 DB には接続しない)
//
// Docker / Supabase CLI が無い環境向けに、WASM 版 Postgres(PGlite)をメモリ上で起動し、
// 0001 → 0014 を流して制約・RLS・ロールバックを確認する。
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
const run = async (label, sql) => { try { await db.exec(sql); console.log("OK  ", label); } catch (e) { console.log("FAIL", label, "→", e.message); } };
const expectFail = async (label, sql) => { try { await db.exec(sql); console.log("FAIL", label, "(通ってしまった)"); } catch (e) { console.log("OK  ", label, "→ 拒否:", e.message.slice(0, 90)); } };
await run("auth stub", `create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;`);
await run("0001", fs.readFileSync(`${repo}/supabase/migrations/0001_initial.sql`, "utf8"));
// 実DBにある列(コードが使っている分)を補う
await run("projects 実DB列", `alter table projects add column code text, add column started_at date, add column ended_at date, add column note text;`);
await run("0014", fs.readFileSync(`${repo}/supabase/migrations/0014_schedules.sql`, "utf8"));
const T1='11111111-1111-1111-1111-111111111111', T2='22222222-2222-2222-2222-222222222222';
const U = (n)=>`00000000-0000-0000-0000-00000000000${n}`;
const P1='aaaaaaaa-0000-0000-0000-000000000001', P2='aaaaaaaa-0000-0000-0000-000000000002';
await run("seed", `
 insert into tenants(id,name) values ('${T1}','さくら'),('${T2}','他社');
 insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}'),('${U(4)}');
 insert into profiles(id,tenant_id,display_name,role) values
  ('${U(1)}','${T1}','事務 花子','office'),('${U(2)}','${T1}','作業 太郎','worker'),
  ('${U(3)}','${T2}','他社 次郎','office'),('${U(4)}','${T1}','職長 一郎','leader');
 insert into projects(id,tenant_id,name) values ('${P1}','${T1}','仙台駅前'),('${P2}','${T2}','他社現場');
 create role app nologin; grant usage on schema public, auth to app; grant all on all tables in schema public, auth to app; grant all on all sequences in schema public to app;`);
const as = async (uid) => { await db.exec(`reset role; set app.uid = '${uid}'; set role app;`); };
const E1='eeeeeeee-0000-0000-0000-000000000001';
await as(U(1));
await run("事務が予定を作成", `insert into schedule_entries(id,tenant_id,project_id,work_date,title,start_time,end_time,required_count,foreman_id) values ('${E1}','${T1}','${P1}','2026-12-01','配管','08:00','17:00',3,'${U(4)}')`);
await expectFail("同じ案件×日に2件目", `insert into schedule_entries(tenant_id,project_id,work_date,title) values ('${T1}','${P1}','2026-12-01','重複')`);
await run("割り当て追加", `insert into schedule_assignments(tenant_id,entry_id,profile_id) values ('${T1}','${E1}','${U(2)}')`);
await expectFail("同じ人を二重登録", `insert into schedule_assignments(tenant_id,entry_id,profile_id) values ('${T1}','${E1}','${U(2)}')`);
await run("二重登録は on conflict do nothing で冪等", `insert into schedule_assignments(tenant_id,entry_id,profile_id) values ('${T1}','${E1}','${U(2)}') on conflict (entry_id, profile_id) do nothing`);
await expectFail("他社の人を割り当て", `insert into schedule_assignments(tenant_id,entry_id,profile_id) values ('${T1}','${E1}','${U(3)}')`);
await expectFail("他社の案件で予定作成", `insert into schedule_entries(tenant_id,project_id,work_date,title) values ('${T1}','${P2}','2026-12-02','x')`);
await expectFail("必要人数 -1", `update schedule_entries set required_count=-1 where id='${E1}'`);
await run("必要人数変更", `update schedule_entries set required_count=5 where id='${E1}'`);
await expectFail("不正な種別", `update schedule_entries set kind='party' where id='${E1}'`);
await as(U(2));
const r = await db.query(`select count(*)::int c from schedule_entries`); console.log("    作業員が見える予定数:", r.rows[0].c);
await db.exec(`insert into schedule_entries(tenant_id,project_id,work_date,title) values ('${T1}','${P1}','2026-12-03','x')`).then(()=>console.log("FAIL 作業員が作成できてしまった"),()=>console.log("OK   作業員は予定を作れない"));
const d = await db.query(`delete from schedule_assignments returning id`); console.log(d.rows.length===0?"OK   作業員は割り当てを消せない":"FAIL 作業員が消せた");
await as(U(3));
const o = await db.query(`select count(*)::int c from schedule_entries`); console.log(o.rows[0].c===0?"OK   他社からは見えない":"FAIL 他社から見えた");
const u2 = await db.query(`update schedule_entries set title='乗っ取り' returning id`); console.log(u2.rows.length===0?"OK   他社は更新できない":"FAIL 他社が更新できた");
await as(U(4));
await run("職長が割り当て追加", `insert into schedule_assignments(tenant_id,entry_id,profile_id) values ('${T1}','${E1}','${U(4)}')`);
await run("予定削除(割り当ても連動削除)", `delete from schedule_entries where id='${E1}'`);
await db.exec("reset role");
const a = await db.query(`select count(*)::int c from schedule_assignments`); console.log(a.rows[0].c===0?"OK   割り当ても消えた":"FAIL 割り当てが残った");
await run("ロールバック手順", `drop table if exists public.schedule_assignments; drop table if exists public.schedule_entries;`);
