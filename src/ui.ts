/** The two screens, as plain HTML. A payment is shown the way a biller reads it: as a statement, with the wrong figure highlighted. */
import type { Finding } from "./check.ts";
import type { Adj, Line } from "./era.ts";
import type { Learner, Payment } from "./learn.ts";
import type { Item } from "./store.ts";
import { usd } from "./x12.ts";

export type PaymentRow = { id: number; payer: string; trace: string; total: number; paid_on: string | null; deposit: number | null; states: Item["state"][] };
export type LogRow = { who: string; what: string; note: string; patient: string | null };

export const h = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const name = (s: string) => s.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (x) => x.toUpperCase());
const day = (d: string | Date | null) => (d ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(d)) : "");
const n = (count: number, one: string, many = one + "s") => `${count} ${count === 1 ? one : many}`;

/** Everyday words for the procedure codes, in our own wording. */
const WORDS: [RegExp, string][] = [[/^D01/, "Exam"], [/^D02/, "X-rays"], [/^D03/, "X-rays"], [/^D11/, "Cleaning"], [/^D12/, "Fluoride"], [/^D2[1-4]/, "Filling"], [/^D27/, "Crown"], [/^D29/, "Core buildup"], [/^D33/, "Root canal"], [/^D43/, "Deep cleaning"], [/^D49/, "Gum maintenance"], [/^D71/, "Extraction"], [/^D72/, "Surgical extraction"]];
const word = (code: string) => WORDS.find(([r]) => r.test(code))?.[1] ?? "Procedure";

const pr = (a: Adj[]) => a.filter((x) => x.group === "PR").reduce((t, x) => t + x.amount, 0);
const cells = (l: Line) => ({ billed: l.charge, allowed: l.paid + pr(l.adj.filter((x) => ["1", "2", "3"].includes(x.reason))), paid: l.paid, patient: pr(l.adj) });

/** A few words for the list. The full sentence is one click away. */
function headline(i: Item): string {
  const f = i.findings.find((x) => x.level === "hold") ?? i.findings.find((x) => x.level === "review");
  if (!f) return i.state === "held" ? "Waiting for the bank" : "";
  const w = f.line ? word(f.line) : "", gap = f.gap ? usd(Math.abs(f.gap)) : "", way = (f.gap ?? 0) >= 0 ? "under" : "over";
  switch (f.code) {
    case "unusual": return `${w} ${f.col === "paid" ? "paid" : "allowed"} ${gap} ${way} usual`;
    case "underpaid": case "overpaid": return `${w} ${gap} ${way} contract`;
    case "not-paid": return w ? `${w} not paid` : "Not paid";
    case "part-refused": return `${w || "Claim"} cut by ${gap || "the payer"}`;
    case "changed-procedure": return `${w} code changed by the payer`;
    case "billed-to-patient": return `Patient charged ${gap} too much`;
    case "reversal": return "Payer is taking this back";
    case "replacement": return "Replaces the payment taken back";
    case "unknown-claim": return "No claim with this number";
    case "wrong-patient": return "Different patient";
    case "paid-before": return "Already paid";
    case "estimate": return "Estimate, not a payment";
    case "claim-math": case "line-math": case "lines-total": return "Does not add up";
    default: return f.text.split(". ")[0].replace(/\.$/, "");
  }
}

const icon = {
  review: `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="3" class="hl"/></svg>`,
  held: `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.2 2h5.6L14 5.2v5.6L10.8 14H5.2L2 10.8V5.2z" class="stop"/></svg>`,
  posted: `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5" class="tick"/></svg>`,
  "follow-up": `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" class="ring"/></svg>`,
};
const STATE = { review: "Needs a decision", held: "On hold", posted: "Posted", "follow-up": "In follow-up" };

const CSS = `@font-face{font-family:Inter;src:url(/inter.woff2) format("woff2");font-weight:100 900;font-display:swap}
:root{color-scheme:light dark;--bg:#eef0f2;--pane:#fff;--ink:#14161a;--dim:#5b616b;--line:#dfe2e6;--soft:#f6f7f8;--hl:#ffe03d;--hlink:#14161a;--stop:#c4281c;--btn:#14161a;--btnink:#fff}
@media(prefers-color-scheme:dark){:root{--bg:#0e0f12;--pane:#17191d;--ink:#eceef1;--dim:#9aa1ac;--line:#2b2f36;--soft:#1d2025;--stop:#ff7a6e;--btn:#eceef1;--btnink:#14161a}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--bg);color:var(--ink);font:400 15px/1.5 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}
a{color:inherit}h1,h2,h3,p{margin:0}h1{font-size:15px;font-weight:600}h2{font-size:28px;line-height:1.15;font-weight:600;letter-spacing:-.02em;text-wrap:balance}h3{font-size:15px;font-weight:600}.dim{color:var(--dim)}.r{text-align:right}
.bar{display:flex;align-items:center;gap:8px 28px;flex-wrap:wrap;padding:14px 24px;border-bottom:1px solid var(--line);background:var(--pane)}.bar nav{display:flex;gap:4px}.bar nav a{padding:6px 12px;border-radius:7px;text-decoration:none;color:var(--dim)}.bar nav a:hover{color:var(--ink)}.bar nav a[aria-current]{background:var(--soft);color:var(--ink);font-weight:500}.bar .sum{margin-left:auto}
.cols{display:grid;grid-template-columns:296px minmax(0,1fr);align-items:start}.rail{padding:20px 12px 40px 16px;position:sticky;top:0}.rail h3{padding:0 12px;margin:0 0 6px;font-size:13px;font-weight:500;color:var(--dim)}.rail h3:not(:first-child){margin-top:24px}
.pay{display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:11px 12px;border-radius:9px;text-decoration:none}.pay:hover{background:color-mix(in srgb,var(--pane) 60%,transparent)}.pay[aria-current]{background:var(--pane);box-shadow:0 1px 2px #0000001a}.pay b{font-weight:500}.pay .dim{font-size:13px}.pay>:nth-child(even){text-align:right}
.seg{grid-column:1/-1;display:flex;gap:3px;margin-top:6px}.seg i{height:5px;flex:1;border-radius:2px;background:var(--ink);opacity:.28}.seg .review{background:var(--hl);opacity:1;box-shadow:inset 0 0 0 1px #0000002e}.seg .held{background:var(--stop);opacity:1}.seg .follow-up{background:none;opacity:1;box-shadow:inset 0 0 0 1px var(--dim)}
main{padding:28px 32px 80px;background:var(--pane);min-height:calc(100vh - 62px);border-left:1px solid var(--line)}main>*{max-width:940px}
.head{display:flex;justify-content:space-between;align-items:baseline;gap:4px 24px;flex-wrap:wrap}.sumline{display:flex;gap:4px 10px;flex-wrap:wrap;align-items:center;margin-top:8px;color:var(--dim)}.sumline b{color:var(--ink);font-weight:500}
.i{width:16px;height:16px;flex:none}.hl{fill:var(--hl);stroke:#0000003d}.stop{fill:none;stroke:var(--stop);stroke-width:2}.tick{fill:none;stroke:var(--dim);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.ring{fill:none;stroke:var(--dim);stroke-width:1.75}
.alert{margin-top:18px;padding:16px 18px;border:1px solid var(--stop);border-radius:10px;display:flex;gap:12px 20px;justify-content:space-between;align-items:center;flex-wrap:wrap}.alert strong{font-weight:600;color:var(--stop);display:block}
.say{margin:0 0 18px;padding:10px 14px;background:var(--soft);border-radius:8px}.list{margin-top:24px;border-top:1px solid var(--line)}details.c{border-bottom:1px solid var(--line)}
summary{list-style:none;cursor:pointer}summary::-webkit-details-marker{display:none}.c>summary{display:grid;grid-template-columns:16px minmax(130px,200px) minmax(0,1fr) auto;gap:14px;align-items:center;padding:14px 8px;margin:0 -8px;border-radius:8px}.c>summary:hover{background:var(--soft)}.c>summary b{font-weight:500}.c[open]>summary b{font-weight:600}
.in{padding:6px 0 28px 30px}.why{max-width:66ch}.why p+p{margin-top:4px}.why strong{font-weight:500}.why+.why{margin-top:12px}.two{display:grid;grid-template-columns:minmax(0,1fr) 272px;gap:28px;margin-top:18px;align-items:start}.two.one{grid-template-columns:minmax(0,1fr)}
.wide{overflow-x:auto}table{border-collapse:collapse;width:100%}th{font-weight:400;font-size:13px;color:var(--dim);text-align:right;padding:0 0 8px 16px;white-space:nowrap}td{text-align:right;padding:10px 0 10px 16px;border-top:1px solid var(--line);vertical-align:top;white-space:nowrap}th:first-child,td:first-child{text-align:left;padding-left:0}td small{display:block;font-size:13px;color:var(--dim)}
mark{background:var(--hl);color:var(--hlink);font-weight:600;padding:2px 6px;margin:-2px -6px;border-radius:3px 6px 4px 5px;-webkit-box-decoration-break:clone;box-decoration-break:clone}
figure{margin:0;background:var(--soft);border-radius:10px;padding:14px 16px 12px}figcaption{font-size:13px;color:var(--dim);margin-bottom:6px}figure svg{display:block;width:100%;height:auto;overflow:visible}figure text,.spark text{font:500 12px Inter,system-ui,sans-serif;fill:var(--ink)}figure .soft{fill:var(--dim);font-weight:400}.dot{fill:var(--ink);opacity:.45}.base{stroke:var(--ink);stroke-dasharray:3 4;opacity:.5}.now{fill:var(--hl);stroke:var(--ink);stroke-width:1.75}.drop{stroke:var(--ink);stroke-width:1.25}.solid{fill:var(--ink)}.miss{fill:var(--hl);stroke:var(--ink);stroke-width:1.25}
form.act{display:flex;gap:8px;flex-wrap:wrap;margin-top:20px}input,button{font:inherit;color:inherit;height:40px;border-radius:8px;border:1px solid var(--line);background:var(--pane);padding:0 13px}input{min-width:0;flex:1 1 130px}input[name=note]{flex:4 1 300px}input::placeholder{color:var(--dim)}button{cursor:pointer;font-weight:500;white-space:nowrap}button:hover{border-color:var(--dim)}button.go{background:var(--btn);border-color:var(--btn);color:var(--btnink)}button.go:hover{opacity:.88}:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.more{margin-top:28px}.more>summary{display:inline-block;color:var(--dim);padding:4px 0;text-decoration:underline;text-underline-offset:3px}.more>summary:hover{color:var(--ink)}.more td,.more th{text-align:left}.more td{white-space:normal}
.solo{border-left:0;min-height:0}.solo>*{margin-inline:auto}.solo .why{max-width:940px}.solo .why span{display:block;max-width:66ch}.solo section{margin-top:36px}.share{display:inline-block;width:72px;height:7px;border-radius:2px;background:var(--line);vertical-align:middle;margin-right:10px;overflow:hidden}.share i{display:block;height:100%;background:var(--ink)}.spark{width:130px;height:22px;vertical-align:middle;overflow:visible}
@media(max-width:1180px){.two{grid-template-columns:minmax(0,1fr)}.two figure{max-width:420px}}
@media(max-width:760px){.cols{grid-template-columns:minmax(0,1fr)}.rail{position:static;padding:12px;display:flex;gap:4px;overflow-x:auto}.rail h3{display:none}.pay{flex:0 0 216px}main{padding:22px 16px 60px;border-left:0;border-top:1px solid var(--line)}.bar{padding:12px 16px}.bar .sum{margin-left:0;flex-basis:100%}h2{font-size:24px}.c>summary{grid-template-columns:16px minmax(0,1fr) auto}.c>summary .what{grid-column:2/-1;grid-row:2;margin-top:-10px}.in{padding-left:0}th{white-space:normal;vertical-align:bottom}th,td{padding-left:8px;font-size:13px}td small{font-size:12px}.spark{width:80px}}`;

const shell = (title: string, tab: "payments" | "prices", sum: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${h(title)}</title><style>${CSS}</style></head><body>
<header class="bar"><h1>Riverside Dental</h1><nav aria-label="Main"><a href="/"${tab === "payments" ? ' aria-current="page"' : ""}>Payments</a><a href="/usual"${tab === "prices" ? ' aria-current="page"' : ""}>Usual prices</a></nav><p class="sum dim">${sum}</p></header>${body}</body></html>`;

/** Earlier payments as dots, this one highlighted. The gap is the whole story, so it is what gets drawn. */
function dots(f: Finding, now: number, line: Payment[], payer: string): string {
  const share = f.col === "paid", val = (p: Payment) => (share ? (p.allowed - p.deductible > 0 ? (100 * p.paid) / (p.allowed - p.deductible) : 0) : p.allowed / p.units);
  const old = line.slice(-16).map(val), units = 1, want = share ? 100 * (f.want! / (now || 1)) : f.want! / units, got = share ? 100 * ((f.want! - f.gap!) / (now || 1)) : now;
  const show = (v: number) => (share ? `${Math.round(v)}%` : usd(Math.round(v))), lo = Math.min(...old, want, got), hi = Math.max(...old, want, got), pad = (hi - lo || hi * 0.1 || 1) * 0.35;
  const y = (v: number) => 104 - ((v - lo + pad) / (hi - lo + 2 * pad)) * 92, x = (i: number) => 8 + (i * 250) / Math.max(1, old.length), X = x(old.length), up = got < want;
  return `<figure><figcaption>${h(word(f.line!))} at ${h(name(payer))}: last ${n(old.length, "payment")}, then this one</figcaption><svg viewBox="0 0 272 116" role="img" aria-label="Usually ${show(want)}. This time ${show(got)}."><line class="base" x1="4" x2="${X}" y1="${y(want)}" y2="${y(want)}"/>${old.map((v, i) => `<circle class="dot" cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="4"/>`).join("")}<line class="drop" x1="${X}" x2="${X}" y1="${y(want)}" y2="${y(got)}"/><circle class="now" cx="${X}" cy="${y(got)}" r="7"/><text x="4" y="${y(want) + (up ? -12 : 22)}">Usually ${show(want)}</text><text x="${X - 14}" y="${y(got) + 4}" text-anchor="end">${show(got)}</text></svg></figure>`;
}
/** Contract price against what was allowed. */
function missing(f: Finding): string {
  const want = f.want!, got = want - f.gap!, top = Math.max(want, got), w = (v: number) => (v / top) * 264;
  return f.gap! > 0 ? `<figure><figcaption>Contract price for this ${h(word(f.line!).toLowerCase())}: ${usd(want)}</figcaption><svg viewBox="0 0 272 66" role="img" aria-label="${usd(got)} allowed, ${usd(f.gap!)} missing"><rect class="solid" x="1" y="8" width="${w(got).toFixed(1)}" height="24" rx="3"/><rect class="miss" x="${(w(got) + 3).toFixed(1)}" y="8" width="${Math.max(6, w(want) - w(got) - 3).toFixed(1)}" height="24" rx="3"/><text x="1" y="54">${usd(got)} allowed</text><text x="268" y="54" text-anchor="end">${usd(f.gap!)} missing</text></svg></figure>` : "";
}

function statement(i: Item): string {
  const c = i.payload, bad = i.findings.filter((f) => f.level !== "note" && f.line);
  if (!c.lines.length) return "";
  const cell = (l: Line, col: "billed" | "allowed" | "paid" | "patient") => {
    const v = cells(l)[col], f = bad.find((x) => x.line === l.code && x.col === col);
    return f ? `<mark>${usd(v)}</mark>${f.want !== undefined ? `<small>${f.code === "unusual" ? "usually" : "should be"} ${usd(f.want)}</small>` : ""}` : usd(v);
  };
  return `<div class="wide"><table><thead><tr><th scope="col">Procedure</th><th scope="col">Billed</th><th scope="col">Allowed</th><th scope="col">Insurer paid</th><th scope="col">Patient owes</th></tr></thead><tbody>${c.lines.map((l) => {
    const f = bad.find((x) => x.line === l.code && x.col === "code");
    return `<tr><td>${h(word(l.code))}<small>${f ? `<mark>${h(l.code)}</mark>${l.billedCode && l.billedCode !== l.code ? ` was ${h(l.billedCode)}` : ""}` : h(l.code)}${l.units > 1 ? ` x${l.units}` : ""}</small></td><td>${cell(l, "billed")}</td><td>${cell(l, "allowed")}</td><td>${cell(l, "paid")}</td><td>${cell(l, "patient")}</td></tr>`;
  }).join("")}</tbody></table></div>`;
}

function claim(i: Item, all: Item[], who: string, stopped: boolean, open: boolean, past: Payment[], payer: string): string {
  const pair = all.find((o) => o.control === i.control && o.id !== i.id), follows = !!pair && i.status !== "22" && pair.status === "22", hold = i.findings.some((f) => f.level === "hold");
  const f = i.findings.find((x) => x.level !== "note" && x.want !== undefined && x.line), line = f && i.payload.lines.find((l) => l.code === f.line), like = f ? past.filter((p) => p.code === f.line && p.date <= String(line?.date ?? "9")) : [];
  const chart = f && line ? (f.code === "unusual" && like.length >= 3 ? dots(f, f.col === "paid" ? cells(line).allowed - pr(line.adj.filter((x) => x.reason === "1")) : cells(line).allowed / line.units, like, payer) : f.code === "underpaid" ? missing(f) : "") : "";
  const chase = i.findings.some((x) => ["not-paid", "part-refused", "underpaid", "unusual", "billed-to-patient", "missing-line", "changed-procedure"].includes(x.code));
  const post = !stopped && !hold && !follows ? `<button${chase ? "" : ' class="go"'} name="do" value="approve">${i.status === "22" && pair ? "Post both" : "Post as sent"}</button>` : "", later = `<button${chase || !post ? ' class="go"' : ""} name="do" value="follow">Follow up</button>`;
  const act = (i.state === "review" && !follows) || (i.state === "held" && hold) ? `<form class="act" method="post" action="/claim/${i.id}"><input name="who" aria-label="Your name" placeholder="Your name" value="${h(who)}" required maxlength="60" autocomplete="name"><input name="note" aria-label="Reason or next step" placeholder="${chase ? "What happens next" : "Why this is right"}" required maxlength="300" autocomplete="off">${chase ? later + post : post + later}</form>` : "";
  const what = headline(i), amount = i.status === "22" ? `-${usd(-i.paid)}` : usd(i.paid);
  return `<details class="c" name="claim"${open ? " open" : ""}><summary>${icon[i.state]}<b>${h(name(i.patient))}</b><span class="what${i.state === "review" || hold ? "" : " dim"}">${h(i.state === "review" || i.state === "held" ? what : STATE[i.state] + (what ? `: ${what.charAt(0).toLowerCase()}${what.slice(1)}` : ""))}</span><span class="r">${amount}</span></summary>
<div class="in">${i.findings.map((x) => `<div class="why"><p>${x.level === "note" ? h(x.text) : `<strong>${h(x.text)}</strong>`}</p><p class="dim">${h(x.next)}</p></div>`).join("")}${follows && i.state === "review" ? `<p class="dim">Use "Post both" on the line above.</p>` : ""}<div class="two${chart ? "" : " one"}">${statement(i)}${chart}</div>${act}<p class="dim" style="margin-top:14px;font-size:13px">Claim ${h(i.control)}, visit ${day(i.visit)}</p></div></details>`;
}

export function paymentsPage(o: { rows: PaymentRow[]; id?: number; items: Item[]; findings: Finding[]; log: LogRow[]; past: Payment[]; who: string; msg: string; chase: number }): string {
  const cur = o.rows.find((r) => r.id === o.id), busy = (r: PaymentRow) => r.states.some((s) => s === "review" || s === "held"), stopped = o.findings.some((f) => f.level === "hold");
  const waiting = o.rows.reduce((t, r) => t + r.states.filter((s) => s === "review" || s === "held").length, 0);
  const link = (r: PaymentRow) => { const w = r.states.filter((s) => s === "review" || s === "held").length, f = r.states.filter((s) => s === "follow-up").length; return `<a class="pay" href="/?r=${r.id}"${r.id === o.id ? ' aria-current="page"' : ""}><b>${h(name(r.payer))}</b><span>${usd(r.total)}</span><span class="dim">${day(r.paid_on)}</span><span class="dim">${w ? `${w} to check` : f ? `${f} in follow-up` : "done"}</span><span class="seg" aria-hidden="true">${r.states.map((s) => `<i class="${s}"></i>`).join("")}</span></a>`; };
  const need = o.rows.filter(busy), done = o.rows.filter((r) => !busy(r)), sorted = [...o.items].sort((a, b) => Number(b.state === "review" || b.state === "held") - Number(a.state === "review" || a.state === "held") || a.seq - b.seq);
  const first = sorted.find((i) => i.state === "review" || i.state === "held"), claims = o.items.reduce((t, i) => t + i.paid, 0);
  const body = cur ? `${o.msg ? `<p class="say" role="status">${h(o.msg)}</p>` : ""}<div class="head"><h2>${h(name(cur.payer))}</h2><h2>${usd(cur.total)}</h2></div>
<p class="sumline">${cur.deposit === cur.total && !stopped ? icon.posted : ""}<span>Bank <b>${cur.deposit === null ? "nothing yet" : usd(cur.deposit)}</b></span><span>File <b>${usd(cur.total)}</b></span><span>${n(o.items.length, "claim")} <b>${usd(claims)}</b></span><span>Trace ${h(cur.trace)}</span></p>
${o.findings.map((f) => `<div class="${f.level === "hold" ? "alert" : "say"}"><p>${f.level === "hold" ? `<strong>${h(f.text)}</strong>` : h(f.text)} <span class="dim">${h(f.next)}</span></p>${f.level === "hold" ? `<form method="post" action="/remit/${cur.id}" style="display:flex;gap:8px">${f.code === "no-deposit" ? `<button class="go" name="do" value="deposit">Deposit arrived (demo)</button>` : ""}<button name="do" value="recheck">Check again</button></form>` : ""}</div>`).join("")}
<div class="list">${sorted.map((i) => claim(i, o.items, o.who, stopped, i === first, o.past, cur.payer)).join("")}</div>
<details class="more"><summary>Who did what</summary><div class="wide" style="margin-top:10px"><table><thead><tr><th>What</th><th>Patient</th><th>Who</th><th>Note</th></tr></thead><tbody>${o.log.map((l) => `<tr><td>${h(l.what)}</td><td>${h(l.patient ? name(l.patient) : "")}</td><td>${h(l.who)}</td><td>${h(l.note)}</td></tr>`).join("")}</tbody></table></div></details>` : `<h2>No payments yet</h2><p class="dim">Load a payment file to start.</p>`;
  return shell("Insurance payments", "payments", waiting ? `${n(waiting, "claim")} to check${o.chase > 0 ? `, ${usd(o.chase)} to chase` : ""}. Made-up patients.` : "Nothing to check. Made-up patients.",
    `<div class="cols"><nav class="rail" aria-label="Payments">${need.length ? `<h3>To check</h3>${need.map(link).join("")}` : ""}${done.length ? `<h3>Done</h3>${done.map(link).join("")}` : ""}</nav><main>${body}</main></div>`);
}

export function pricesPage(notes: ReturnType<Learner["notes"]>, contract: Set<string>, past: Payment[]): string {
  const spark = (payer: string, code: string) => { const v = past.filter((p) => p.payer === payer && p.code === code).slice(-14).map((p) => p.allowed / p.units), lo = Math.min(...v), hi = Math.max(...v); return `<svg class="spark" viewBox="0 0 130 22" aria-hidden="true">${v.map((a, i) => `<circle class="dot" cx="${126 - (v.length - 1 - i) * 9}" cy="${hi === lo ? 11 : 18 - ((a - lo) / (hi - lo)) * 14}" r="3"/>`).join("")}</svg>`; };
  const total = notes.reduce((t, x) => t + x.payments, 0);
  return shell("Usual prices", "prices", `Worked out from ${total} past payment lines.`, `<main class="solo"><h2>What each insurer usually pays</h2><p class="dim why" style="margin-top:8px"><span>Nobody typed these in. They come from the office's own past payments. A price appears once an insurer has paid for that procedure at least three times.</span></p>
${[...notes].sort((a, b) => b.payments - a.payments).map((x) => { const known = x.amounts.filter((a) => a.price !== "?" || a.share !== "?"), quiet = x.amounts.length - known.length; return `<section><div class="head"><h3>${h(name(x.payer))}</h3><p class="dim">${n(x.payments, "line")}. ${contract.has(x.payer) ? "Contract entered, so its prices come first." : "No contract entered."}</p></div>${known.length ? `<div class="wide" style="margin-top:12px"><table><thead><tr><th scope="col">Procedure</th><th scope="col">Usual price</th><th scope="col">Insurer pays</th><th scope="col">Past prices</th></tr></thead><tbody>${known.map((a) => `<tr><td>${h(word(a.code))}<small>${h(a.code)}</small></td><td>${h(a.price)}</td><td>${a.share === "?" ? "?" : `<span class="share"><i style="width:${h(a.share)}"></i></span>${h(a.share)}`}</td><td>${spark(x.payer, a.code)}</td></tr>`).join("")}</tbody></table></div>${quiet ? `<p class="dim" style="margin-top:10px">Too few payments to say for ${n(quiet, "other procedure")}.</p>` : ""}` : `<p class="dim" style="margin-top:6px">Too few payments so far to say anything.</p>`}</section>`; }).join("")}</main>`);
}
