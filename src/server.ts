/** The screen where a person decides about the claims that were not safe to post. Listens on this computer only. */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { parse835, type Adj } from "./era.ts";
import type { Finding } from "./check.ts";
import { deposits, samples, seed } from "./seed.ts";
import { Learner } from "./learn.ts";
import { approve, followUp, load, open, past, recheck, Refused, remitFindings, type Item } from "./store.ts";
import { usd, X12Error } from "./x12.ts";

const PORT = Number(process.env.PORT ?? 8835), db = await open(process.env.DATA_DIR);
if (await seed(db)) for (const [name, raw] of Object.entries(samples())) {
  if (!name.startsWith("4")) for (const r of parse835(raw)) await deposits(db, [[r.trace, r.total, r.date!]]);
  await load(db, raw);
}

const h = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const name = (s: string) => s.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (x) => x.toUpperCase());
type Row = { id: number; payer: string; trace: string; total: number; paid_on: string | null; posted: number; open: number; follow: number };
const list = async () => (await db.query<Row>(`select r.id, payer, trace, total, paid_on::text, count(*) filter (where state = 'posted')::int as posted,
  count(*) filter (where state in ('review', 'held'))::int as open, count(*) filter (where state = 'follow-up')::int as follow
  from remit r join item i on i.remit_id = r.id group by r.id order by (count(*) filter (where state in ('review', 'held')) > 0) desc, paid_on desc`)).rows;

const CSS = `:root{color-scheme:light dark;--bg:#f6f7f5;--card:#fff;--ink:#1c2421;--dim:#5d6a64;--line:#dde3df;--go:#0f6b4f;--goink:#fff;--warn:#8a4b00;--warnbg:#fdf3e2;--stop:#a3261d;--stopbg:#fcebe9}
@media(prefers-color-scheme:dark){:root{--bg:#141917;--card:#1c2320;--ink:#e6ece9;--dim:#9aa8a1;--line:#2f3a35;--go:#4fc79d;--goink:#0c1a14;--warn:#f0b866;--warnbg:#2f2616;--stop:#ff9c92;--stopbg:#351c1a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}a{color:inherit}
header{padding:20px 24px;border-bottom:1px solid var(--line);display:flex;gap:8px 24px;align-items:baseline;flex-wrap:wrap}h1{font-size:20px;margin:0}h2{font-size:20px;margin:0 0 4px}h3{font-size:16px;margin:0}
header p,.dim{color:var(--dim);margin:0}main{display:grid;grid-template-columns:300px minmax(0,1fr);max-width:1160px;margin:0 auto}nav{padding:16px 12px;border-right:1px solid var(--line)}
nav a{display:block;padding:10px 12px;border-radius:8px;text-decoration:none}nav a:hover{background:var(--card)}nav a[aria-current]{background:var(--card);box-shadow:inset 0 0 0 1px var(--line)}
nav b{display:flex;justify-content:space-between;gap:8px;font-weight:600}.num{font-variant-numeric:tabular-nums;white-space:nowrap}section{padding:24px;min-width:0}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin:12px 0}.top{display:flex;justify-content:space-between;gap:4px 16px;flex-wrap:wrap}
.f{border-radius:8px;padding:10px 12px;margin:10px 0 0;background:var(--warnbg)}.f.hold{background:var(--stopbg)}.f.note{background:none;border:1px solid var(--line)}.f strong{display:block;font-weight:600}.f.review strong{color:var(--warn)}.f.hold strong{color:var(--stop)}
table{border-collapse:collapse;width:100%;margin-top:12px;font-size:14px}th{font-weight:500;color:var(--dim)}th,td{text-align:right;padding:4px 0 4px 12px}th:first-child,td:first-child{text-align:left;padding-left:0}.wide{overflow-x:auto}
form{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}input{flex:1 1 150px;min-width:0}input[name=note]{flex:3 1 320px}input,button{font:inherit;padding:8px 12px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink)}
button{cursor:pointer}button.go{background:var(--go);border-color:var(--go);color:var(--goink)}:focus-visible{outline:2px solid var(--go);outline-offset:2px}details{margin-top:16px}summary{cursor:pointer}.msg{border-radius:8px;padding:10px 12px;margin-bottom:16px;border:1px solid var(--line);background:var(--card)}
@media(max-width:760px){main{grid-template-columns:1fr}nav{border-right:0;border-bottom:1px solid var(--line)}section{padding:16px}}`;

const finding = (f: Finding) => `<div class="f ${f.level}"><strong>${h(f.text)}</strong>${h(f.next)}</div>`;
const adj = (a: Adj[], keep: (x: Adj) => boolean) => usd(a.filter(keep).reduce((t, x) => t + x.amount, 0));
function card(i: Item, others: Item[], who: string, blocked: boolean) {
  const c = i.payload, pair = others.find((o) => o.control === i.control && o.id !== i.id), follows = pair && i.status !== "22" && pair.status === "22";
  const act = i.state === "review" && !follows ? `<form method="post" action="/claim/${i.id}"><input name="who" aria-label="Your name" placeholder="Your name" value="${h(who)}" required maxlength="60"><input name="note" aria-label="Reason or next step" placeholder="Reason or next step" required maxlength="300">
    ${blocked ? "" : `<button class="go" name="do" value="approve">${i.status === "22" && pair ? "Post both" : "Post as sent"}</button>`}<button name="do" value="follow">Follow up</button></form>` : i.state === "held" && i.findings.some((f) => f.level === "hold") ? `<form method="post" action="/claim/${i.id}"><input name="who" aria-label="Your name" placeholder="Your name" value="${h(who)}" required maxlength="60"><input name="note" aria-label="Next step" placeholder="Next step" required maxlength="300"><button name="do" value="follow">Follow up</button></form>` : "";
  return `<article class="card"><div class="top"><h3>${h(name(i.patient))}</h3><span class="num">${i.status === "22" ? `${usd(-i.paid)} taken back` : `${usd(i.paid)} paid`}</span></div><p class="dim">${h(i.control)}${i.visit ? `, visit ${h(new Date(i.visit).toISOString().slice(0, 10))}` : ""}${i.state === "follow-up" ? ", in follow-up" : i.state === "posted" ? ", posted" : ""}</p>
  ${i.findings.map(finding).join("")}${c.lines.length ? `<div class="wide"><table><tr><th>Procedure</th><th>Billed</th><th>Paid</th><th>Written off</th><th>Patient owes</th></tr>${c.lines.map((l) => `<tr class="num"><td>${h(l.code)}</td><td>${usd(l.charge)}</td><td>${usd(l.paid)}</td><td>${adj(l.adj, (x) => x.group !== "PR")}</td><td>${adj(l.adj, (x) => x.group === "PR")}</td></tr>`).join("")}</table></div>` : ""}${act}</article>`;
}

async function page(id: number | undefined, who: string, msg: string) {
  const all = await list(), cur = all.find((r) => r.id === id) ?? all[0], waiting = all.reduce((t, r) => t + r.open, 0), posted = all.reduce((t, r) => t + r.posted, 0);
  const items = cur ? (await db.query<Item>(`select * from item where remit_id = $1 order by seq`, [cur.id])).rows : [], ff = cur ? await remitFindings(db, cur.id) : [], stop = ff.some((f) => f.level === "hold");
  const due = items.filter((i) => i.state === "review" || i.state === "held"), rest = items.filter((i) => !due.includes(i));
  const log = cur ? (await db.query<{ at: Date; who: string; what: string; note: string; control: string | null }>(`select a.at, a.who, a.what, a.note, i.control from audit a left join item i on i.id = a.item_id where a.remit_id = $1 order by a.id desc`, [cur.id])).rows : [];
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Insurance payments</title><style>${CSS}</style>
<header><h1>Riverside Dental: insurance payments</h1><p>${waiting ? `${waiting} ${waiting === 1 ? "claim needs" : "claims need"} a person` : "Nothing is waiting"}. ${posted} posted. All names are made up. <a href="/learned">What past payments show</a></p></header><main><nav aria-label="Payments">${all.map((r) => `<a href="/?r=${r.id}"${r.id === cur?.id ? ' aria-current="page"' : ""}><b><span>${h(name(r.payer))}</span><span class="num">${usd(r.total)}</span></b><span class="dim">${h(r.paid_on ?? "")}, ${r.open ? `${r.open} waiting` : r.follow ? `${r.follow} in follow-up` : "done"}</span></a>`).join("")}</nav>
<section>${msg ? `<p class="msg" role="status">${h(msg)}</p>` : ""}${cur ? `<div class="top"><h2>${h(name(cur.payer))}</h2><h2 class="num">${usd(cur.total)}</h2></div><p class="dim">Trace ${h(cur.trace)}</p>${ff.map(finding).join("")}
${stop ? `<form method="post" action="/remit/${cur.id}"><input type="hidden" name="who" value="${h(who || "user")}">${ff.some((f) => f.code === "no-deposit") ? `<button class="go" name="do" value="deposit">Deposit arrived (demo)</button>` : ""}<button name="do" value="recheck">Check again</button></form>` : ""}
${due.map((i) => card(i, items, who, stop)).join("") || `<p class="card">Every claim in this payment is dealt with.</p>`}${rest.length ? `<details${due.length ? "" : " open"}><summary>${rest.length} already dealt with</summary>${rest.map((i) => card(i, items, who, stop)).join("")}</details>` : ""}
<details><summary>History</summary><div class="wide"><table><tr><th>What</th><th>Claim</th><th>Who</th><th>Note</th></tr>${log.map((l) => `<tr><td>${h(l.what)}</td><td>${h(l.control ?? "")}</td><td>${h(l.who)}</td><td>${h(l.note)}</td></tr>`).join("")}</table></div></details>` : "<p>No payments loaded yet.</p>"}</section></main></html>`;
}

async function learned() {
  const notes = new Learner(await past(db)).notes().sort((a, b) => b.payments - a.payments);
  const contract = new Set((await db.query<{ payer: string }>(`select distinct payer from fee`)).rows.map((x) => x.payer));
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>What past payments show</title><style>${CSS}.one{display:block;max-width:760px}</style>
<header><h1>What past payments show</h1><p><a href="/">Back to payments</a></p></header><main class="one"><section><p>Nobody typed these in. They were worked out from ${notes.reduce((t, n) => t + n.payments, 0)} past payment lines. A question mark means there are too few to say.</p>
${notes.map((n) => { const known = n.amounts.filter((a) => a.price !== "?" || a.share !== "?"); return `<article class="card"><div class="top"><h3>${h(name(n.payer))}</h3><span class="dim">${n.payments} lines</span></div><p class="dim">${contract.has(n.payer) ? "The contract is entered, so its prices come first." : "No contract is entered."}</p>${known.length ? `<div class="wide"><table><tr><th>Procedure</th><th>Usual price</th><th>Insurer pays</th><th>Seen</th></tr>${known.map((a) => `<tr class="num"><td>${h(a.code)}</td><td>${h(a.price)}</td><td>${h(a.share)}</td><td>${a.seen}</td></tr>`).join("")}</table></div>` : "<p>Too few payments so far, so it says nothing.</p>"}</article>`; }).join("")}</section></main></html>`;
}

async function body(req: IncomingMessage) {
  let s = "";
  for await (const c of req) { s += c; if (s.length > 1e4) throw new Refused("That is too long."); }
  return new URLSearchParams(s);
}
const cookie = (req: IncomingMessage) => { try { return decodeURIComponent(/(?:^|; )who=([^;]*)/.exec(req.headers.cookie ?? "")?.[1] ?? ""); } catch { return ""; } };
function back(res: ServerResponse, id: number, who: string, msg: string) {
  res.writeHead(303, { location: `/?r=${id}&m=${encodeURIComponent(msg)}`, "set-cookie": `who=${encodeURIComponent(who)}; HttpOnly; SameSite=Strict; Path=/` }).end();
}

createServer(async (req, res) => {
  const host = req.headers.host ?? "", url = new URL(req.url ?? "/", "http://localhost");
  try {
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return void res.writeHead(403).end("Wrong host");
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/learned")) {
      const html = url.pathname === "/learned" ? await learned() : await page(Number(url.searchParams.get("r")) || undefined, cookie(req), url.searchParams.get("m") ?? "");
      return void res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", "cache-control": "no-store", "referrer-policy": "no-referrer" }).end(html);
    }
    const m = /^\/(claim|remit)\/(\d{1,9})$/.exec(url.pathname);
    if (req.method !== "POST" || !m) return void res.writeHead(404).end("Not found");
    if (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") return void res.writeHead(403).end("Blocked");
    const f = await body(req), who = (f.get("who") ?? "").slice(0, 60), note = (f.get("note") ?? "").slice(0, 300), id = Number(m[2]);
    let rid = id, msg = "";
    try {
      if (m[1] === "claim") {
        rid = (await db.query<{ remit_id: number }>(`select remit_id from item where id = $1`, [id])).rows[0]?.remit_id ?? 0;
        if (f.get("do") === "approve") { const n = await approve(db, id, who, note); msg = n > 1 ? "Posted both." : "Posted."; }
        else { await followUp(db, id, who, note); msg = "Moved to follow-up. Nothing was posted."; }
      } else {
        if (f.get("do") === "deposit") { const r = (await db.query<{ trace: string; total: number }>(`select trace, total from remit where id = $1`, [id])).rows[0]; if (r) await deposits(db, [[r.trace, r.total, new Date().toISOString().slice(0, 10)]]); }
        const n = await recheck(db, id, who || "user"); msg = n ? `Checked again. ${n} posted.` : "Checked again. Nothing could be posted yet.";
      }
    } catch (e) { if (!(e instanceof Refused) && !(e instanceof X12Error)) throw e; msg = e.message; }
    back(res, rid, who, msg);
  } catch (e) { console.error((e as Error).name); if (!res.headersSent) res.writeHead(500).end("Something went wrong. Nothing was changed."); }
}).listen(PORT, "127.0.0.1", () => console.log(`Open http://localhost:${PORT}`));
