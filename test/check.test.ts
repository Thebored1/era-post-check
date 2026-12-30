import assert from "node:assert/strict";
import { test } from "node:test";
import { parse835 } from "../src/era.ts";
import { deposits, make835, samples, seed } from "../src/seed.ts";
import { approve, followUp, load, open, recheck, type Item } from "../src/store.ts";
import { cents } from "../src/x12.ts";

const S = samples();
const items = async (db: Awaited<ReturnType<typeof open>>, id: number) => (await db.query<Item>(`select * from item where remit_id = $1 order by seq`, [id])).rows;
async function office(...pay: string[]) {
  const db = await open(); await seed(db);
  for (const f of pay) for (const r of parse835(S[f])) await deposits(db, [[r.trace, r.total, r.date!]]);
  return db;
}

test("money is exact", () => {
  assert.deepEqual(["125.5", "0.07", "-94.4", ".5", "1300", ""].map((x) => cents(x, "t")), [12550, 7, -9440, 50, 130000, 0]);
  for (const bad of ["12.345", "1,200", "abc", "-", "1e3"]) assert.throws(() => cents(bad, "t"));
});

test("a cut or edited file is refused", () => {
  const f = S["1-clean.835"];
  assert.throws(() => parse835(f.slice(0, f.length / 2)), /never ends/);
  assert.throws(() => parse835(f.replace(/SVC\*AD:D0274[^~]*~\n/, "")), /should hold/);
  assert.throws(() => parse835("hello"), /not an X12/);
});

test("other separators read the same", () => {
  const f = S["1-clean.835"];
  assert.deepEqual(parse835(f.replaceAll("~\n", "\n").replaceAll("*", "|").replaceAll(":", ">")), parse835(f));
});

test("safe claims post once, and the same file never posts twice", async () => {
  const db = await office("1-clean.835");
  assert.equal((await load(db, S["1-clean.835"]))[0].posted, 4);
  const again = (await load(db, S["1-clean.835"]))[0];
  assert.equal(again.remitId, null); assert.equal(again.findings[0].code, "duplicate-file");
  const { rows: [r] } = await db.query<{ pay: number; all: number; billed: number }>(`select sum(cents) filter (where kind = 'payment')::int as pay, sum(cents)::int as all, (select sum(charge)::int from claim where control in (select control from ledger)) as billed from ledger`);
  assert.equal(r.pay, 39980); assert.equal(r.all, r.billed);
  await db.close();
});

test("nothing posts until the money is in the bank", async () => {
  const db = await office(), [l] = await load(db, S["1-clean.835"]);
  assert.equal(l.posted, 0);
  assert.equal(await recheck(db, l.remitId!, "Ana"), 0);
  await deposits(db, [[l.trace, l.total - 100, "2026-12-15"]]);
  assert.equal(await recheck(db, l.remitId!, "Ana"), 0);
  await assert.rejects(approve(db, (await items(db, l.remitId!))[0].id, "Ana", "looks fine"), /bank received/);
  await db.close();
});

test("a take-back and its replacement post together", async () => {
  const db = await office("0-november.835", "3-taken-back.835");
  await load(db, S["0-november.835"]);
  const [l] = await load(db, S["3-taken-back.835"]), pair = (await items(db, l.remitId!)).filter((i) => i.control === "RV-2051");
  assert.equal(await approve(db, pair[1].id, "Ana", "plan year changed"), 2);
  const { rows: [r] } = await db.query<{ c: number }>(`select sum(cents)::int as c from ledger where control = 'RV-2051' and kind = 'payment'`);
  assert.equal(r.c, 5900);
  await assert.rejects(approve(db, pair[0].id, "Ana", "again"), /already posted/);
  await db.close();
});

test("a person must give a name and a reason, and follow-up posts nothing", async () => {
  const db = await office("2-needs-a-person.835"), [l] = await load(db, S["2-needs-a-person.835"]), it = (await items(db, l.remitId!))[2];
  await assert.rejects(approve(db, it.id, "", "ok"), /name/); await assert.rejects(approve(db, it.id, "Ana", " "), /reason/);
  await followUp(db, it.id, "Ana", "send the X-ray");
  assert.equal((await db.query(`select 1 from ledger where item_id = $1`, [it.id])).rows.length, 0);
  await db.close();
});

test("the books cannot be edited", async () => {
  const db = await office("1-clean.835"); await load(db, S["1-clean.835"]);
  await assert.rejects(db.query(`update ledger set cents = 0`), /cannot be changed/);
  await assert.rejects(db.query(`delete from audit`), /cannot be changed/);
  await db.close();
});

test("a total that is off by one cent stops the whole payment", async () => {
  const f = make835("Prairie Dental Plan", "X1", "2026-12-14", [{ control: "RV-2048", lines: [{ code: "D7210", pay: 18700, adj: [["CO", "45", 15300]] }] }], [], 18701);
  const db = await office(); await deposits(db, [["X1", 18701, "2026-12-14"]]);
  const [l] = await load(db, f);
  assert.equal(l.posted, 0); assert.ok(l.findings.some((x) => x.code === "total-math"));
  await db.close();
});
