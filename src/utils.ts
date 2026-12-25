const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const eur0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

/** Centimes -> "1 234,56 €" */
export const money = (cents: number) => eur.format(cents / 100);
/** Centimes -> "1 235 €" (arrondi, pour les graphiques) */
export const money0 = (cents: number) => eur0.format(cents / 100);

/** "12,5" / "12.50" / "1 200" -> centimes, ou null si invalide */
export function parseAmount(input: string): number | null {
  const clean = input.replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
  const cents = Math.round(parseFloat(clean) * 100);
  return cents > 0 ? cents : null;
}

export const centsToInput = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

export const uid = () => crypto.randomUUID();

const pad = (n: number) => String(n).padStart(2, '0');

export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "AAAA-MM" du mois courant */
export const currentMonth = () => todayISO().slice(0, 7);

export function addMonths(ym: string, delta: number) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** Décale une date AAAA-MM-JJ de n jours (calcul en UTC : pas de souci d'heure d'été). */
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);

/** Écart en jours entre deux dates AAAA-MM-JJ (positif si b est après a). */
export const diffDays = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export function daysInMonth(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/** Date AAAA-MM-JJ pour un jour donné, ramené au dernier jour du mois si besoin. */
export const dateInMonth = (ym: string, day: number) => `${ym}-${pad(Math.min(day, daysInMonth(ym)))}`;

export const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

export function monthLabel(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  const s = `${MONTHS[m - 1]} ${y}`;
  return s[0].toUpperCase() + s.slice(1);
}

export function dayLabel(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const s = new Date(y, m - 1, d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  return s[0].toUpperCase() + s.slice(1);
}

/** Variation en % (null si la base est nulle). */
export const pctChange = (now: number, before: number) => (before === 0 ? null : ((now - before) / before) * 100);

export const fmtPct = (v: number, signed = false) =>
  `${signed && v > 0 ? '+' : ''}${v.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} %`;
