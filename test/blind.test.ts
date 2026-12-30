/** Files and answers written by someone who never saw this code. See test/blind/. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { blocked, check, type Claim, type Context, type Prior } from "../src/check.ts";
import { parse835 } from "../src/era.ts";

const read = (f: string) => readFileSync(new URL(`./blind/${f}`, import.meta.url), "utf8");
type Office = { npi: string; claims: Claim[]; fees: Record<string, number>; prior: (Prior & { control: string })[]; seen: { payer: string; trace: string }[]; deposits: Record<string, number> };
type Expected = { file: string; file_problem: boolean; file_why?: string; claims: { control: string; index: number; safe_to_post: boolean; why: string }[] };
const office: Office = JSON.parse(read("office.json")), expected: Expected[] = JSON.parse(read("expected.json"));
const ctx: Context = {
  npi: office.npi, claim: (c) => office.claims.find((x) => x.control === c), fee: (c) => office.fees[c], prior: (c) => office.prior.find((p) => p.control === c),
  similar: (c) => office.claims.filter((x) => x.date === c.date && x.last.toLowerCase() === c.last.toLowerCase()),
  seenTrace: (payer, trace) => office.seen.some((s) => s.payer === payer && s.trace === trace), deposit: (t) => office.deposits[t],
};
for (const x of expected) test(x.file, () => {
  const [r] = parse835(read(x.file)), res = check(r, ctx);
  assert.equal(blocked(res), x.file_problem, `file: ${x.file_why ?? "should be fine"} | ${res.findings.map((f) => f.code)}`);
  assert.equal(r.claims.length, x.claims.length);
  for (const c of x.claims) assert.equal(res.claims[c.index - 1].auto, c.safe_to_post, `${c.control}: ${c.why} | ${res.claims[c.index - 1].findings.map((f) => f.code + ": " + f.text).join(" / ")}`);
});
