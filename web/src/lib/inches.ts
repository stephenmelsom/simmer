// Shop-measurement helpers shared by the woodworking widgets.

const MM_PER_IN = 25.4;

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

/** Inches → nearest 1/denom as a tape-measure string: 1.37 → `1 3/8"` (denom 8). */
export function toFraction(inches: number, denom = 32): string {
  if (!Number.isFinite(inches)) return "—";
  const sign = inches < 0 ? "-" : "";
  const ticks = Math.round(Math.abs(inches) * denom);
  const whole = Math.floor(ticks / denom);
  let num = ticks % denom;
  let den = denom;
  if (num) {
    const g = gcd(num, den);
    num /= g;
    den /= g;
  }
  if (!whole && !num) return `0"`;
  const frac = num ? `${num}/${den}` : "";
  return `${sign}${whole ? whole : ""}${whole && frac ? " " : ""}${frac}"`;
}

/**
 * Parse a length a woodworker would type into inches:
 * `1 3/8`, `1-3/8`, `3/8`, `1.375`, `1.375"`, `35mm`, `3.5 cm`, `2'`, `2' 6`.
 * Returns null when it doesn't look like a length.
 */
export function parseLength(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/[″”]/g, '"').replace(/[′’]/g, "'");
  if (!s) return null;

  const metric = /^(\d+(?:\.\d+)?|\.\d+)\s*(mm|cm|m)$/.exec(s);
  if (metric) {
    const n = Number(metric[1]);
    const mm = metric[2] === "mm" ? n : metric[2] === "cm" ? n * 10 : n * 1000;
    return mm / MM_PER_IN;
  }

  // Optional feet part, then an inches part.
  const feet = /^(\d+(?:\.\d+)?)\s*'\s*(.*)$/.exec(s);
  const ft = feet ? Number(feet[1]) : 0;
  const rest = (feet ? feet[2] : s).replace(/(in|")$/, "").trim();
  if (!rest) return feet ? ft * 12 : null;

  const mixed = /^(?:(\d+)[\s-]+)?(\d+)\s*\/\s*(\d+)$/.exec(rest);
  if (mixed) {
    const den = Number(mixed[3]);
    if (!den) return null;
    return ft * 12 + Number(mixed[1] ?? 0) + Number(mixed[2]) / den;
  }
  const dec = /^(\d+(?:\.\d+)?|\.\d+)$/.exec(rest);
  if (dec) return ft * 12 + Number(dec[1]);
  return null;
}

export const inToMm = (inches: number) => inches * MM_PER_IN;
