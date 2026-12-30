/** node src/cli.ts [new.835 ...] [--learn old.835 ...]   With no files it runs the demo week in memory. */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { parse835 } from "./era.ts";
import { deposits, samples, seed } from "./seed.ts";
import { learnFrom, load, open, type Item } from "./store.ts";
import { usd } from "./x12.ts";

const args = process.argv.slice(2), cut = args.indexOf("--learn"), old = cut < 0 ? [] : args.slice(cut + 1), files = cut < 0 ? args : args.slice(0, cut), db = await open();
await seed(db);
for (const f of old) console.log(`${basename(f)}  learned from ${await learnFrom(db, readFileSync(f, "utf8"))} payment lines`);
const todo = files.length ? files.map((f): [string, string] => [basename(f), readFileSync(f, "utf8")]) : Object.entries(samples());
if (!files.length) for (const [name, raw] of todo) if (!name.startsWith("4")) for (const r of parse835(raw)) await deposits(db, [[r.trace, r.total, r.date!]]);
for (const [name, raw] of todo) {
  try {
    for (const l of await load(db, raw)) {
      console.log(`\n${name}  ${l.payer}  ${usd(l.total)}  posted ${l.posted}, waiting ${l.waiting}`);
      for (const f of l.findings) console.log(`  ! ${f.text}`);
      if (l.remitId) for (const i of (await db.query<Item>(`select * from item where remit_id = $1 order by seq`, [l.remitId])).rows) {
        console.log(`  ${i.state.padEnd(7)} ${i.control}  ${i.patient}  ${usd(i.paid)}`);
        for (const f of i.findings) console.log(`          ${f.text}\n            -> ${f.next}`);
      }
    }
  } catch (e) { console.log(`\n${name}  could not be read: ${(e as Error).message}`); process.exitCode = 1; }
}
await db.close();
