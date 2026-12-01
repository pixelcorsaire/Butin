import { useLiveQuery } from 'dexie-react-hooks';
import { db, isSavings, SAVINGS_IN, SAVINGS_OUT, type Category, type Recurring, type Transaction } from './db';
import { addMonths, currentMonth, dateInMonth, todayISO } from './utils';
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
export const recurringTxId = (recurringId: string, ym: string) => `rec-${recurringId}-${ym}`;

/**
 * Crée les opérations des dépenses/revenus récurrents dont la date est passée.
 * Une opération supprimée à la main n'est pas recréée (elle reste marquée supprimée).
 */
export async function generateRecurring() {
  const today = todayISO();
  const nowYm = currentMonth();
  const recs = (await db.recurrings.toArray()).filter((r) => !r.deleted && r.active);
  const toAdd: Transaction[] = [];

  for (const r of recs) {
    // Sécurité : jamais plus de 3 ans d'historique généré d'un coup.
    let ym = r.startMonth < addMonths(nowYm, -36) ? addMonths(nowYm, -36) : r.startMonth;
    while (ym <= nowYm && (!r.endMonth || ym <= r.endMonth)) {
      const date = dateInMonth(ym, r.day);
      if (date <= today) {
        const id = recurringTxId(r.id, ym);
        if (!(await db.transactions.get(id))) {
          toAdd.push({
            id, type: r.type, amount: r.amount, categoryId: r.categoryId, date,
            note: r.note, payment: r.payment, recurringId: r.id, ...stamp(),
          });
        }
      }
      ym = addMonths(ym, 1);
    }
  }
  if (toAdd.length) {
    await db.transactions.bulkPut(toAdd);
    scheduleSync();
  }
}

/** Récurrents actifs du mois pas encore passés (prélèvements à venir). */
export function upcomingRecurring(recs: Recurring[], ym: string) {
  const today = todayISO();
  return recs.filter((r) => {
    if (!r.active || r.startMonth > ym || (r.endMonth && r.endMonth < ym)) return false;
    return dateInMonth(ym, r.day) > today;
  });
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
