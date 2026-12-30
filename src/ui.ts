/** The screens, as plain HTML: an inbox of claims. The open one is shown as a statement, with the wrong figure highlighted. */
import type { Finding } from "./check.ts";
import type { Adj, Line } from "./era.ts";
import type { Learner, Payment } from "./learn.ts";
import type { Item } from "./store.ts";
import { usd } from "./x12.ts";

export type State = Item["state"];
export type Row = Item & { payer: string; trace: string; total: number; paid_on: string | null; deposit: number | null };
export type LogRow = { who: string; what: string; note: string };
export type View = "check" | "follow" | "posted";
export type Query = { view: View; payer: string; q: string };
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
    case "unusual": return `${w} ${gap} ${way} usual`;
    case "underpaid": case "overpaid": return `${w} ${gap} ${way} contract`;
    case "not-paid": return w ? `${w} not paid` : "Not paid";
    case "part-refused": return `${w || "Claim"} cut by ${gap || "the payer"}`;
    case "changed-procedure": return `${w} code changed by the payer`;
    case "billed-to-patient": return `Patient charged ${gap} too much`;
    case "reversal": return "Payer is taking this back";
    case "replacement": return "New amount after take-back";
    case "unknown-claim": return "No claim with this number";
    case "wrong-patient": return "Different patient";
    case "paid-before": return "Already paid";
    case "estimate": return "Estimate, not a payment";
    case "claim-math": case "line-math": case "lines-total": return "Does not add up";
    default: return f.text.split(". ")[0].replace(/\.$/, "");
  }
}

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

const svg = (d: string, extra = "") => `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"${extra}><path d="${d}"/></svg>`;
const icon = {
  inbox: svg("M2 9h3.2l1 1.8h3.6l1-1.8H14M2 9l1.8-5.2A1 1 0 0 1 4.7 3h6.6a1 1 0 0 1 .9.8L14 9v3a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"),
  follow: svg("M6.5 3.5 2.5 7l4 3.5M2.5 7h6a4.5 4.5 0 0 1 4.5 4.5v1"),
  done: svg("M3 8.5 6.4 12 13 4.5"),
  price: svg("M8.6 2H13a1 1 0 0 1 1 1v4.4a1 1 0 0 1-.3.7l-5.6 5.6a1 1 0 0 1-1.4 0L2.3 9.3a1 1 0 0 1 0-1.4l5.6-5.6a1 1 0 0 1 .7-.3zM11 5h.01"),
  bank: svg("M2.5 6 8 2.5 13.5 6zM4 6v5.5M8 6v5.5M12 6v5.5M2.5 13.5h11"),
  search: svg("M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.8 10.8 14 14"),
  back: svg("M10 3 5 8l5 5"),
};
const HUES = ["#7c5cf5", "#e5487f", "#0d9f8f", "#f0781e", "#2f7bf6", "#c2920a", "#12a5cf"];
const hue = (s: string) => HUES[[...s].reduce((t, c) => (t * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length];
const initials = (s: string) => name(s).split(" ").map((w) => w[0]).slice(0, 2).join("");
const face = (payer: string, state?: State) => `<span class="face" style="--h:${hue(payer)}" aria-hidden="true">${h(initials(payer))}${state ? `<i class="${state}">${state === "posted" ? `<svg viewBox="0 0 10 10"><path d="M2.2 5.2 4.3 7.3 8 3"/></svg>` : ""}</i>` : ""}</span>`;
const STATE: Record<State, string> = { review: "Needs a decision", held: "On hold", posted: "Posted", "follow-up": "In follow-up" };
const link = (q: Partial<Query> & { i?: number }) => { const p = new URLSearchParams(); if (q.view && q.view !== "check") p.set("view", q.view); if (q.payer) p.set("payer", q.payer); if (q.q) p.set("q", q.q); if (q.i) p.set("i", String(q.i)); const s = p.toString(); return h(s ? `/?${s}` : "/"); };
export const inView = (v: View, s: State) => (v === "check" ? s === "review" || s === "held" : v === "follow" ? s === "follow-up" : s === "posted");

const CSS = `@font-face{font-family:Inter;src:url(/inter.woff2) format("woff2");font-weight:100 900;font-display:swap}
:root{color-scheme:light dark;--pane:#fff;--side:#fafbfc;--soft:#f5f6f8;--sel:#f1f3f6;--ink:#152641;--dim:#667085;--line:#e8eaee;--accent:#136cfc;--accentsoft:#e7f0fe;--hl:#ffe14d;--hlink:#152641;--stop:#c92a2a;--stopsoft:#fdeeee;--card:0 0 0 1px #1526410f,0 1px 2px #1526410f;--dark:linear-gradient(#3a3d44,#0f1013);--darkink:#fff;--darkedge:inset 0 0 0 1px #000,inset 0 1px #ffffff40,0 1px 2px #1526414d;--light:linear-gradient(#fff,#f1f4f9);--lightedge:inset 0 0 0 1px #1526411f,inset 0 1px #fff,0 1px 2px #15264114}
@media(prefers-color-scheme:dark){:root{--pane:#14181f;--side:#101319;--soft:#0f1217;--sel:#1e242e;--ink:#e7ebf2;--dim:#98a2b3;--line:#242a34;--accent:#6ea4ff;--accentsoft:#1a2a47;--stop:#ff8a80;--stopsoft:#351b1d;--card:0 0 0 1px #ffffff12;--dark:linear-gradient(#fff,#dfe4ec);--darkink:#10141b;--darkedge:inset 0 1px #fff,0 1px 2px #0006;--light:linear-gradient(#272e39,#1f252f);--lightedge:inset 0 0 0 1px #ffffff1a,inset 0 1px #ffffff14}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--pane);color:var(--ink);font:400 14px/1.5 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}a{color:inherit;text-decoration:none}h1,h2,h3,p{margin:0}.dim{color:var(--dim)}
.i{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.app{display:grid;grid-template-columns:232px 344px minmax(0,1fr);height:100vh;height:100dvh}.app>*{min-height:0;overflow-y:auto;border-right:1px solid var(--line)}.app>:last-child{border:0}
.side{background:var(--side);padding:18px 12px;display:flex;flex-direction:column;gap:2px}.brand{display:flex;gap:10px;align-items:center;font-weight:600;font-size:15px;padding:0 8px 14px}.brand em{font-style:normal}.brand span{width:28px;height:28px;border-radius:8px;background:var(--accent);color:#fff;display:grid;place-items:center}@media(prefers-color-scheme:dark){.brand span{color:#10141b}}
.side a{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:8px;color:var(--dim);font-weight:500}.side a:hover{color:var(--ink);background:var(--sel)}.side a[aria-current]{background:var(--pane);color:var(--ink);box-shadow:var(--card)}.side a[aria-current] .i{color:var(--accent)}.side a b{margin-left:auto;font-weight:500;color:var(--dim)}.side h3{font-size:12px;font-weight:500;color:var(--dim);padding:0 10px;margin:20px 0 4px}
.mini{width:16px;height:16px;border-radius:5px;background:var(--h);flex:none}.chase{margin-top:auto;padding:14px;border-radius:12px;background:var(--pane);box-shadow:var(--card)}.chase strong{display:block;font-size:20px;font-weight:600;letter-spacing:-.02em;line-height:1.3}
.listcol{padding:18px 0 24px}.listcol header{padding:0 18px 12px}.listcol h1{font-size:17px;font-weight:600;letter-spacing:-.01em}.search{display:flex;align-items:center;gap:8px;margin:0 18px 8px;padding:0 11px;height:36px;border-radius:9px;background:var(--soft);box-shadow:inset 0 0 0 1px var(--line);color:var(--dim)}.search input{border:0;background:none;flex:1;min-width:0;font:inherit;color:var(--ink);outline:0}.search:focus-within{box-shadow:inset 0 0 0 2px var(--accent)}
.row{display:grid;grid-template-columns:38px minmax(0,1fr) auto;gap:0 12px;align-items:center;padding:12px 18px}.row:hover{background:var(--soft)}.row[aria-current]{background:var(--sel)}.row b{font-weight:600;font-size:14px}.row b,.row .t{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.row .t{display:block;color:var(--dim);font-size:13px}.row .n{text-align:right;font-weight:500}.row .n small{display:block;font-weight:400;font-size:12px;color:var(--dim)}
.face{position:relative;width:38px;height:38px;border-radius:50%;background:color-mix(in srgb,var(--h) 16%,var(--pane));color:color-mix(in srgb,var(--h) 78%,var(--ink));display:grid;place-items:center;font-weight:600;font-size:13px}.face i{position:absolute;right:-3px;bottom:-3px;width:15px;height:15px;border-radius:50%;border:2.5px solid var(--pane);background:var(--hl)}.face .held{background:var(--stop)}.face .follow-up{background:var(--accent)}.face .posted{background:#16a36a;display:grid;place-items:center}.face i svg{width:9px;fill:none;stroke:#fff;stroke-width:1.8}
.detail{display:flex;flex-direction:column;background:var(--soft)}.top{display:flex;align-items:center;gap:14px;padding:14px 24px;background:var(--pane);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:1}.top h2{font-size:16px;font-weight:600;letter-spacing:-.01em}.top .amt{margin-left:auto;text-align:right}.top .amt b{font-size:17px;font-weight:600;letter-spacing:-.01em}.up{display:none}
.scroll{padding:22px 24px 28px;display:grid;gap:14px;align-content:start;flex:1}.card{background:var(--pane);border-radius:14px;box-shadow:var(--card);padding:18px 20px;min-width:0}.card h3{font-size:13px;font-weight:500;color:var(--dim);margin-bottom:10px}.reason{font-size:16px;line-height:1.5;font-weight:500;max-width:62ch;text-wrap:pretty}.reason+p{margin-top:6px}.reason~.reason{margin-top:16px}.hold{background:var(--stopsoft);box-shadow:none}.hold .reason{color:var(--stop)}
.pair{display:grid;grid-template-columns:minmax(0,1fr) 316px;gap:14px;align-items:stretch}.pair.one{grid-template-columns:minmax(0,1fr)}.wide{overflow-x:auto}table{border-collapse:collapse;width:100%}th{font-weight:400;font-size:13px;color:var(--dim);text-align:right;padding:0 0 8px 14px;white-space:nowrap}td{text-align:right;padding:11px 0 11px 14px;border-top:1px solid var(--line);vertical-align:top;white-space:nowrap}tbody tr:last-child td{padding-bottom:2px}th:first-child,td:first-child{text-align:left;padding-left:0}td small{display:block;font-size:12.5px;color:var(--dim)}
mark{background:var(--hl);color:var(--hlink);font-weight:600;padding:2px 6px;margin:-2px -6px;border-radius:5px}figure{margin:0}figcaption{font-size:13px;font-weight:500;color:var(--dim);margin-bottom:8px}figure svg{display:block;width:100%;height:auto;overflow:visible}figure text{font:500 12px Inter,system-ui,sans-serif;fill:var(--ink)}.dot{fill:var(--accent);opacity:.55}.base{stroke:var(--accent);stroke-dasharray:3 4;opacity:.6}.now{fill:var(--hl);stroke:var(--ink);stroke-width:1.75}.drop{stroke:var(--ink);stroke-width:1.25}.solid{fill:var(--accent)}.miss{fill:var(--hl);stroke:var(--ink);stroke-width:1.25}
.money{display:flex;gap:10px 28px;flex-wrap:wrap;align-items:center}.money div span{display:block;font-size:13px;color:var(--dim)}.money div b{font-weight:600}.money .ok{margin-left:auto;display:flex;gap:7px;align-items:center;color:#12805a;font-weight:500}@media(prefers-color-scheme:dark){.money .ok{color:#5fd3a5}}
.log{display:grid;gap:10px}.log p{display:grid;grid-template-columns:16px minmax(0,1fr);gap:10px}.log .i{margin-top:3px;color:var(--dim)}
.decide{position:sticky;bottom:0;background:var(--pane);border-top:1px solid var(--line);padding:14px 24px;display:flex;gap:10px;flex-wrap:wrap}.decide input{font:inherit;color:inherit;height:40px;border-radius:9px;border:1px solid var(--line);background:var(--soft);padding:0 13px;min-width:0;flex:1 1 120px}.decide input[name=note]{flex:4 1 240px}.decide .go{order:1}.decide input:focus{outline:2px solid var(--accent);outline-offset:-1px}input::placeholder{color:var(--dim);opacity:1}
button{font:inherit;font-weight:500;height:40px;padding:0 16px;border:0;border-radius:9px;cursor:pointer;white-space:nowrap;background:var(--light);box-shadow:var(--lightedge);color:var(--ink)}button.go{background:var(--dark);box-shadow:var(--darkedge);color:var(--darkink)}button:hover{filter:brightness(1.06)}button:active{transform:translateY(1px)}.btns{display:flex;gap:10px;margin-top:14px}
.toast{position:fixed;left:250px;bottom:20px;z-index:2;background:var(--pane);border-radius:12px;box-shadow:0 0 0 1px #15264112,0 14px 34px #15264126;padding:13px 18px;display:flex;gap:10px;align-items:center;font-weight:500;max-width:308px;animation:in .28s cubic-bezier(.2,.9,.3,1)}.toast .i{color:var(--accent)}@keyframes in{from{opacity:0;transform:translateY(8px)}}@media(prefers-reduced-motion:reduce){.toast{animation:none}}
.empty{display:grid;place-items:center;text-align:center;padding:48px 24px;color:var(--dim);flex:1}.empty b{display:block;color:var(--ink);font-size:16px;font-weight:600;margin-bottom:4px}.share{display:inline-block;width:64px;height:6px;border-radius:3px;background:var(--sel);vertical-align:middle;margin-right:10px;overflow:hidden}.share i{display:block;height:100%;background:var(--accent)}.spark{width:120px;height:20px;vertical-align:middle}
@media(max-width:1320px){.pair{grid-template-columns:minmax(0,1fr)}.pair figure svg{max-width:400px}}@media(max-width:1240px){.toast{left:76px;max-width:288px}.app{grid-template-columns:64px 312px minmax(0,1fr)}.side{padding:16px 10px}.side .txt,.side h3,.side b,.side em,.chase{display:none}.side a{justify-content:center;padding:10px}.brand{padding:0 8px 14px}}
@media(max-width:760px){.app{display:block;height:auto}.app>*{border-right:0;overflow:visible}.side{flex-direction:row;padding:10px 12px;border-bottom:1px solid var(--line);overflow-x:auto}.brand{padding:0 8px 0 2px}.side em{display:inline;white-space:nowrap}.side .payers{display:none}.open .listcol,.shut .detail{display:none}.detail{min-height:calc(100dvh - 60px)}.up{display:grid;place-items:center;width:36px;height:36px;margin-left:-8px}.top,.scroll,.decide{padding-left:16px;padding-right:16px}.top .face{display:none}th,td{padding-left:8px;font-size:13px}th{white-space:normal;vertical-align:bottom}td small{font-size:12px}.money .ok{margin-left:0}.toast{left:16px;right:16px;bottom:16px;max-width:none}.card{padding:16px 14px}th,td{padding-left:6px}td small{white-space:normal}th:last-child{padding-left:10px}.decide button{flex:1}}`;

type Side = { counts: Record<View, number>; payers: { payer: string; n: number }[]; chase: number };
function shell(title: string, at: View | "prices", q: Partial<Query>, side: Side, open: boolean, body: string, msg = ""): string {
  const item = (href: string, on: boolean, ic: string, label: string, n?: number) => `<a href="${href}"${on ? ' aria-current="page"' : ""} title="${h(label)}">${ic}<span class="txt">${h(label)}</span>${n === undefined ? "" : `<b>${n}</b>`}</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${h(title)}</title><style>${CSS}</style></head><body class="${open ? "open" : "shut"}"><div class="app"><nav class="side" aria-label="Main"><div class="brand"><span>${icon.bank}</span><em>Riverside Dental</em></div>
${item(link({ view: "check" }), at === "check" && !q.payer, icon.inbox, "To check", side.counts.check)}${item(link({ view: "follow" }), at === "follow" && !q.payer, icon.follow, "Follow-up", side.counts.follow)}${item(link({ view: "posted" }), at === "posted" && !q.payer, icon.done, "Posted", side.counts.posted)}${item("/usual", at === "prices", icon.price, "Usual prices")}
${side.payers.length ? `<div class="payers"><h3>Insurers</h3>${side.payers.map((p) => item(link({ view: at === "prices" ? "check" : at, payer: p.payer }), q.payer === p.payer, `<span class="mini" style="--h:${hue(p.payer)}"></span>`, name(p.payer), p.n)).join("")}</div>` : ""}
<div class="chase"><span class="dim">Money to chase</span><strong>${usd(side.chase)}</strong><span class="dim">Made-up patients</span></div></nav>${body}</div>${msg ? `<p class="toast" role="status">${icon.done}${h(msg)}</p>` : ""}</body></html>`;
}

const amount = (i: Item) => (i.status === "22" ? `-${usd(-i.paid)}` : usd(i.paid));
function detail(i: Row, all: Row[], o: { findings: Finding[]; log: LogRow[]; past: Payment[]; who: string; q: Query }): string {
  const mates = all.filter((x) => x.remit_id === i.remit_id), pair = mates.find((x) => x.control === i.control && x.id !== i.id), follows = !!pair && i.status !== "22" && pair.status === "22";
  const stop = o.findings.filter((f) => f.level === "hold"), hold = i.findings.some((f) => f.level === "hold"), waiting = i.state === "review" || i.state === "held";
  const f = i.findings.find((x) => x.level !== "note" && x.want !== undefined && x.line), line = f && i.payload.lines.find((l) => l.code === f.line), like = f ? o.past.filter((p) => p.code === f.line && p.date <= String(line?.date ?? "9")) : [];
  const chart = f && line ? (f.code === "unusual" && like.length >= 3 ? dots(f, f.col === "paid" ? cells(line).allowed - pr(line.adj.filter((x) => x.reason === "1")) : cells(line).allowed / line.units, like, i.payer) : f.code === "underpaid" ? missing(f) : "") : "";
  const chase = i.findings.some((x) => ["not-paid", "part-refused", "underpaid", "unusual", "billed-to-patient", "missing-line", "changed-procedure"].includes(x.code));
  const post = i.state === "review" && !stop.length && !hold && !follows ? `<button${chase ? "" : ' class="go"'} name="do" value="approve">${i.status === "22" && pair ? "Post both" : "Post as sent"}</button>` : "", later = `<button${chase || !post ? ' class="go"' : ""} name="do" value="follow">Follow up</button>`;
  const act = (i.state === "review" && !follows) || (i.state === "held" && hold), claims = mates.reduce((t, x) => t + x.paid, 0);
  const table = statement(i);
  return `<section class="detail" aria-label="Claim"><div class="top"><a class="up" href="${link(o.q)}" aria-label="Back to the list">${icon.back}</a>${face(i.payer, i.state)}<div><h2>${h(name(i.patient))}</h2><p class="dim">${h(name(i.payer))}, visit ${day(i.visit)}</p></div><div class="amt"><b>${amount(i)}</b><p class="dim">${STATE[i.state]}</p></div></div>
<div class="scroll">${waiting ? stop.map((x) => `<div class="card hold"><p class="reason">${h(x.text)}</p><p>${h(x.next)}</p><form class="btns" method="post" action="/remit/${i.remit_id}">${x.code === "no-deposit" ? `<button class="go" name="do" value="deposit">Deposit arrived (demo)</button>` : ""}<button name="do" value="recheck">Check again</button></form></div>`).join("") : ""}
${i.findings.length ? `<div class="card">${i.findings.map((x) => `<p class="${x.level === "note" ? "" : "reason"}">${h(x.text)}</p><p class="dim">${h(x.next)}</p>`).join("")}${follows && waiting ? `<p style="margin-top:12px"><a href="${link({ ...o.q, i: pair!.id })}" style="color:var(--accent);font-weight:500">Open the payment it replaces</a></p>` : ""}</div>` : ""}
${table || chart ? `<div class="pair${chart ? "" : " one"}">${table ? `<div class="card"><h3>Statement</h3>${table}</div>` : ""}${chart ? `<div class="card">${chart}</div>` : ""}</div>` : ""}
<div class="card"><h3>The whole payment</h3><div class="money"><div><span>Bank</span><b>${i.deposit === null ? "Nothing yet" : usd(i.deposit)}</b></div><div><span>File</span><b>${usd(i.total)}</b></div><div><span>${n(mates.length, "claim")}</span><b>${usd(claims)}</b></div><div><span>Trace</span><b>${h(i.trace)}</b></div>${!stop.length && i.deposit === i.total ? `<p class="ok">${icon.done}It all matches</p>` : ""}</div></div>
<div class="card"><h3>History</h3><div class="log">${o.log.map((l) => `<p>${l.what.includes("follow") ? icon.follow : l.what.includes("loaded") || l.what.includes("checked") ? icon.inbox : icon.done}<span>${h(l.who === "system" ? "Automatic" : l.who)}: ${h(l.what)}${l.note ? `<span class="dim">. ${h(l.note.charAt(0).toUpperCase() + l.note.slice(1))}</span>` : ""}</span></p>`).join("")}</div></div></div>
${act ? `<form class="decide" method="post" action="/claim/${i.id}"><input name="who" aria-label="Your name" placeholder="Your name" value="${h(o.who)}" required maxlength="60" autocomplete="name"><input name="note" aria-label="Reason or next step" placeholder="${chase ? "What happens next" : "Why this is right"}" required maxlength="300" autocomplete="off">${chase ? later + post : post + later}</form>` : ""}</section>`;
}

const HEAD: Record<View, [string, string]> = { check: ["To check", "Every claim has been looked at."], follow: ["Follow-up", "Nothing is waiting on an insurer."], posted: ["Posted", "Nothing has been posted yet."] };
export function claimsPage(o: { all: Row[]; q: Query; id?: number; chosen: boolean; findings: Finding[]; log: LogRow[]; past: Payment[]; who: string; msg: string; side: Side; list: Row[] }): string {
  const cur = o.all.find((r) => r.id === o.id), [title, none] = HEAD[o.q.view];
  const rows = o.list.map((r) => `<a class="row" href="${link({ ...o.q, i: r.id })}"${r.id === o.id ? ' aria-current="true"' : ""}>${face(r.payer, r.state)}<span style="min-width:0"><b style="display:block">${h(name(r.patient))}</b><span class="t">${h(headline(r) || name(r.payer))}</span></span><span class="n">${amount(r)}<small>${day(r.paid_on)}</small></span></a>`).join("");
  return shell(title, o.q.view, o.q, o.side, o.chosen, `<section class="listcol" aria-label="${title}"><header><h1>${title}</h1><p class="dim">${n(o.list.length, "claim")}${o.q.payer ? ` from ${h(name(o.q.payer))}` : ""}</p></header><form class="search" action="/">${icon.search}<input name="q" type="search" value="${h(o.q.q)}" placeholder="Patient, insurer or claim" aria-label="Search">${o.q.view !== "check" ? `<input type="hidden" name="view" value="${o.q.view}">` : ""}</form>${rows || `<div class="empty"><p><b>${o.q.q ? "No match" : "All clear"}</b>${o.q.q ? "Try a shorter search." : none}</p></div>`}</section>
${cur ? detail(cur, o.all, o) : `<section class="detail"><div class="empty"><p><b>Nothing open</b>Pick a claim from the list.</p></div></section>`}`, o.msg);
}

export function pricesPage(notes: ReturnType<Learner["notes"]>, contract: Set<string>, past: Payment[], payer: string, chosen: boolean, side: Side): string {
  const list = [...notes].sort((a, b) => b.payments - a.payments), x = list.find((y) => y.payer === payer) ?? list[0], known = x?.amounts.filter((a) => a.price !== "?" || a.share !== "?") ?? [], quiet = (x?.amounts.length ?? 0) - known.length;
  const spark = (code: string) => { const v = past.filter((p) => p.payer === x.payer && p.code === code).slice(-13).map((p) => p.allowed / p.units), lo = Math.min(...v), hi = Math.max(...v); return `<svg class="spark" viewBox="0 0 120 20" aria-hidden="true">${v.map((a, i) => `<circle class="dot" cx="${116 - (v.length - 1 - i) * 9}" cy="${hi === lo ? 10 : 16 - ((a - lo) / (hi - lo)) * 12}" r="3"/>`).join("")}</svg>`; };
  return shell("Usual prices", "prices", {}, { ...side, payers: [] }, chosen, `<section class="listcol" aria-label="Insurers"><header><h1>Usual prices</h1><p class="dim">Worked out from ${past.length} past payment lines</p></header>${list.map((y) => { const k = y.amounts.filter((a) => a.price !== "?").length; return `<a class="row" href="/usual?payer=${h(encodeURIComponent(y.payer))}"${y === x ? ' aria-current="true"' : ""}>${face(y.payer)}<span style="min-width:0"><b style="display:block">${h(name(y.payer))}</b><span class="t">${k ? n(k, "price") + " known" : "Too few payments so far"}</span></span><span class="n">${y.payments}<small>lines</small></span></a>`; }).join("")}</section>
<section class="detail" aria-label="Prices">${x ? `<div class="top"><a class="up" href="/usual" aria-label="Back to the list">${icon.back}</a>${face(x.payer)}<div><h2>${h(name(x.payer))}</h2><p class="dim">${contract.has(x.payer) ? "Contract entered, so its prices come first" : "No contract entered"}</p></div></div><div class="scroll"><div class="card"><p class="reason">Nobody typed these in.</p><p class="dim">They come from the office's own past payments. A price appears once this insurer has paid for the procedure at least three times.</p></div>${known.length ? `<div class="card"><div class="wide"><table><thead><tr><th scope="col">Procedure</th><th scope="col">Usual price</th><th scope="col">Insurer pays</th><th scope="col">Past prices</th></tr></thead><tbody>${known.map((a) => `<tr><td>${h(word(a.code))}<small>${h(a.code)}</small></td><td>${h(a.price)}</td><td>${a.share === "?" ? "?" : `<span class="share"><i style="width:${h(a.share)}"></i></span>${h(a.share)}`}</td><td>${spark(a.code)}</td></tr>`).join("")}</tbody></table></div></div>` : ""}${quiet ? `<div class="card"><p>Too few payments to say for ${n(quiet, known.length ? "other procedure" : "procedure")}.</p></div>` : ""}</div>` : ""}</section>`);
}
