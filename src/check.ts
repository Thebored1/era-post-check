/** Decides, for each claim in a remittance, whether it is safe to post without a person. Pure: no database, no clock. */
import type { Adj, EraClaim, Line, Remit } from "./era.ts";
import type { Payment, Verdict as Usual } from "./learn.ts";
import { usd } from "./x12.ts";

export type BilledLine = { code: string; charge: number; units: number };
export type Claim = { control: string; last: string; first: string; date: string; charge: number; inNetwork: boolean; lines: BilledLine[] };
export type Prior = { paid: number; writeOff: number; patient: number; trace: string };
export type Context = {
  npi: string;
  claim(control: string): Claim | undefined;
  /** same patient and date, used only to suggest */
  similar(c: EraClaim): Claim[];
  /** the contract price, if someone entered one for this insurer */
  fee(code: string): number | undefined;
  /** what this insurer normally does, learned from past payments */
  usual?(p: Payment): Usual;
  prior(control: string): Prior | undefined;
  seenTrace(payer: string, trace: string): boolean;
  deposit(trace: string): number | undefined;
};
/** hold: must not be posted. review: a person decides. note: worth knowing, does not stop posting. */
/** where on the statement the problem is, what it should have been, and how much money it is about */
export type Spot = { line?: string; col?: "code" | "billed" | "allowed" | "paid" | "patient"; want?: number; gap?: number };
export type Finding = { level: "hold" | "review" | "note"; code: string; text: string; next: string } & Spot;
export type Split = { paid: number; writeOff: number; patient: number };
export type Verdict = { claim: EraClaim; split: Split; findings: Finding[]; auto: boolean };
export type Result = { remit: Remit; findings: Finding[]; claims: Verdict[] };

const F = (level: Finding["level"], code: string, text: string, next: string, spot: Spot = {}): Finding => ({ level, code, text, next, ...spot });
const sum = <T>(a: T[], f: (x: T) => number) => a.reduce((t, x) => t + f(x), 0);
const same = (a: string, b: string) => a.normalize("NFKD").replace(/[^a-z]/gi, "").toLowerCase() === b.normalize("NFKD").replace(/[^a-z]/gi, "").toLowerCase();

/** what the patient normally owes: deductible, coinsurance, copay */
const SHARE = new Set(["1", "2", "3"]);
const WHY: Record<string, [string, string]> = {
  "16": ["information is missing or wrong on the claim", "Correct the claim and send it again."],
  "18": ["the payer sees it as an exact duplicate", "Find the first claim before sending anything."],
  "22": ["another insurer should pay first", "Check which plan is primary and bill that one."],
  "27": ["the cover had ended", "Check eligibility on the visit date."],
  "29": ["it was filed too late", "Look for proof it was sent on time, then appeal."],
  "50": ["the payer does not see it as necessary", "Appeal with the chart notes and X-rays."],
  "96": ["the plan does not cover it", "Check the plan. The patient may owe it."],
  "97": ["it is counted as part of another procedure", "Check whether the two should be billed separately, then appeal."],
  "119": ["the yearly maximum is used up", "Check the remaining benefit. The patient may owe it."],
  "197": ["there was no pre-authorization", "Look for the approval number, then appeal."],
  "204": ["the plan does not cover it", "Check the plan. The patient may owe it."],
  "252": ["the payer wants an attachment", "Send the X-ray or notes they asked for."],
};
const PLB: Record<string, string> = { WO: "taking back an earlier overpayment", FB: "carrying a balance forward", L6: "interest", "72": "a refund the office already sent back", CS: "an adjustment", J1: "a non-reimbursable amount", "50": "a late filing charge" };
export const PROCESSED = new Set(["1", "2", "3", "19", "20", "21"]);

const all = (c: EraClaim) => [...c.adj, ...c.lines.flatMap((l) => l.adj)];
/** refused = the payer reduced it for a reason that is neither the contract price nor the patient's normal share */
const refusals = (a: Adj[]) => a.filter((x) => x.amount !== 0 && !(x.group === "PR" && SHARE.has(x.reason)) && x.reason !== "45" && x.reason !== "253" && !(x.group === "OA" && x.reason === "23"));

export function split(c: EraClaim): Split {
  const a = all(c), patient = sum(a.filter((x) => x.group === "PR"), (x) => x.amount);
  return { paid: c.paid, patient, writeOff: sum(a, (x) => x.amount) - patient };
}

/** The parts of a payment line that can be compared with earlier ones. Null when the line isn't an ordinary payment. */
export function asPayment(l: Line, c: EraClaim, payer: string, date: string | null): Payment | null {
  const day = l.date ?? c.date ?? date;
  if (!PROCESSED.has(c.status) || c.status === "2" || c.status === "3" || c.adj.length || !day || l.units < 1 || !Number.isInteger(l.units) || (l.billedCode && l.billedCode !== l.code)) return null;
  if (refusals(l.adj).length || l.adj.some((x) => (x.group === "PR" && !SHARE.has(x.reason)) || x.group === "OA")) return null;
  const pr = (want: (r: string) => boolean) => sum(l.adj.filter((x) => x.group === "PR" && want(x.reason)), (x) => x.amount);
  return { payer, code: l.code, billed: l.charge, units: l.units, deductible: pr((r) => r === "1"), allowed: l.paid + pr(() => true), paid: l.paid, date: day };
}

function lineFindings(l: Line, claim: Claim, c: EraClaim, r: Remit, ctx: Context, out: Finding[]) {
  const bad = refusals(l.adj);
  if (l.billedCode && l.billedCode !== l.code)
    out.push(F("review", "changed-procedure", `The payer changed ${l.billedCode} to ${l.code} and paid that instead.`, "Compare with the chart. If the original code was right, appeal.", { line: l.code, col: "code" }));
  for (const x of bad) {
    const [why, next] = WHY[x.reason] ?? [`reason code ${x.group}-${x.reason}`, "Look up the reason code and decide whether to appeal."];
    out.push(F("review", l.paid === 0 ? "not-paid" : "part-refused", `${l.code}: ${usd(x.amount)} ${l.paid === 0 ? "was not paid" : "was cut"} because ${why} (${x.group}-${x.reason}).`, next, { line: l.code, col: "paid", gap: x.amount }));
  }
  const pr45 = sum(l.adj.filter((x) => x.group === "PR" && x.reason === "45"), (x) => x.amount);
  if (pr45 && claim.inNetwork)
    out.push(F("review", "billed-to-patient", `${l.code}: the payer says the patient owes the ${usd(pr45)} above the contract price. In network, the office agreed to write that off.`, "Do not bill the patient for it. Ask the payer to correct it.", { line: l.code, col: "patient", gap: pr45, want: sum(l.adj.filter((x) => x.group === "PR" && x.reason !== "45"), (x) => x.amount) }));
  const fee = ctx.fee(l.billedCode && l.billedCode !== l.code ? l.billedCode : l.code);
  if (claim.inNetwork && fee !== undefined && !bad.length) {
    const allowed = l.paid + sum(l.adj.filter((x) => x.group === "PR" && SHARE.has(x.reason)), (x) => x.amount);
    const want = Math.min(fee * l.units, l.charge), short = want - allowed;
    const other = l.adj.some((x) => x.group === "OA" && x.reason === "23");
    if (!pr45 && !other && short > 0) out.push(F("review", "underpaid", `${l.code}: the payer allowed ${usd(allowed)}. The contract says ${usd(want)}, so it is ${usd(short)} short.`, "Send the payer the fee schedule and ask for the difference.", { line: l.code, col: "allowed", want, gap: short }));
    if (!other && short < 0) out.push(F("review", "overpaid", `${l.code}: the payer allowed ${usd(allowed)}, which is ${usd(-short)} more than the contract.`, "Check the fee schedule. The payer may take this back later.", { line: l.code, col: "allowed", want, gap: short }));
  }
  const p = ctx.usual && asPayment(l, c, r.payer, r.date);
  if (!p) return;
  const priced = claim.inNetwork && fee !== undefined, usual = ctx.usual!(p);
  for (const w of usual.why) if (w.about === "paid" || !priced) out.push(F("review", "unusual", w.text, w.about === "paid" ? "Check the patient's plan. If nothing changed, ask the payer why." : "No contract price is entered for this insurer. Compare with the contract, then ask the payer.", { line: l.code, col: w.about, want: w.want, gap: w.want - p[w.about] }));
  if (!priced && usual.say === "cannot-tell") out.push(F("note", "unknown-price", `${l.code}: no contract price is entered, and there are too few past payments from this insurer to check it.`, "Look at the price yourself, or add the contract."));
}

function balance(c: EraClaim, out: Finding[]) {
  const a = sum(all(c), (x) => x.amount);
  if (c.charge - a !== c.paid)
    out.push(F("hold", "claim-math", `The claim does not add up: ${usd(c.charge)} billed minus ${usd(a)} of adjustments is ${usd(c.charge - a)}, but it says ${usd(c.paid)} was paid.`, "Ask the payer for a corrected file."));
  for (const l of c.lines) {
    const la = sum(l.adj, (x) => x.amount);
    if (l.charge - la !== l.paid) out.push(F("hold", "line-math", `${l.code} does not add up: ${usd(l.charge)} minus ${usd(la)} is ${usd(l.charge - la)}, not ${usd(l.paid)}.`, "Ask the payer for a corrected file."));
  }
  if (c.lines.length) {
    const lc = sum(c.lines, (l) => l.charge), lp = sum(c.lines, (l) => l.paid) - sum(c.adj, (x) => x.amount);
    if (lc !== c.charge) out.push(F("hold", "lines-total", `The procedures add up to ${usd(lc)} billed, but the claim says ${usd(c.charge)}.`, "Ask the payer for a corrected file."));
    else if (lp !== c.paid) out.push(F("hold", "lines-total", `The procedures add up to ${usd(lp)} paid, but the claim says ${usd(c.paid)}.`, "Ask the payer for a corrected file."));
  }
  const pr = sum(all(c).filter((x) => x.group === "PR"), (x) => x.amount);
  if (c.status !== "22" && pr !== c.patientResp) out.push(F("review", "patient-share", `The file says the patient owes ${usd(c.patientResp)}, but its own reasons add up to ${usd(pr)}.`, "Work out the patient's share before sending a statement."));
}

function checkClaim(c: EraClaim, r: Remit, ctx: Context): Verdict {
  const f: Finding[] = [], v = (): Verdict => ({ claim: c, split: split(c), findings: f, auto: !f.some((x) => x.level !== "note") });
  if (c.status === "25") { f.push(F("hold", "estimate", "This is a pre-treatment estimate, not a payment.", "Save it with the treatment plan. Nothing to post.")); return v(); }
  balance(c, f);
  const claim = ctx.claim(c.control);
  if (!claim) {
    const near = ctx.similar(c);
    f.push(F("hold", "unknown-claim", `No claim here has the number "${c.control}".`, near.length ? `Could be ${near.map((x) => `${x.control} (${x.first} ${x.last}, ${x.date}, ${usd(x.charge)})`).join(" or ")}. Check before posting.` : "Check whether this payment belongs to another office."));
    return v();
  }
  if (!same(claim.last, c.last) || (c.first && !same(claim.first, c.first)))
    f.push(F("hold", "wrong-patient", `Claim ${c.control} is for ${claim.first} ${claim.last}, but the payment names ${c.first} ${c.last}.`, "Find the right patient before posting."));
  const prior = ctx.prior(c.control), twin = r.claims.filter((x) => x.control === c.control);
  if (c.status === "22") {
    const s = split(c), fixed = twin.find((x) => x.status !== "22");
    if (!prior) f.push(F("hold", "reversal-unknown", `The payer is taking back ${usd(-c.paid)}, but no payment was ever posted for this claim.`, "Find the original payment first."));
    else if (-s.paid !== prior.paid) f.push(F("hold", "reversal-differs", `The payer is taking back ${usd(-s.paid)}, but ${usd(prior.paid)} was posted.`, "Compare both remittances before changing anything."));
    else f.push(F("review", "reversal", `The payer is taking back the ${usd(prior.paid)} it paid earlier${fixed ? ` and paying ${usd(fixed.paid)} instead` : ""}.`, fixed ? "Check why it changed, then approve this and the new payment together." : "Find out why before approving."));
    return v();
  }
  if (claim.charge !== c.charge) f.push(F("hold", "charge-differs", `The office billed ${usd(claim.charge)}, but the payer processed ${usd(c.charge)}.`, "Check that this is the same claim and that no line was lost."));
  const reversed = twin.some((x) => x.status === "22");
  if (prior && !reversed && ["1", "19", "4"].includes(c.status)) f.push(F("hold", "paid-before", `This claim already has a payment of ${usd(prior.paid)} from trace ${prior.trace}.`, "Likely a duplicate. Do not post it twice."));
  if (reversed) f.push(F("review", "replacement", "This replaces a payment the payer is taking back in the same file.", "Approve it together with the reversal."));
  if (twin.some((x) => x !== c && x.status === c.status && x.status !== "22")) f.push(F("hold", "twice-in-file", "The same claim appears more than once in this file.", "Ask the payer which one is right."));
  if (c.status === "4") f.push(F("review", "not-recognized", "The payer does not recognize this patient, so it did not process the claim.", "Check the member ID and date of birth, then send it again."));
  else if (!PROCESSED.has(c.status)) f.push(F("hold", "status", `The payer used claim status ${c.status}, which this tool does not handle.`, "Read the remittance by hand."));
  if (["2", "3", "20", "21"].includes(c.status)) f.push(F("review", "second-payer", "This is a second insurer's payment.", "Check it against what the first insurer paid before billing the patient."));
  if (["19", "20", "21"].includes(c.status)) f.push(F("note", "forwarded", "The payer sent this claim on to the next insurer.", "Wait for that payment before billing the patient."));
  for (const x of refusals(c.adj)) {
    const [why, next] = WHY[x.reason] ?? [`reason code ${x.group}-${x.reason}`, "Look up the reason code and decide whether to appeal."];
    if (c.status !== "4") f.push(F("review", c.paid === 0 ? "not-paid" : "part-refused", `${usd(x.amount)} of the claim ${c.paid === 0 ? "was not paid" : "was cut"} because ${why} (${x.group}-${x.reason}).`, next));
  }
  if (c.lines.length) {
    const left = [...claim.lines];
    for (const l of c.lines) {
      const i = left.findIndex((b) => b.code === (l.billedCode ?? l.code) && b.charge === l.charge), j = i >= 0 ? i : left.findIndex((b) => b.code === (l.billedCode ?? l.code));
      if (j < 0) f.push(F("review", "extra-line", `The payer lists ${l.billedCode ?? l.code}, which the office did not bill.`, "Check the claim that was sent."));
      else {
        if (left[j].units !== l.units) f.push(F("review", "units", `${l.code}: billed ${left[j].units}, but the payer counted ${l.units}.`, "Check the chart, then ask for the missing units.", { line: l.code, col: "code" }));
        left.splice(j, 1);
      }
      lineFindings(l, claim, c, r, ctx, f);
    }
    for (const b of left) f.push(F("review", "missing-line", `${b.code} (${usd(b.charge)}) was billed, but the payer did not answer it.`, "Ask the payer what happened to it."));
  } else if (claim.inNetwork && c.status !== "4") f.push(F("review", "no-lines", "The payer gave no detail per procedure, so the price cannot be checked.", "Compare with the paper explanation of benefits."));
  return v();
}

export function check(r: Remit, ctx: Context): Result {
  const f: Finding[] = [];
  if (r.payeeNpi && r.payeeNpi !== ctx.npi) f.push(F("hold", "wrong-office", `This payment is for ${r.payee} (NPI ${r.payeeNpi}), not this office.`, "Send it to the right office."));
  if (!r.trace) f.push(F("hold", "no-trace", "The file has no check or transfer number, so it cannot be matched to the bank.", "Ask the payer for it."));
  else if (ctx.seenTrace(r.payer, r.trace)) f.push(F("hold", "duplicate-file", `Trace ${r.trace} from ${r.payer} was already loaded.`, "Nothing to do. Do not post it twice."));
  const paid = sum(r.claims, (c) => c.paid), prov = sum(r.provAdj, (p) => p.amount);
  if (paid - prov !== r.total) f.push(F("hold", "total-math", `The claims add up to ${usd(paid)}${prov ? ` minus ${usd(prov)} of office-level adjustments` : ""}, which is ${usd(paid - prov)}. The payment says ${usd(r.total)}.`, "Ask the payer for a corrected file."));
  if (r.total !== 0 && r.trace) {
    const d = ctx.deposit(r.trace);
    if (d === undefined) f.push(F("hold", "no-deposit", `No bank deposit with trace ${r.trace} yet. It should be ${usd(r.total)}.`, "Wait for the money, then run this again."));
    else if (d !== r.total) f.push(F("hold", "deposit-differs", `The bank received ${usd(d)}, but the file says ${usd(r.total)}.`, "Find the difference before posting anything."));
  }
  for (const p of r.provAdj) f.push(F("review", "office-adjustment", `${usd(Math.abs(p.amount))} was ${p.amount > 0 ? "taken out of" : "added to"} this payment: ${PLB[p.reason] ?? `reason ${p.reason}`}${p.ref ? ` (reference ${p.ref})` : ""}.`, p.reason === "WO" ? "Find the claim it refers to and record it there." : "Record it separately from the claims."));
  return { remit: r, findings: f, claims: r.claims.map((c) => checkClaim(c, r, ctx)) };
}
export const blocked = (r: Result) => r.findings.some((x) => x.level === "hold");
