/** Loads remittances, posts the safe claims, and records what people decide. Every change is one transaction. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { asPayment, blocked, check, type Claim, type Context, type Finding, type Prior } from "./check.ts";
import { parse835, type EraClaim, type Remit } from "./era.ts";
import { Learner, type Payment } from "./learn.ts";
import { usd } from "./x12.ts";

type Q = Pick<Transaction, "query">;
export type Item = {
  id: number; remit_id: number; seq: number; control: string; status: string; patient: string; visit: string | null; payload: EraClaim; findings: Finding[];
  paid: number; write_off: number; patient_owes: number; state: "review" | "held" | "posted" | "follow-up";
};
export class Refused extends Error {}

export async function open(dir?: string): Promise<PGlite> {
  const db = new PGlite(dir);
  await db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  return db;
}
const rows = async <T>(q: Q, sql: string, p: unknown[] = []) => (await q.query<T>(sql, p)).rows;
const key = (s: string) => s.normalize("NFKD").replace(/[^a-z]/gi, "").toLowerCase();

export const past = (q: Q, payer?: string) => rows<Payment>(q, `select payer, code, billed, units, deductible, allowed, paid, date::text as date from past where $1::text is null or payer = $1 order by id`, [payer ?? null]);
async function remember(q: Q, list: (Payment | null)[]): Promise<number> {
  let n = 0;
  for (const p of list) if (p) { await q.query(`insert into past (payer, code, billed, units, deductible, allowed, paid, date) values ($1, $2, $3, $4, $5, $6, $7, $8)`, [p.payer, p.code, p.billed, p.units, p.deductible, p.allowed, p.paid, p.date]); n++; }
  return n;
}
/** Reads an old payment file only to learn from it. Nothing is posted. */
export async function learnFrom(db: PGlite, raw: string): Promise<number> {
  const remits = parse835(raw);
  return db.transaction((q) => remember(q, remits.flatMap((r) => r.claims.flatMap((c) => c.lines.map((l) => asPayment(l, c, r.payer, r.date))))));
}

async function context(q: Q, r: Remit, self = 0): Promise<Context> {
  const controls = r.claims.map((c) => c.control), dates = r.claims.map((c) => c.date).filter((d): d is string => !!d);
  const cl = await rows<{ control: string; last: string; first: string; date: string; charge: number; in_network: boolean }>(q,
    `select control, last, first, visit::text as date, charge, in_network from claim where control = any($1) or visit = any($2::date[])`, [controls, dates]);
  const ln = await rows<{ control: string; code: string; charge: number; units: number }>(q, `select control, code, charge, units from claim_line where control = any($1) order by control, n`, [cl.map((c) => c.control)]);
  const claims = new Map<string, Claim>(cl.map((c) => [c.control, { ...c, inNetwork: c.in_network, lines: ln.filter((l) => l.control === c.control) }]));
  const fees = new Map((await rows<{ code: string; cents: number }>(q, `select code, cents from fee where payer = $1`, [r.payer])).map((f) => [f.code, f.cents]));
  const prior = new Map((await rows<{ control: string; paid: number; off: number; pat: number; trace: string }>(q,
    `select l.control, sum(cents) filter (where kind = 'payment')::int as paid, coalesce(sum(cents) filter (where kind = 'write-off'), 0)::int as off,
            coalesce(sum(cents) filter (where kind = 'patient-owes'), 0)::int as pat, max(r.trace) as trace, sum(case when i.status = '22' then -1 else 1 end) as open
     from ledger l join item i on i.id = l.item_id join remit r on r.id = i.remit_id where l.control = any($1) and l.kind is not null group by l.control
     having sum(case when i.status = '22' then -1 else 1 end) > 0`, [controls])).map((p): [string, Prior] => [p.control, { paid: p.paid ?? 0, writeOff: p.off, patient: p.pat, trace: p.trace }]));
  const learner = new Learner(await past(q, r.payer));
  const seen = (await rows(q, `select 1 from remit where payer = $1 and trace = $2 and id <> $3`, [r.payer, r.trace, self])).length > 0;
  const dep = (await rows<{ cents: number }>(q, `select cents from deposit where trace = $1`, [r.trace]))[0]?.cents;
  const npi = (await rows<{ npi: string }>(q, `select npi from office limit 1`))[0]?.npi ?? "";
  return {
    npi, claim: (c) => claims.get(c), fee: (c) => fees.get(c), prior: (c) => prior.get(c), seenTrace: () => seen, deposit: () => dep, usual: (p) => learner.judge(p),
    similar: (c) => [...claims.values()].filter((x) => x.date === c.date && key(x.last) === key(c.last)),
  };
}

const log = (q: Q, who: string, what: string, item: number | null, remit: number | null, note = "") =>
  q.query(`insert into audit (who, what, item_id, remit_id, note) values ($1, $2, $3, $4, $5)`, [who, what, item, remit, note]);

async function book(q: Q, i: Item) {
  const parts: [string, number][] = [["payment", i.paid], ["write-off", i.write_off], ["patient-owes", i.patient_owes]];
  if (i.paid + i.write_off + i.patient_owes !== i.payload.charge) throw new Refused("The amounts do not add up to the charge, so nothing was posted.");
  for (const [kind, cents] of parts) await q.query(`insert into ledger (item_id, control, kind, cents) values ($1, $2, $3, $4)`, [i.id, i.control, kind, cents]);
  await q.query(`update item set state = 'posted' where id = $1`, [i.id]);
}

export type Loaded = { payer: string; trace: string; total: number; remitId: number | null; posted: number; waiting: number; findings: Finding[] };

/** Reads one file. Safe claims are posted at once unless something is wrong with the whole payment. */
export async function load(db: PGlite, raw: string, who = "system"): Promise<Loaded[]> {
  const remits = parse835(raw), sha = createHash("sha256").update(raw).digest("hex"), out: Loaded[] = [];
  for (const r of remits) out.push(await db.transaction(async (q) => {
    const res = check(r, await context(q, r));
    if (res.findings.some((f) => f.code === "duplicate-file" || f.code === "wrong-office" || f.code === "no-trace")) {
      await log(q, who, "refused file", null, null, `${r.payer} ${r.trace}: ${res.findings.map((f) => f.code).join(", ")}`);
      return { payer: r.payer, trace: r.trace, total: r.total, remitId: null, posted: 0, waiting: 0, findings: res.findings };
    }
    const id = (await rows<{ id: number }>(q, `insert into remit (payer, trace, total, paid_on, sha256, raw) values ($1, $2, $3, $4, $5, $6) returning id`, [r.payer, r.trace, r.total, r.date, sha, raw]))[0].id;
    await log(q, who, "loaded file", null, id, `${r.claims.length} claims, ${usd(r.total)}`);
    let posted = 0;
    for (const v of res.claims) {
      const c = v.claim, go = v.auto && !blocked(res), hold = v.findings.some((f) => f.level === "hold");
      const it = (await rows<Item>(q, `insert into item (remit_id, seq, control, status, patient, visit, payload, findings, paid, write_off, patient_owes, state)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning *`,
        [id, c.seq, c.control, c.status, `${c.first} ${c.last}`.trim(), c.date, JSON.stringify(c), JSON.stringify(v.findings), v.split.paid, v.split.writeOff, v.split.patient, hold || (blocked(res) && v.auto) ? "held" : "review"]))[0];
      if (go) { await book(q, it); await remember(q, c.lines.map((l) => asPayment(l, c, r.payer, r.date))); await log(q, who, "posted", it.id, id, "every check passed"); posted++; }
    }
    return { payer: r.payer, trace: r.trace, total: r.total, remitId: id, posted, waiting: r.claims.length - posted, findings: res.findings };
  }));
  return out;
}

/** Checks a waiting remittance again, for example after the bank deposit arrives. */
export async function recheck(db: PGlite, remitId: number, who: string): Promise<number> {
  return db.transaction(async (q) => {
    const m = (await rows<{ raw: string; trace: string; payer: string }>(q, `select raw, trace, payer from remit where id = $1 for update`, [remitId]))[0];
    if (!m) throw new Refused("There is no such remittance.");
    const r = parse835(m.raw).find((x) => x.trace === m.trace && x.payer === m.payer)!;
    const res = check(r, await context(q, r, remitId)), items = await rows<Item>(q, `select * from item where remit_id = $1 order by seq`, [remitId]);
    let n = 0;
    for (const it of items) {
      if (it.state !== "held" && it.state !== "review") continue;
      const v = res.claims[it.seq - 1], hold = v.findings.some((f) => f.level === "hold");
      await q.query(`update item set findings = $2, state = $3 where id = $1`, [it.id, JSON.stringify(v.findings), hold || (blocked(res) && v.auto) ? "held" : "review"]);
      if (v.auto && !blocked(res)) { await book(q, it); await remember(q, v.claim.lines.map((l) => asPayment(l, v.claim, r.payer, r.date))); await log(q, who, "posted", it.id, remitId, "every check passed"); n++; }
    }
    await log(q, who, "checked again", null, remitId, `${n} posted`);
    return n;
  });
}

/** A person accepts a claim as the payer sent it. A reversal and its replacement are always posted together. */
export async function approve(db: PGlite, itemId: number, who: string, note: string): Promise<number> {
  if (!who.trim()) throw new Refused("Enter your name first.");
  if (!note.trim()) throw new Refused("Write a short reason, so the next person knows why.");
  return db.transaction(async (q) => {
    const it = (await rows<Item>(q, `select * from item where id = $1 for update`, [itemId]))[0];
    if (!it) throw new Refused("There is no such claim.");
    const m = (await rows<{ raw: string; trace: string; payer: string }>(q, `select raw, trace, payer from remit where id = $1`, [it.remit_id]))[0];
    const r = parse835(m.raw).find((x) => x.trace === m.trace && x.payer === m.payer)!, res = check(r, await context(q, r, it.remit_id));
    if (blocked(res)) throw new Refused(res.findings.find((f) => f.level === "hold")!.text);
    const set = (await rows<Item>(q, `select * from item where remit_id = $1 and control = $2 order by (status <> '22'), seq for update`, [it.remit_id, it.control]));
    const pair = set.some((x) => x.status === "22") ? set : [it];
    for (const x of pair) {
      if (x.state === "posted") throw new Refused("This was already posted.");
      const stop = res.claims[x.seq - 1].findings.find((f) => f.level === "hold");
      if (stop) throw new Refused(stop.text);
    }
    for (const x of pair) { await book(q, x); await log(q, who.trim(), "approved", x.id, x.remit_id, note.trim()); }
    return pair.length;
  });
}

/** A person sends the claim to follow-up. Nothing is posted. */
export async function followUp(db: PGlite, itemId: number, who: string, note: string): Promise<void> {
  if (!who.trim()) throw new Refused("Enter your name first.");
  if (!note.trim()) throw new Refused("Write what needs to happen next.");
  await db.transaction(async (q) => {
    const it = (await rows<Item>(q, `select * from item where id = $1 for update`, [itemId]))[0];
    if (!it) throw new Refused("There is no such claim.");
    if (it.state === "posted") throw new Refused("This was already posted.");
    await q.query(`update item set state = 'follow-up' where id = $1`, [itemId]);
    await log(q, who.trim(), "sent to follow-up", itemId, it.remit_id, note.trim());
  });
}

export async function remitFindings(db: PGlite, remitId: number): Promise<Finding[]> {
  const m = (await rows<{ raw: string; trace: string; payer: string }>(db, `select raw, trace, payer from remit where id = $1`, [remitId]))[0];
  const r = parse835(m.raw).find((x) => x.trace === m.trace && x.payer === m.payer)!;
  return check(r, await context(db, r, remitId)).findings;
}
