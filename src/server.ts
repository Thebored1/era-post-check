/** The screen where a person decides about the claims that were not safe to post. Listens on this computer only. */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { parse835 } from "./era.ts";
import { deposits, samples, seed } from "./seed.ts";
import { Learner } from "./learn.ts";
import { approve, followUp, load, open, past, recheck, Refused, remitFindings, type Item } from "./store.ts";
import { paymentsPage, pricesPage, type LogRow } from "./ui.ts";
import { X12Error } from "./x12.ts";

const PORT = Number(process.env.PORT ?? 8835), db = await open(process.env.DATA_DIR);
if (await seed(db)) for (const [name, raw] of Object.entries(samples())) {
  if (!name.startsWith("4")) for (const r of parse835(raw)) await deposits(db, [[r.trace, r.total, r.date!]]);
  await load(db, raw);
}

type Raw = { id: number; payer: string; trace: string; total: number; paid_on: string | null; deposit: number | null; states: Item["state"][] };
async function payments(id: number | undefined, who: string, msg: string) {
  const rows = (await db.query<Raw>(`select r.id, payer, r.trace, total, paid_on::text, d.cents as deposit, array_agg(i.state order by i.seq) as states
    from remit r join item i on i.remit_id = r.id left join deposit d on d.trace = r.trace group by r.id, d.cents order by paid_on desc`)).rows;
  const waits = (r: Raw) => r.states.some((s) => s === "review" || s === "held"), cur = rows.find((r) => r.id === id) ?? rows.find(waits) ?? rows[0];
  const chase = (await db.query<Item>(`select * from item where state <> 'posted'`)).rows.reduce((t, i) => t + Math.max(0, ...i.findings.map((f) => f.gap ?? 0)), 0);
  return paymentsPage({
    rows, id: cur?.id, who, msg, chase, past: cur ? await past(db, cur.payer) : [], findings: cur ? await remitFindings(db, cur.id) : [],
    items: cur ? (await db.query<Item>(`select * from item where remit_id = $1 order by seq`, [cur.id])).rows : [],
    log: cur ? (await db.query<LogRow>(`select a.who, a.what, a.note, i.patient from audit a left join item i on i.id = a.item_id where a.remit_id = $1 order by a.id desc`, [cur.id])).rows : [],
  });
}
async function prices() {
  const all = await past(db), contract = new Set((await db.query<{ payer: string }>(`select distinct payer from fee`)).rows.map((x) => x.payer));
  return pricesPage(new Learner(all).notes(), contract, all);
}

const FONT = readFileSync(new URL("./fonts/inter-latin.woff2", import.meta.url));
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
    if (req.method === "GET" && url.pathname === "/inter.woff2") return void res.writeHead(200, { "content-type": "font/woff2", "cache-control": "max-age=86400" }).end(FONT);
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/usual")) {
      const html = url.pathname === "/usual" ? await prices() : await payments(Number(url.searchParams.get("r")) || undefined, cookie(req), url.searchParams.get("m") ?? "");
      return void res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", "cache-control": "no-store", "referrer-policy": "no-referrer" }).end(html);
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
        const n = await recheck(db, id, who || cookie(req) || "user"); msg = n ? `Checked again. ${n} posted.` : "Checked again. Nothing could be posted yet.";
      }
    } catch (e) { if (!(e instanceof Refused) && !(e instanceof X12Error)) throw e; msg = e.message; }
    back(res, rid, who || cookie(req), msg);
  } catch (e) { console.error((e as Error).name); if (!res.headersSent) res.writeHead(500).end("Something went wrong. Nothing was changed."); }
}).listen(PORT, "127.0.0.1", () => console.log(`Open http://localhost:${PORT}`));
