import { useLiveQuery } from 'dexie-react-hooks';
import { db, isSavings, SAVINGS_IN, SAVINGS_OUT, type Category, type Recurring, type Transaction } from './db';
import { addDays, addMonths, currentMonth, dateInMonth, diffDays, todayISO } from './utils';
import { scheduleSync } from './sync';

// ---------- Lecture (réactive : l'écran se met à jour tout seul) ----------

export function useCategories() {
  return useLiveQuery(
    async () => (await db.categories.toArray()).filter((c) => !c.deleted).sort((a, b) => a.position - b.position),
    [],
    [] as Category[],
  );
}

/** Toutes les catégories, y compris supprimées (pour afficher les anciennes opérations). */
export function useCategoryMap() {
  return useLiveQuery(
    async () => new Map((await db.categories.toArray()).map((c) => [c.id, c])),
    [],
    new Map<string, Category>(),
  );
}

/** Opérations entre deux dates incluses (AAAA-MM-JJ). */
export function useTransactions(from: string, to: string) {
  return useLiveQuery(
    async () =>
      (await db.transactions.where('date').between(from, to, true, true).toArray())
        .filter((t) => !t.deleted)
        .sort((a, b) => (a.date === b.date ? b.updatedAt - a.updatedAt : a.date < b.date ? 1 : -1)),
    [from, to],
    undefined as Transaction[] | undefined,
  );
}

export const monthRange = (ym: string): [string, string] => [`${ym}-01`, `${ym}-31`];
export const yearRange = (y: number): [string, string] => [`${y}-01-01`, `${y}-12-31`];

export function useRecurrings() {
  return useLiveQuery(
    async () => (await db.recurrings.toArray()).filter((r) => !r.deleted).sort((a, b) => a.day - b.day),
    [],
    [] as Recurring[],
  );
}

// ---------- Écriture (toujours en local d'abord, puis synchro) ----------

type Editable<T> = Omit<T, 'updatedAt' | 'deleted' | 'dirty'>;

const stamp = () => ({ updatedAt: Date.now(), deleted: false, dirty: 1 as const });

export async function saveTransaction(t: Editable<Transaction>) {
  await db.transactions.put({ ...t, ...stamp() });
  scheduleSync();
}

export async function saveCategory(c: Editable<Category>) {
  await db.categories.put({ ...c, ...stamp() });
  scheduleSync();
}

export async function saveRecurring(r: Editable<Recurring>) {
  await db.recurrings.put({ ...r, ...stamp() });
  await generateRecurring();
  scheduleSync();
}

export async function softDelete(table: 'transactions' | 'categories' | 'recurrings', id: string) {
  await db.table(table).update(id, { deleted: true, updatedAt: Date.now(), dirty: 1 });
  scheduleSync();
}

/** Id déterministe : deux appareils génèrent la même opération, sans doublon. */
export const recurringTxId = (recurringId: string, period: string) => `rec-${recurringId}-${period}`;

/**
 * Échéances d'un récurrent entre deux dates incluses.
 * Mensuel : une par mois (id « …-AAAA-MM »). Tous les X jours : id « …-AAAA-MM-JJ ».
 */
export function occurrences(r: Recurring, from: string, to: string) {
  const out: Array<{ id: string; date: string }> = [];
  if (r.everyDays && r.startDate) {
    const skip = Math.max(0, Math.ceil(diffDays(r.startDate, from) / r.everyDays));
    for (let date = addDays(r.startDate, skip * r.everyDays); date <= to; date = addDays(date, r.everyDays)) {
      if (r.endMonth && date.slice(0, 7) > r.endMonth) break;
      out.push({ id: recurringTxId(r.id, date), date });
    }
    return out;
  }
  let ym = from.slice(0, 7) > r.startMonth ? from.slice(0, 7) : r.startMonth;
  for (; ym <= to.slice(0, 7) && (!r.endMonth || ym <= r.endMonth); ym = addMonths(ym, 1)) {
    const date = dateInMonth(ym, r.day);
    if (date >= from && date <= to) out.push({ id: recurringTxId(r.id, ym), date });
  }
  return out;
}

/** Coût moyen sur un an (28 jours = environ 13 fois par an). */
export const yearlyCost = (r: Recurring) => Math.round(r.amount * (r.everyDays ? 365 / r.everyDays : 12));

/** « Le 5 de chaque mois », « Toutes les 4 semaines », « Tous les 30 jours ». */
export function frequencyLabel(r: Recurring) {
  if (!r.everyDays) return `Le ${r.day} de chaque mois`;
  if (r.everyDays === 1) return 'Tous les jours';
  if (r.everyDays === 7) return 'Toutes les semaines';
  return r.everyDays % 7 === 0 ? `Toutes les ${r.everyDays / 7} semaines` : `Tous les ${r.everyDays} jours`;
}

/**
 * Cette échéance est-elle déjà couverte par une opération créée avec un AUTRE rythme ou une autre
 * date de départ ? Évite un doublon quand on passe un récurrent de « mensuel » à « 4 semaines ».
 */
function alreadyCovered(r: Recurring, date: string, existing: Transaction[]) {
  const margin = r.everyDays ? Math.floor((r.everyDays - 1) / 2) : 13;
  return existing.some((t) => {
    const byDays = t.id.match(/-(\d{4}-\d{2}-\d{2})$/)?.[1];
    if (!r.everyDays && !byDays) return false; // mensuel vers mensuel : l'id suffit
    return Math.abs(diffDays(byDays ?? t.date, date)) <= margin;
  });
}

/**
 * Crée les opérations des dépenses/revenus récurrents dont la date est passée.
 * Une opération supprimée à la main n'est pas recréée (elle reste marquée supprimée).
 */
export async function generateRecurring() {
  const today = todayISO();
  // Sécurité : jamais plus de 3 ans d'historique généré d'un coup.
  const oldest = `${addMonths(currentMonth(), -36)}-01`;
  const recs = (await db.recurrings.toArray()).filter((r) => !r.deleted && r.active);
  const toAdd: Transaction[] = [];

  for (const r of recs) {
    const existing = await db.transactions.where('recurringId').equals(r.id).toArray();
    for (const { id, date } of occurrences(r, oldest, today)) {
      if ((await db.transactions.get(id)) || alreadyCovered(r, date, existing)) continue;
      // Déjà saisie à la main ou importée du relevé (même montant et catégorie, à quelques jours près).
      const margin = r.everyDays ? Math.min(4, Math.floor((r.everyDays - 1) / 2)) : 4;
      const near = await db.transactions.where('date').between(addDays(date, -margin), addDays(date, margin), true, true).toArray();
      if (near.some((t) => !t.deleted && !t.recurringId && t.type === r.type && t.amount === r.amount && t.categoryId === r.categoryId)) continue;
      toAdd.push({
        id, type: r.type, amount: r.amount, categoryId: r.categoryId, date,
        note: r.note, payment: r.payment, recurringId: r.id, ...stamp(),
      });
    }
  }
  if (toAdd.length) {
    await db.transactions.bulkPut(toAdd);
    scheduleSync();
  }
}

/** Échéances du mois pas encore passées (un récurrent peut y tomber plusieurs fois). */
export function upcomingRecurring(recs: Recurring[], ym: string) {
  const from = addDays(todayISO(), 1);
  return recs
    .filter((r) => r.active)
    .flatMap((r) => occurrences(r, from, dateInMonth(ym, 31)).map((o) => ({ ...r, txId: o.id, date: o.date })))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- Calculs ----------

/**
 * income / expense : hors mouvements d'épargne.
 * saved : versé sur l'épargne moins retiré.
 * balance : revenus − dépenses (ce que tu n'as pas dépensé).
 * cash : ce qui reste réellement sur le compte (balance − saved).
 */
export function totals(txs: Transaction[]) {
  let income = 0, expense = 0, savedIn = 0, savedOut = 0;
  for (const t of txs) {
    if (t.categoryId === SAVINGS_OUT && t.type === 'expense') savedIn += t.amount;
    else if (t.categoryId === SAVINGS_IN && t.type === 'income') savedOut += t.amount;
    else if (t.type === 'income') income += t.amount;
    else expense += t.amount;
  }
  const balance = income - expense;
  const saved = savedIn - savedOut;
  return { income, expense, balance, savedIn, savedOut, saved, cash: balance - saved };
}

/** Totaux par catégorie, hors épargne. */
export function byCategory(txs: Transaction[], type: 'expense' | 'income' = 'expense') {
  const map = new Map<string, number>();
  for (const t of txs) {
    if (t.type === type && !isSavings(t.categoryId)) map.set(t.categoryId, (map.get(t.categoryId) ?? 0) + t.amount);
  }
  return map;
}
