/** Splits a raw X12 file into segments. The separators are declared by the file itself, in its ISA header. */
export type Segment = { id: string; e: string[]; n: number };

export class X12Error extends Error {}

export function segments(raw: string): { segs: Segment[]; sub: string } {
  const s = raw.replace(/^\uFEFF/, "").trimStart();
  if (!s.startsWith("ISA")) throw new X12Error("This is not an X12 file: it does not start with an ISA header.");
  const el = s[3];
  let at = 3;
  for (let i = 1; i < 16; i++) {
    at = s.indexOf(el, at + 1);
    if (at < 0) throw new X12Error("The ISA header is cut short.");
  }
  const sub = s[at + 1], end = s[at + 2];
  if (!sub || !end) throw new X12Error("The ISA header is cut short.");
  const segs = s.split(end).map((x) => x.replace(/^[\r\n\s]+|[\r\n]+$/g, "")).filter(Boolean)
    .map((x, n) => { const e = x.split(el); return { id: e[0], e, n: n + 1 }; });
  return { segs, sub };
}

/** "125.5" -> 12550. Money is only ever handled as whole cents. */
export function cents(v: string | undefined, where: string): number {
  const t = (v ?? "").trim();
  if (t === "") return 0;
  const m = /^([+-]?)(\d*)(?:\.(\d{0,2})0*)?$/.exec(t);
  if (!m || (m[2] === "" && !m[3])) throw new X12Error(`${where}: "${t}" is not an amount.`);
  const c = Number(m[2] || "0") * 100 + Number((m[3] ?? "").padEnd(2, "0") || "0");
  if (!Number.isSafeInteger(c)) throw new X12Error(`${where}: "${t}" is too large.`);
  return m[1] === "-" && c !== 0 ? -c : c;
}

export const usd = (c: number) => (c < 0 ? "-$" : "$") + (Math.floor(Math.abs(c) / 100)).toLocaleString("en-US") + "." + String(Math.abs(c) % 100).padStart(2, "0");
export const day = (d: string | undefined) => (/^\d{8}/.test(d ?? "") ? `${d!.slice(0, 4)}-${d!.slice(4, 6)}-${d!.slice(6, 8)}` : null);
