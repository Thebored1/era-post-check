/** A made-up dental office with a week of claims, plus the payment files its insurers send. Nothing here is real. */
import type { PGlite } from "@electric-sql/pglite";
import { learnFrom } from "./store.ts";

export const NPI = "1999999984";
export const FEES: Record<string, number> = { D0120: 3800, D0140: 5600, D0274: 4700, D0330: 8200, D1110: 7100, D1120: 5200, D1206: 3100, D2391: 11800, D2392: 15300, D2740: 81000, D2750: 78500, D2950: 17200, D3330: 82500, D4341: 16400, D4910: 9800, D7140: 11200, D7210: 18700 };
const LIST: Record<string, number> = { D0120: 6500, D0140: 9500, D0274: 8000, D0330: 14000, D1110: 12500, D1120: 9000, D1206: 5500, D2391: 21000, D2392: 27500, D2740: 145000, D2750: 139000, D2950: 31000, D3330: 142000, D4341: 29500, D4910: 17500, D7140: 21500, D7210: 34000 };
type C = [control: string, first: string, last: string, visit: string, codes: string[], inNetwork?: boolean];
const CLAIMS: C[] = [
  ["RV-2041", "Elena", "Marsh", "2026-12-01", ["D0120", "D1110", "D0274"]], ["RV-2042", "Theo", "Lindgren", "2026-12-01", ["D2740", "D2950"]],
  ["RV-2043", "Priya", "Nair", "2026-12-02", ["D2392"]], ["RV-2044", "Marcus", "Bell", "2026-12-02", ["D3330"]],
  ["RV-2045", "Joan", "Okafor", "2026-12-03", ["D4341", "D4341"]], ["RV-2046", "Sam", "Whitlock", "2026-12-03", ["D1120", "D1206"]],
  ["RV-2047", "Grace", "Tanaka", "2026-12-04", ["D2750"]], ["RV-2048", "Luis", "Romero", "2026-12-04", ["D7210"]],
  ["RV-2049", "Hannah", "Cole", "2026-12-04", ["D0140", "D7140"]], ["RV-2050", "Omar", "Haddad", "2026-12-05", ["D4910"]],
  ["RV-2051", "Ruth", "Ellison", "2026-11-12", ["D2391"]], ["RV-2052", "Ben", "Sorensen", "2026-12-05", ["D0330"], false],
  ["RV-2053", "Nadia", "Fraser", "2026-12-07", ["D1110", "D0120"]], ["RV-2054", "Colin", "Abbott", "2026-12-07", ["D2740"]], ["RV-2055", "Mei", "Santos", "2026-12-08", ["D2392"]], ["RV-2056", "Paul", "Greer", "2026-12-08", ["D7210"]],
];
const charge = (codes: string[]) => codes.reduce((t, c) => t + LIST[c], 0);

type L = { code: string; pay: number; adj: [string, string, number][]; was?: string };
type P = { control: string; status?: string; lines: L[]; as?: [string, string]; sign?: number; extra?: string[] };
const m = (c: number) => (c / 100).toFixed(2).replace(/\.00$/, "");

/** Contract price, then the plan's share: what an ordinary, correct payment line looks like. */
const ok = (code: string, pct = 100, ded = 0, price = FEES[code]): L => {
  const share = price - ded - Math.floor(((price - ded) * pct + 50) / 100);
  return { code, pay: price - ded - share, adj: [["CO", "45", LIST[code] - price], ...(ded ? [["PR", "1", ded] as [string, string, number]] : []), ...(share ? [["PR", "2", share] as [string, string, number]] : [])] };
};

export function make835(payer: string, trace: string, date: string, pays: P[], plb: [string, string, number][] = [], total?: number): string {
  const d = date.replaceAll("-", ""), s: string[] = [], find = (c: string) => CLAIMS.find((x) => x[0] === c);
  let paid = 0;
  const body: string[] = [];
  pays.forEach((p, i) => {
    const c = find(p.control), k = p.sign ?? 1, bill = p.lines.reduce((t, l) => t + LIST[l.was ?? l.code], 0), pay = p.lines.reduce((t, l) => t + l.pay, 0);
    const pr = p.lines.flatMap((l) => l.adj).filter((a) => a[0] === "PR").reduce((t, a) => t + a[2], 0);
    paid += pay * k;
    body.push(`CLP*${p.control}*${p.status ?? "1"}*${m(bill * k)}*${m(pay * k)}*${k < 0 ? "" : m(pr)}*12*${trace}${String(i + 1).padStart(3, "0")}`);
    const [first, last] = p.as ?? [c?.[1] ?? "", c?.[2] ?? ""];
    body.push(`NM1*QC*1*${last.toUpperCase()}*${first.toUpperCase()}****MI*W${String(70010 + i * 37)}`);
    for (const l of p.lines) {
      body.push(`SVC*AD:${l.code}*${m(LIST[l.was ?? l.code] * k)}*${m(l.pay * k)}**1${l.was ? `*AD:${l.was}` : ""}`, `DTM*472*${(c?.[3] ?? date).replaceAll("-", "")}`);
      for (const g of new Set(l.adj.map((a) => a[0]))) body.push(`CAS*${g}*` + l.adj.filter((a) => a[0] === g).map((a) => `${a[1]}*${m(a[2] * k)}`).join("**"));
    }
  });
  const net = total ?? paid - plb.reduce((t, a) => t + a[2], 0);
  s.push(`ST*835*0001`, `BPR*I*${m(net)}*C*ACH*CCP*01*999999992*DA*000123*1512345678**01*999988880*DA*98765*${d}`, `TRN*1*${trace}*1512345678`, `DTM*405*${d}`,
    `N1*PR*${payer.toUpperCase()}`, `N3*PO BOX 100`, `N4*SPRINGFIELD*IL*62701`, `PER*BL*PROVIDER SERVICES*TE*8005550100`, `N1*PE*RIVERSIDE DENTAL*XX*${NPI}`, `LX*1`, ...body);
  if (plb.length) s.push(`PLB*${NPI}*20261231*` + plb.map((a) => `${a[0]}:${a[1]}*${m(a[2])}`).join("*"));
  s.push(`SE*${s.length + 1}*0001`);
  const isa = `ISA*00*          *00*          *ZZ*${"PAYER".padEnd(15)}*ZZ*${"RIVERSIDE".padEnd(15)}*${d.slice(2)}*0600*^*00501*000000001*0*T*:`;
  return [isa, `GS*HP*PAYER*RIVERSIDE*${d}*0600*1*X*005010X221A1`, ...s, `GE*1*1`, `IEA*1*000000001`].join("~\n") + "~\n";
}

/** An insurer whose contract nobody entered. The prices and percentages exist only in here and in the old payment files. */
const HARBOR: Record<string, [price: number, pct: number]> = { D0120: [4150, 100], D1110: [7625, 100], D0274: [5080, 100], D2391: [12350, 80], D2392: [16275, 80], D2740: [84400, 50], D2750: [81900, 50], D4910: [10400, 80], D7140: [11950, 80] };
export function oldFiles(): string[] {
  const codes = Object.keys(HARBOR);
  return Array.from({ length: 12 }, (_, m) => make835("Harbor Mutual", `HM${4100 + m}`, new Date(Date.UTC(2025, 11 + m, 18)).toISOString().slice(0, 10),
    Array.from({ length: 6 }, (_, i): P => { const code = codes[(m * 6 + i * 5 + (m % 3)) % codes.length], [price, pct] = HARBOR[code]; return { control: `OLD-${m}-${i}`, as: ["Past", "Patient"], lines: [ok(code, pct, pct < 100 && (m + i) % 5 === 0 ? 5000 : 0, price)] }; })));
}

/** The files used in the demo. Each tells one part of the story. */
export function samples(): Record<string, string> {
  const short = ok("D2750", 50); short.pay -= 4500; short.adj[0][2] += 9000; short.adj[1][2] -= 4500;
  return {
    "0-november.835": make835("Prairie Dental Plan", "PDP88120", "2026-11-24", [{ control: "RV-2051", lines: [ok("D2391", 80)] }]),
    "1-clean.835": make835("Prairie Dental Plan", "PDP90417", "2026-12-14", [
      { control: "RV-2041", lines: [ok("D0120"), ok("D1110"), ok("D0274")] }, { control: "RV-2046", lines: [ok("D1120"), ok("D1206")] },
      { control: "RV-2043", lines: [ok("D2392", 80, 5000)] }, { control: "RV-2050", status: "19", lines: [ok("D4910", 80)] }]),
    "2-needs-a-person.835": make835("Lakeshore Benefits", "LB5530021", "2026-12-16", [
      { control: "RV-2042", lines: [ok("D2740", 50), { code: "D2950", pay: 0, adj: [["CO", "97", LIST.D2950]] }] },
      { control: "RV-2047", lines: [short] },
      { control: "RV-2044", lines: [{ code: "D3330", pay: 0, adj: [["CO", "252", LIST.D3330]] }] },
      { control: "RV-2049", lines: [ok("D0140"), ok("D7140", 80)] }]),
    "3-taken-back.835": make835("Prairie Dental Plan", "PDP91102", "2026-12-18", [
      { control: "RV-2051", status: "22", sign: -1, lines: [ok("D2391", 80)] }, { control: "RV-2051", lines: [ok("D2391", 50)] },
      { control: "RV-2048", lines: [ok("D7210", 80)] }, { control: "RV-2045", lines: [ok("D4341", 80), ok("D4341", 80)] }]),
    "5-no-contract.835": make835("Harbor Mutual", "HM4112", "2026-12-22", [
      { control: "RV-2053", lines: [ok("D1110", 100, 0, 7625), ok("D0120", 100, 0, 4150)] }, { control: "RV-2054", lines: [ok("D2740", 50, 0, 75400)] },
      { control: "RV-2055", lines: [ok("D2392", 60, 0, 16275)] }, { control: "RV-2056", lines: [ok("D7210", 80, 0, 19900)] }]),
    "4-money-missing.835": make835("Union Smile", "US0077812", "2026-12-21", [{ control: "RV-2052", lines: [{ code: "D0330", pay: 9000, adj: [["PR", "45", LIST.D0330 - 9000]] }] }]),
  };
}

export async function seed(db: PGlite) {
  if ((await db.query(`select 1 from office`)).rows.length) return false;
  await db.transaction(async (q) => {
    await q.query(`insert into office values ($1, $2)`, [NPI, "Riverside Dental"]);
    for (const payer of ["PRAIRIE DENTAL PLAN", "LAKESHORE BENEFITS", "UNION SMILE"]) for (const [c, v] of Object.entries(FEES)) await q.query(`insert into fee values ($1, $2, $3)`, [payer, c, v]);
    for (const [control, first, last, visit, codes, net = true] of CLAIMS) {
      await q.query(`insert into claim values ($1, $2, $3, $4, $5, $6)`, [control, last, first, visit, charge(codes), net]);
      for (const [n, code] of codes.entries()) await q.query(`insert into claim_line (control, n, code, charge) values ($1, $2, $3, $4)`, [control, n + 1, code, LIST[code]]);
    }
  });
  for (const f of oldFiles()) await learnFrom(db, f);
  return true;
}
export const deposits = (db: PGlite, list: [string, number, string][]) => Promise.all(list.map((d) => db.query(`insert into deposit values ($1, $2, $3) on conflict do nothing`, d)));
