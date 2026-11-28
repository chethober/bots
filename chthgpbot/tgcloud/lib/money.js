// Money as integers: every amount is kept in minor units (cents) and shown with the pool's
// number of decimals, so splits never drift by a floating-point error. Pure module.

// Currencies written without decimals; any other label gets two.
const ZERO_DECIMAL = new Set(['IRR', 'IRT', 'TMN', 'JPY', 'KRW', 'VND', 'CLP', 'ISK', 'UGX', 'XAF', 'XOF', 'XPF', 'PYG', 'RWF', 'KMF', 'DJF', 'GNF', 'VUV', 'BIF']);

// Far below Number.MAX_SAFE_INTEGER, so thousands of expenses can be summed exactly.
export const MAX_MINOR = 10 ** 12;
export const MAX_DECIMALS = 3;

/** The decimals a currency label implies (IRR → 0, USD → 2, anything else → 2). */
export const decimalsFor = (currency) => (ZERO_DECIMAL.has(String(currency ?? '').toUpperCase()) ? 0 : 2);

const DIGITS = { '۰': 0, '۱': 1, '۲': 2, '۳': 3, '۴': 4, '۵': 5, '۶': 6, '۷': 7, '۸': 8, '۹': 9, '٠': 0, '١': 1, '٢': 2, '٣': 3, '٤': 4, '٥': 5, '٦': 6, '٧': 7, '٨': 8, '٩': 9 };

/** Persian and Arabic-Indic digits and separators → ASCII ("۱۲٫۵" → "12.5"). */
export const normalizeDigits = (s) => String(s ?? '').replace(/[۰-۹٠-٩]/g, (c) => DIGITS[c]).replace(/٫/g, '.').replace(/٬/g, ',');

const validGroups = (groups) => groups.length > 1 && groups[0].length >= 1 && groups[0].length <= 3
  && groups.slice(1).every((g) => /^\d{3}$/.test(g)) && /^\d+$/.test(groups[0]);

/**
 * "12", "12.5", "12,50", "1,200.75", "1.200,75", "۱۲٫۵" → minor units (1200, 1250, …), or null when
 * it isn't a positive amount with at most `decimals` decimals. A lone "," or "." followed by
 * exactly three digits is a thousands separator ("1,200" → 1200), never a decimal point.
 */
export function parseAmount(raw, decimals = 2) {
  let s = normalizeDigits(raw).trim().replace(/[\s'’_]/g, '').replace(/[$€£¥₽₺₹﷼]/g, '');
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const sepAt = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  let int = s;
  let frac = '';
  if (sepAt >= 0) {
    const sep = s[sepAt];
    const other = sep === '.' ? ',' : '.';
    const before = s.slice(0, sepAt);
    const after = s.slice(sepAt + 1);
    if (before.includes(other)) {
      if (before.includes(sep) || !validGroups(before.split(other))) return null;
      int = before.split(other).join('');
      frac = after;
    } else if (before.includes(sep)) {
      const groups = s.split(sep);
      if (!validGroups(groups)) return null;
      int = groups.join('');
    } else if (after.length === 3 && before.length >= 1 && before.length <= 3 && decimals < 3) {
      int = before + after;
    } else {
      int = before;
      frac = after;
    }
  }
  if (int === '' && frac === '') return null;
  if (!/^\d*$/.test(int) || !/^\d*$/.test(frac) || frac.length > decimals) return null;
  const minor = Number(int || '0') * 10 ** decimals + Number(frac.padEnd(decimals, '0') || '0');
  return Number.isSafeInteger(minor) && minor > 0 && minor <= MAX_MINOR ? minor : null;
}

const group = (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** 123456 → "1,234.56" (with the label after it: "1,234.56 EUR"). Negative amounts keep their sign. */
export function formatAmount(minor, decimals = 2, currency = '') {
  const n = Math.abs(Math.round(Number(minor) || 0));
  const digits = String(n).padStart(decimals + 1, '0');
  const int = group(digits.slice(0, digits.length - decimals));
  const text = decimals ? `${int}.${digits.slice(-decimals)}` : int;
  return `${minor < 0 ? '-' : ''}${text}${currency ? ` ${currency}` : ''}`;
}

/** What a pool writes after an amount: its currency label, as typed (letters, symbols). */
export function parseCurrency(raw) {
  const s = String(raw ?? '').trim();
  return /^[^\s<>&"]{1,8}$/u.test(s) ? s.toUpperCase() : null;
}
