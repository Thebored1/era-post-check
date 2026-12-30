/** The screen where a person decides about the claims that were not safe to post. Listens on this computer only. */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { parse835 } from "./era.ts";
import { deposits, samples, seed } from "./seed.ts";
import { Learner } from "./learn.ts";
import { approve, followUp, load, open, past, recheck, Refused, remitFindings } from "./store.ts";
import { claimsPage, inView, pricesPage, type LogRow, type Query, type Row, type View } from "./ui.ts";
import { X12Error } from "./x12.ts";

const PORT = Number(process.env.PORT ?? 8835), db = await open(process.env.DATA_DIR);
if (await seed(db)) for (const [name, raw] of Object.entries(samples())) {
  if (!name.startsWith("4")) for (const r of parse835(raw)) await deposits(db, [[r.trace, r.total, r.date!]]);
  await load(db, raw);
}

async function gather(q: Query) {
  const all = (await db.query<Row>(`select i.*, r.payer, r.trace, r.total, r.paid_on::text, d.cents as deposit from item i join remit r on r.id = i.remit_id left join deposit d on d.trace = r.trace order by r.paid_on desc, i.seq`)).rows;
  const here = all.filter((r) => inView(q.view, r.state)), count = (v: View) => all.filter((r) => inView(v, r.state)).length, find = q.q.toLowerCase();
  return {
    all, list: here.filter((r) => (!q.payer || r.payer === q.payer) && (!find || `${r.patient} ${r.payer} ${r.control}`.toLowerCase().includes(find))),
    side: { counts: { check: count("check"), follow: count("follow"), posted: count("posted") }, chase: all.filter((r) => r.state !== "posted").reduce((t, r) => t + Math.max(0, ...r.findings.map((f) => f.gap ?? 0)), 0),
      payers: [...new Set(here.map((r) => r.payer))].sort().map((payer) => ({ payer, n: here.filter((r) => r.payer === payer).length })) },
  };
}
async function claims(p: URLSearchParams, who: string) {
  const v = p.get("view"), q: Query = { view: v === "follow" || v === "posted" ? v : "check", payer: p.get("payer") ?? "", q: (p.get("q") ?? "").slice(0, 60) }, g = await gather(q);
  const cur = g.all.find((r) => r.id === Number(p.get("i"))) ?? g.list[0];
  return claimsPage({
    ...g, q, id: cur?.id, chosen: p.has("i"), who, msg: p.get("m") ?? "", findings: cur ? await remitFindings(db, cur.remit_id) : [], past: cur ? await past(db, cur.payer) : [],
    log: cur ? (await db.query<LogRow>(`select who, what, note from audit where item_id = $1 or (remit_id = $2 and item_id is null) order by id`, [cur.id, cur.remit_id])).rows : [],
  });
}
async function prices(p: URLSearchParams) {
  const all = await past(db), contract = new Set((await db.query<{ payer: string }>(`select distinct payer from fee`)).rows.map((x) => x.payer));
  return pricesPage(new Learner(all).notes(), contract, all, p.get("payer") ?? "", p.has("payer"), (await gather({ view: "check", payer: "", q: "" })).side);
}

const FONT = readFileSync(new URL("./fonts/inter-latin.woff2", import.meta.url));
async function body(req: IncomingMessage) {
  let s = "";
  for await (const c of req) { s += c; if (s.length > 1e4) throw new Refused("That is too long."); }
  return new URLSearchParams(s);
}
const cookie = (req: IncomingMessage) => { try { return decodeURIComponent(/(?:^|; )who=([^;]*)/.exec(req.headers.cookie ?? "")?.[1] ?? ""); } catch { return ""; } };
function back(res: ServerResponse, stay: string, who: string, msg: string) {
  res.writeHead(303, { location: `/?${stay}m=${encodeURIComponent(msg)}`, "set-cookie": `who=${encodeURIComponent(who)}; HttpOnly; SameSite=Strict; Path=/` }).end();
}

createServer(async (req, res) => {
  const host = req.headers.host ?? "", url = new URL(req.url ?? "/", "http://localhost");
  try {
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return void res.writeHead(403).end("Wrong host");
    if (req.method === "GET" && url.pathname === "/inter.woff2") return void res.writeHead(200, { "content-type": "font/woff2", "cache-control": "max-age=86400" }).end(FONT);
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/usual")) {
      const html = url.pathname === "/usual" ? await prices(url.searchParams) : await claims(url.searchParams, cookie(req));
      return void res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", "cache-control": "no-store", "referrer-policy": "no-referrer" }).end(html);
    }
    const m = /^\/(claim|remit)\/(\d{1,9})$/.exec(url.pathname);
    if (req.method !== "POST" || !m) return void res.writeHead(404).end("Not found");
    if (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") return void res.writeHead(403).end("Blocked");
    const f = await body(req), who = (f.get("who") ?? "").slice(0, 60), note = (f.get("note") ?? "").slice(0, 300), id = Number(m[2]);
    let msg = "", stay = "";
    try {
      if (m[1] === "claim") {
        if (f.get("do") === "approve") { const n = await approve(db, id, who, note); msg = n > 1 ? "Posted both." : "Posted."; }
        else { await followUp(db, id, who, note); msg = "Moved to follow-up. Nothing was posted."; }
      } else {
        if (f.get("do") === "deposit") { const r = (await db.query<{ trace: string; total: number }>(`select trace, total from remit where id = $1`, [id])).rows[0]; if (r) await deposits(db, [[r.trace, r.total, new Date().toISOString().slice(0, 10)]]); }
        const n = await recheck(db, id, who || cookie(req) || "user"); msg = n ? `Checked again. ${n} posted.` : "Checked again. Nothing could be posted yet.";
      }
    } catch (e) { if (!(e instanceof Refused) && !(e instanceof X12Error)) throw e; msg = e.message; if (m[1] === "claim") stay = `i=${id}&`; }
    back(res, stay, who || cookie(req), msg);
  } catch (e) { console.error((e as Error).name); if (!res.headersSent) res.writeHead(500).end("Something went wrong. Nothing was changed."); }
}).listen(PORT, "127.0.0.1", () => console.log(`Open http://localhost:${PORT}`));
