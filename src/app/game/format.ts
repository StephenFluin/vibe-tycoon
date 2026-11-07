/** The symbol shown next to money. Purely cosmetic: the numbers never change. */
export let currency = '$';
export function setCurrency(c: string) {
  currency = c;
}
export function money(n: number): string {
  return currency + fmt(n);
}

const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

/** 1234567 → "1.23M". Small numbers keep a decimal so early progress is visible. */
export function fmt(n: number): string {
  if (!isFinite(n)) return '∞';
  if (n < 0) return '-' + fmt(-n);
  if (n < 1000) {
    if (n >= 100 || Number.isInteger(n)) return Math.floor(n).toString();
    return n < 10 ? (Math.floor(n * 10) / 10).toString() : Math.floor(n).toString();
  }
  let tier = Math.floor(Math.log10(n) / 3);
  if (tier >= SUFFIXES.length) return n.toExponential(2).replace('+', '');
  let scaled = n / Math.pow(1000, tier);
  // avoid "1000K" from rounding
  if (scaled >= 999.5 && tier < SUFFIXES.length - 1) {
    scaled /= 1000;
    tier++;
  }
  const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return scaled.toFixed(digits) + SUFFIXES[tier];
}

export function fmtTime(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return (h > 0 ? h + ':' : '') + mm + ':' + String(sec).padStart(2, '0');
}
