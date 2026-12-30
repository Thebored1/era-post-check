/** Turns an 835 (electronic remittance advice) into typed remittances. It reads; it does not judge. */
import { cents, day, segments, X12Error, type Segment } from "./x12.ts";

export type Adj = { group: string; reason: string; amount: number };
export type Line = { code: string; billedCode: string | null; charge: number; paid: number; units: number; date: string | null; control: string | null; adj: Adj[]; remarks: string[] };
export type EraClaim = {
  seq: number; control: string; status: string; charge: number; paid: number; patientResp: number; payerControl: string;
  last: string; first: string; member: string; date: string | null; adj: Adj[]; lines: Line[]; remarks: string[];
};
export type ProviderAdj = { reason: string; ref: string; amount: number };
export type Remit = {
  payer: string; payerId: string; payee: string; payeeNpi: string; total: number; method: string; date: string | null;
  trace: string; claims: EraClaim[]; provAdj: ProviderAdj[];
};

function adjustments(s: Segment, out: Adj[]) {
  for (let i = 2; i < s.e.length; i += 3) {
    if (!s.e[i]) continue;
    out.push({ group: s.e[1], reason: s.e[i], amount: cents(s.e[i + 1], `CAS segment ${s.n}`) });
  }
}
/** "AD:D2740:22" -> "D2740" */
const proc = (v: string | undefined, sub: string) => { const p = (v ?? "").split(sub); return p.length > 1 ? p[1] : p[0]; };

export function parse835(raw: string): Remit[] {
  const { segs, sub } = segments(raw);
  const gs = segs.find((s) => s.id === "GS");
  if (gs && gs.e[1] !== "HP") throw new X12Error(`This file holds "${gs.e[1]}" transactions, not remittances (HP).`);
  const out: Remit[] = [];
  let r: Remit | null = null, c: EraClaim | null = null, l: Line | null = null, party = "", open: Segment | null = null, count = 0;
  for (const s of segs) {
    if (open) count++;
    switch (s.id) {
      case "ST":
        if (s.e[1] !== "835") throw new X12Error(`Transaction ${s.e[2]} is a ${s.e[1]}, not an 835.`);
        if (open) throw new X12Error(`Transaction ${open.e[2]} never ends.`);
        open = s; count = 1; c = null; l = null; party = "";
        r = { payer: "", payerId: "", payee: "", payeeNpi: "", total: 0, method: "", date: null, trace: "", claims: [], provAdj: [] };
        break;
      case "SE":
        if (!r || !open) throw new X12Error("A transaction ends without starting.");
        if (Number(s.e[1]) !== count) throw new X12Error(`Transaction ${open.e[2]} should hold ${s.e[1]} segments but has ${count}. The file may be cut or edited.`);
        if (s.e[2] !== open.e[2]) throw new X12Error(`Transaction ${open.e[2]} ends with a different number (${s.e[2]}).`);
        out.push(r); r = null; open = null; break;
      case "BPR":
        if (!r) break;
        r.total = cents(s.e[2], "BPR02") * (s.e[3] === "D" ? -1 : 1); r.method = s.e[4] ?? ""; r.date = day(s.e[16]); break;
      case "TRN": if (r && !r.trace) { r.trace = s.e[2] ?? ""; r.payerId ||= s.e[3] ?? ""; } break;
      case "N1":
        if (!r || c) break;
        party = s.e[1];
        if (party === "PR") r.payer = s.e[2] ?? "";
        if (party === "PE") { r.payee = s.e[2] ?? ""; if (s.e[3] === "XX") r.payeeNpi = s.e[4] ?? ""; }
        break;
      case "REF":
        if (l && s.e[1] === "6R") l.control = s.e[2]; break;
      case "CLP":
        if (!r) break;
        l = null;
        c = { seq: r.claims.length + 1, control: s.e[1] ?? "", status: s.e[2] ?? "", charge: cents(s.e[3], "CLP03"), paid: cents(s.e[4], "CLP04"), patientResp: cents(s.e[5], "CLP05"),
          payerControl: s.e[7] ?? "", last: "", first: "", member: "", date: null, adj: [], lines: [], remarks: [] };
        r.claims.push(c); break;
      case "NM1": if (c && !l && s.e[1] === "QC") { c.last = s.e[3] ?? ""; c.first = s.e[4] ?? ""; c.member = s.e[9] ?? ""; } break;
      case "CAS": if (c) adjustments(s, l ? l.adj : c.adj); break;
      case "DTM":
        if (l && ["472", "150"].includes(s.e[1])) l.date = day(s.e[2]);
        else if (c && !l && ["232", "233"].includes(s.e[1])) c.date ??= day(s.e[2]);
        else if (r && !c && s.e[1] === "405") r.date ??= day(s.e[2]);
        break;
      case "SVC":
        if (!c) break;
        l = { code: proc(s.e[1], sub), billedCode: s.e[6] ? proc(s.e[6], sub) : null, charge: cents(s.e[2], "SVC02"), paid: cents(s.e[3], "SVC03"), units: s.e[5] ? Number(s.e[5]) : 1, date: null, control: null, adj: [], remarks: [] };
        c.lines.push(l); break;
      case "LQ": if (l && s.e[1] === "HE") l.remarks.push(s.e[2]); break;
      case "MOA": case "MIA": if (c) c.remarks.push(...s.e.slice(3).filter((x) => /^[MN][A-Z]?\d+$/.test(x))); break;
      case "PLB":
        if (!r) break;
        for (let i = 3; i + 1 < s.e.length; i += 2) {
          if (!s.e[i]) continue;
          const [reason, ref = ""] = s.e[i].split(sub);
          r.provAdj.push({ reason, ref, amount: cents(s.e[i + 1], "PLB04") });
        }
        break;
    }
  }
  if (open) throw new X12Error(`Transaction ${open.e[2]} never ends. The file is probably cut short.`);
  if (!out.length) throw new X12Error("The file holds no remittance.");
  for (const x of out) for (const k of x.claims) k.date ??= k.lines[0]?.date ?? null;
  return out;
}
