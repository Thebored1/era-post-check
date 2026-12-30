/**
 * Learns what each insurer normally pays from the office's own past payments. Nobody types in a price or a percentage.
 *
 *   write      small sums from a few pieces, the shortest first
 *   hide       a third of the payments stay covered while it looks, and are used to check it afterwards
 *   pay        a sum has to save more than it costs: every amount it must remember, and every payment it gets wrong, costs something
 *   be quiet   a procedure this insurer has paid fewer than 3 times, or two good sums that disagree: it says it can't tell
 *
 * What it was given: + - min max, times the units, percent of, and that one amount may be hidden behind
 * the insurer, the procedure code or the start of the code, and may change once on some date.
 */
import { usd } from "./x12.ts";

export type Payment = { payer: string; code: string; billed: number; units: number; deductible: number; allowed: number; paid: number; date: string };
export type Target = "allowed" | "paid";
export type Verdict = { say: "fits" | "odd" | "cannot-tell"; why: { about: Target; text: string; want: number }[] };
type Money = "billed" | "deductible" | "allowed";
type Place = 0 | 2 | 3 | 5;                              // how much of the code decides the hidden amount: nothing, D2, D27, D2740
type Node =
  | { k: "in"; f: Money } | { k: "price"; at: Place } | { k: "units"; a: Node } | { k: "share"; at: Place; a: Node }
  | { k: "+" | "-" | "min" | "max"; a: Node; b: Node };
type Sum = { node: Node; at: Place | null; kind: "price" | "share" | null; size: number };
type Known = { amount: number; right: number; seen: number };
type Rule = { sum: Sum; cut: string; known: Map<string, Known>; bits: number; tries: number; right: number; seen: number };

/** percent is kept in tenths, so 80% is 800. Half a cent rounds up. */
const part = (money: number, tenths: number) => Math.floor((money * tenths + 500) / 1000);
const mark = (p: Payment, at: Place | null) => (at === null ? "" : p.code.slice(0, at));

function value(n: Node, p: Payment, h: number): number {
  switch (n.k) {
    case "in": return p[n.f];
    case "price": return h;
    case "units": return value(n.a, p, h) * p.units;
    case "share": return part(value(n.a, p, h), h);
    case "+": return value(n.a, p, h) + value(n.b, p, h);
    case "-": return value(n.a, p, h) - value(n.b, p, h);
    case "min": return Math.min(value(n.a, p, h), value(n.b, p, h));
    case "max": return Math.max(value(n.a, p, h), value(n.b, p, h));
  }
}
const hidden = (n: Node): boolean => n.k === "price" || n.k === "share" || (n.k === "units" ? hidden(n.a) : n.k === "in" ? false : hidden(n.a) || hidden(n.b));

/** Which hidden amount would make this sum come out at `want`? Null when the payment can't tell. */
function solve(n: Node, p: Payment, want: number): number | null {
  switch (n.k) {
    case "in": return null;
    case "price": return want >= 0 ? want : null;
    case "units": return want % p.units ? null : solve(n.a, p, want / p.units);
    case "share": {
      const whole = value(n.a, p, 0);
      if (whole <= 0) return null;
      for (const step of [10, 5, 1]) { const t = Math.round((want / whole) * (1000 / step)) * step; if (t >= 0 && t <= 1000 && part(whole, t) === want) return t; }
      return null;
    }
    default: {
      const left = hidden(n.a), other = value(left ? n.b : n.a, p, 0), inner = left ? n.a : n.b;
      if (n.k === "+") return solve(inner, p, want - other);
      if (n.k === "-") return solve(inner, p, left ? want + other : other - want);
      return (n.k === "min" ? want < other : want > other) ? solve(inner, p, want) : null;
    }
  }
}

/** Every sum up to seven pieces with at most one hidden amount, the shortest first. */
function sums(target: Target): Sum[] {
  const by: Node[][] = [[], []], key = (n: Node): string => n.k === "in" ? n.f : n.k === "price" ? `$${n.at}` : n.k === "units" ? `u(${key(n.a)})` : n.k === "share" ? `%${n.at}(${key(n.a)})` : `${n.k}(${key(n.a)},${key(n.b)})`;
  const inputs: Money[] = target === "paid" ? ["allowed", "deductible", "billed"] : ["billed", "deductible"];
  for (const f of inputs) by[1].push({ k: "in", f });
  for (const at of [5, 0, 3, 2] as Place[]) by[1].push({ k: "price", at });
  for (let n = 2; n <= 5; n++) {
    const now: Node[] = [];
    for (const a of by[n - 2] ?? []) if (a.k !== "units") now.push({ k: "units", a });
    for (const a of by[n - 2] ?? []) if (!hidden(a)) for (const at of [0, 5, 3, 2] as Place[]) now.push({ k: "share", at, a });
    for (let i = 1; i < n - 1; i++) for (const a of by[i]) for (const b of by[n - 1 - i]) {
      if (hidden(a) && hidden(b)) continue;
      const ka = key(a), kb = key(b);
      if (ka === kb) continue;
      now.push({ k: "-", a, b });
      if (ka < kb) for (const k of ["min", "+", "max"] as const) now.push({ k, a, b });
    }
    by.push(now);
  }
  const place = (n: Node): Pick<Sum, "at" | "kind"> => n.k === "price" || n.k === "share" ? { at: n.at, kind: n.k } : n.k === "in" ? { at: null, kind: null } : n.k === "units" ? place(n.a) : hidden(n.a) ? place(n.a) : place(n.b);
  return by.flatMap((l, size) => l.map((node) => ({ node, size, ...place(node) })));
}
const SUMS: Record<Target, Sum[]> = { allowed: sums("allowed"), paid: sums("paid") };

/** The hidden amounts that explain the most payments, one for every place. */
function amounts(s: Sum, page: Payment[], target: Target): Map<string, Known> {
  const groups = new Map<string, Payment[]>(), out = new Map<string, Known>();
  for (const p of page) { const m = mark(p, s.at); const g = groups.get(m); if (g) g.push(p); else groups.set(m, [p]); }
  for (const [m, g] of groups) {
    const votes = new Map<number, number>();
    if (s.kind) { for (const p of g) { const h = solve(s.node, p, p[target]); if (h !== null) votes.set(h, (votes.get(h) ?? 0) + 1); } } else votes.set(0, 1);
    let best: Known | null = null;
    for (const [amount] of [...votes].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
      const right = g.reduce((t, p) => t + Number(value(s.node, p, amount) === p[target]), 0);
      if (!best || right > best.right) best = { amount, right, seen: g.length };
    }
    if (best) out.set(m, best);
  }
  return out;
}

function weigh(s: Sum, tries: number, page: Payment[], target: Target, heart: Map<number, number>, cut: string, best = Infinity): Rule | null {
  const early = cut ? page.filter((p) => p.date < cut) : [], late = cut ? page.filter((p) => p.date >= cut) : page;
  let bits = 2 + Math.log2(tries) + (cut ? Math.log2(page.length) : 0), right = 0;
  const known = amounts(s, late, target);
  for (const [part_, known_] of [[early, cut ? amounts(s, early, target) : null], [late, known]] as const) {
    if (!known_) continue;
    if (s.kind) for (const k of known_.values()) bits += s.kind === "price" ? 13 : k.amount % 10 ? 10 : 7;
    if (bits > best) return null;
    for (const p of part_) {
      const k = known_.get(mark(p, s.at));
      if (k && value(s.node, p, k.amount) === p[target]) right++; else { bits += heart.get(p[target])! + Math.log2(page.length); if (bits > best) return null; }
    }
  }
  return { sum: s, cut, known, bits, tries, right, seen: page.length };
}

const ENOUGH = 3;                                        // payments that must agree before an amount is trusted
const trusted = (k: Known | undefined): k is Known => !!k && k.right >= ENOUGH && k.right >= 0.7 * k.seen;

function study(page: Payment[], target: Target): Rule[] {
  if (page.length < 9) return [];
  const sorted = [...page].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const covered = sorted.filter((_, i) => i % 3 === 1), look = sorted.filter((_, i) => i % 3 !== 1);
  const often = new Map<number, number>(); for (const p of look) often.set(p[target], (often.get(p[target]) ?? 0) + 1);
  const heart = new Map<number, number>(); for (const p of sorted) heart.set(p[target], -Math.log2(((often.get(p[target]) ?? 0) + 0.5) / (look.length + 5000)));
  const byHeart = look.reduce((t, p) => t + heart.get(p[target])!, 0);
  let found: Rule[] = [], tries = 0;
  for (const s of SUMS[target]) {
    const r = weigh(s, ++tries, look, target, heart, "", byHeart);
    if (r) found.push(r);
  }
  found.sort((a, b) => a.bits - b.bits);
  // did it change once? Only worth asking about the best ones
  const dates = [...new Set(look.map((p) => p.date))].slice(1);
  for (const r of found.slice(0, 40)) {
    if (!r.sum.kind || r.right === r.seen) continue;
    let top: Rule | null = null;
    for (const d of dates) { const c = weigh(r.sum, r.tries, look, target, heart, d, top?.bits ?? r.bits); if (c) top = c; }
    if (top) found.push(top);
  }
  found.sort((a, b) => a.bits - b.bits);
  found = found.filter((r) => r.bits < byHeart - 8);
  const good: Rule[] = [];
  for (const r of found.slice(0, 60)) {
    if (good.length && r.bits > good[0].bits + 10) break;
    const early = r.cut ? amounts(r.sum, look.filter((p) => p.date < r.cut), target) : null;
    let tested = 0, ok = 0;
    for (const p of covered) { const k = (early && p.date < r.cut ? early : r.known).get(mark(p, r.sum.at)); if (!k || k.right < 2) continue; tested++; ok += Number(value(r.sum.node, p, k.amount) === p[target]); }
    if (tested < 4 || ok < 0.85 * tested) continue;
    good.push({ ...r, known: amounts(r.sum, sorted.filter((p) => p.date >= r.cut), target) });       // now with everything it has seen
    if (good.length === 8) break;
  }
  return good;
}

const pct = (t: number) => `${t / 10}%`;
const nice = (s: string) => s.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (x) => x.toUpperCase());

export class Learner {
  private pages = new Map<string, Payment[]>();
  private rules = new Map<string, Record<Target, Rule[]>>();
  constructor(past: Payment[]) {
    for (const p of past) if (p.units > 0) { const g = this.pages.get(p.payer); if (g) g.push(p); else this.pages.set(p.payer, [p]); }
  }
  /** One insurer at a time, and only when someone asks. */
  private about(payer: string): Record<Target, Rule[]> {
    let r = this.rules.get(payer);
    if (!r) { const page = this.pages.get(payer) ?? []; this.rules.set(payer, r = { allowed: study(page, "allowed"), paid: study(page, "paid") }); }
    return r;
  }

  /** Does a new payment fit what this insurer normally does? */
  judge(p: Payment): Verdict {
    const mine = this.about(p.payer), page = this.pages.get(p.payer) ?? [], why: Verdict["why"] = [];
    let odd = false, unsure = false;
    for (const target of ["allowed", "paid"] as const) {
      const rules = mine[target], best = rules[0], k = best?.known.get(mark(p, best.sum.at));
      if (!best || p.date < best.cut || !trusted(k) || page.filter((x) => x.code === p.code && x.date >= best.cut).length < ENOUGH) { unsure = true; continue; }
      const want = value(best.sum.node, p, k.amount);
      if (want === p[target]) continue;
      const other = rules.slice(1).some((r) => { const o = r.known.get(mark(p, r.sum.at)); return o && value(r.sum.node, p, o.amount) === p[target]; });
      if (other) { unsure = true; continue; }            // another good sum says this is fine
      odd = true;
      why.push({ about: target, text: this.explain(p, target, best, k, want), want });
    }
    return odd ? { say: "odd", why } : unsure ? { say: "cannot-tell", why: [] } : { say: "fits", why: [] };
  }

  private explain(p: Payment, target: Target, r: Rule, k: Known, want: number): string {
    const off = p[target] - want, gap = `${usd(Math.abs(off))} ${off < 0 ? "less" : "more"}`, since = r.cut ? ` since ${r.cut}` : "", count = `${k.right} of ${k.seen} earlier payments${since}`;
    const at = r.sum.at === null || r.sum.at === 0 ? "" : ` for ${p.code.slice(0, r.sum.at)}${r.sum.at < 5 ? " codes" : ""}`;
    if (target === "allowed") return r.sum.kind === "share"
      ? `${nice(p.payer)} usually allows ${pct(k.amount)} of the billed price${at} (${count}). That is ${usd(want)}, but this time it allowed ${usd(p.allowed)}, ${gap}.`
      : `${nice(p.payer)} usually allows ${usd(want)}${p.units > 1 ? ` for ${p.units} units` : ""}${at} (${count}). This time it allowed ${usd(p.allowed)}, ${gap}.`;
    return `${nice(p.payer)} usually pays ${r.sum.kind === "share" ? `${pct(k.amount)} of the allowed price${p.deductible ? " after the deductible" : ""}` : usd(want)}${at} (${count}). That is ${usd(want)}, but this time it paid ${usd(p.paid)}, ${gap}.`;
  }

  private amounts(page: Payment[], t: Record<Target, Rule[]>) {
    return [...new Set(page.map((p) => p.code))].sort().map((code) => {
      const show = (r: Rule | undefined) => { const k = r?.known.get(mark({ code } as Payment, r.sum.at)); return r?.sum.kind && trusted(k) && page.filter((x) => x.code === code && x.date >= r.cut).length >= ENOUGH ? (r.sum.kind === "share" ? pct(k.amount) : usd(k.amount)) : "?"; };
      return { code, price: show(t.allowed[0]), share: show(t.paid[0]), seen: page.filter((p) => p.code === code).length };
    });
  }

  /** What it worked out, for people. */
  notes(): { payer: string; payments: number; allowed: string; paid: string; amounts: { code: string; price: string; share: string; seen: number }[] }[] {
    const say = (n: Node): string => n.k === "in" ? n.f : n.k === "price" ? "price" : n.k === "units" ? `${say(n.a)} x units` : n.k === "share" ? `share of (${say(n.a)})` : n.k === "min" || n.k === "max" ? `${n.k === "min" ? "the smaller" : "the larger"} of ${say(n.a)} and ${say(n.b)}` : `${say(n.a)} ${n.k} ${say(n.b)}`;
    const place = (r: Rule) => (r.sum.at === null ? "" : r.sum.at === 0 ? ", one for everything" : r.sum.at === 5 ? ", one for each code" : `, one for each ${"D27".slice(0, r.sum.at)}-type group`) + (r.cut ? `, changed on ${r.cut}` : "") + ` (${r.right} of ${r.seen})`;
    return [...this.pages].map(([payer, page]) => [payer, page, this.about(payer)] as const).map(([payer, page, t]) => ({ payer, payments: page.length, amounts: this.amounts(page, t), allowed: t.allowed[0] ? say(t.allowed[0].sum.node) + place(t.allowed[0]) : "no pattern found", paid: t.paid[0] ? say(t.paid[0].sum.node) + place(t.paid[0]) : "no pattern found" }));
  }
}
