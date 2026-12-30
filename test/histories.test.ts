/** Offices, payments and answers written by someone who never saw the learner. See test/histories/. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Learner, type Payment } from "../src/learn.ts";

const dir = new URL("./histories/", import.meta.url);
type Office = { about: string; past: Payment[]; new: (Payment & { expect: "fits" | "odd" | "cannot-tell"; why: string })[] };
const total: Record<string, number> = {};
for (const f of readdirSync(dir).filter((x) => /^office\d+\.json$/.test(x)).sort()) test(f, () => {
  const o: Office = JSON.parse(readFileSync(new URL(f, dir), "utf8")), l = new Learner(o.past), wrong: string[] = [];
  for (const p of o.new) {
    const v = l.judge(p); total[`${p.expect} -> ${v.say}`] = (total[`${p.expect} -> ${v.say}`] ?? 0) + 1;
    // staying quiet is allowed, being sure and wrong is not
    if (v.say !== p.expect) { if (process.env.SHOW) console.log(`${f} ${p.expect} -> ${v.say} | ${p.payer} ${p.code} x${p.units} billed ${p.billed} ded ${p.deductible} allowed ${p.allowed} paid ${p.paid} ${p.date} | ${p.why} | ${v.why.map((w) => w.text).join(" ")}`); if (v.say !== "cannot-tell") wrong.push(`${p.code}: expected ${p.expect}, said ${v.say}. ${v.why.map((w) => w.text).join(" ")}`); }
  }
  if (process.env.SHOW) console.log(f, o.about, JSON.stringify(l.notes(), null, 1));
  assert.deepEqual(wrong, []);
});
test("totals", () => { console.log(JSON.stringify(total)); });
