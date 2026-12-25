import Dexie, { type Table } from 'dexie';

export type TxType = 'expense' | 'income';

/** Champs communs à toutes les données synchronisées. */
interface SyncFields {
  id: string;
  /** Date de dernière modification (ms) : la plus récente gagne lors de la synchro. */
  updatedAt: number;
  /** Suppression « douce » pour que la suppression se propage aux autres appareils. */
  deleted: boolean;
  /** 1 = modifié localement, pas encore envoyé au serveur. */
  dirty: 0 | 1;
}

export interface Category extends SyncFields {
  name: string;
  icon: string;
  type: TxType;
  /** Budget mensuel en centimes (dépenses uniquement). */
  budget: number | null;
  position: number;
}

export interface Transaction extends SyncFields {
  type: TxType;
  /** Montant en centimes, toujours positif. */
  amount: number;
  categoryId: string;
  /** Format AAAA-MM-JJ */
  date: string;
  note: string;
  payment: string;
  recurringId: string | null;
}

export interface Recurring extends SyncFields {
  type: TxType;
  amount: number;
  categoryId: string;
  note: string;
  payment: string;
  /** Jour du mois (1-31, ramené au dernier jour si le mois est plus court). */
  day: number;
  /** Format AAAA-MM */
  startMonth: string;
  endMonth: string | null;
  active: boolean;
  /** Rythme en jours (28 = toutes les 4 semaines). Vide = chaque mois, au jour `day`. */
  everyDays?: number | null;
  /** Date d'un premier prélèvement (AAAA-MM-JJ), point de départ du rythme en jours. */
  startDate?: string | null;
}

export type TableName = 'categories' | 'transactions' | 'recurrings';

class AppDB extends Dexie {
  categories!: Table<Category, string>;
  transactions!: Table<Transaction, string>;
  recurrings!: Table<Recurring, string>;

  constructor() {
    super('butin');
    this.version(1).stores({
      categories: 'id, dirty',
      transactions: 'id, date, categoryId, recurringId, dirty',
      recurrings: 'id, dirty',
    });
  }
}

export const db = new AppDB();

export const PAYMENT_METHODS = ['Carte', 'Virement', 'Prélèvement', 'Espèces', 'Chèque', 'Autre'];

/** Ids fixes : deux appareils qui créent les catégories par défaut obtiennent les mêmes. */
const DEFAULT_CATEGORIES: Array<[string, string, string, TxType]> = [
  ['cat-logement', 'Logement', '🏠', 'expense'],
  ['cat-courses', 'Courses', '🛒', 'expense'],
  ['cat-transport', 'Transport', '🚗', 'expense'],
  ['cat-factures', 'Factures & énergie', '💡', 'expense'],
  ['cat-abonnements', 'Abonnements', '📺', 'expense'],
  ['cat-sante', 'Santé', '💊', 'expense'],
  ['cat-restaurants', 'Restaurants', '🍽️', 'expense'],
  ['cat-loisirs', 'Loisirs', '🎮', 'expense'],
  ['cat-shopping', 'Shopping', '🛍️', 'expense'],
  ['cat-assurances', 'Assurances', '🛡️', 'expense'],
  ['cat-voyages', 'Voyages', '✈️', 'expense'],
  ['cat-cadeaux', 'Cadeaux', '🎁', 'expense'],
  ['cat-impots', 'Impôts & taxes', '🏛️', 'expense'],
  ['cat-epargne', 'Épargne', '🐷', 'expense'],
  ['cat-autre-dep', 'Autre', '📦', 'expense'],
  ['cat-salaire', 'Salaire', '💼', 'income'],
  ['cat-primes', 'Primes', '⭐', 'income'],
  ['cat-remboursements', 'Remboursements', '↩️', 'income'],
  ['cat-ventes', 'Ventes', '🏷️', 'income'],
  ['cat-autre-rev', 'Autre revenu', '💶', 'income'],
  ['cat-retrait-epargne', "Retrait d'épargne", '🏦', 'income'],
];

/**
 * Épargne : un versement (dépense « Épargne ») ou un retrait (revenu « Retrait d'épargne »)
 * est un simple transfert d'argent. Il n'est compté ni dans les dépenses ni dans les revenus.
 */
export const SAVINGS_OUT = 'cat-epargne';
export const SAVINGS_IN = 'cat-retrait-epargne';
export const isSavings = (categoryId: string) => categoryId === SAVINGS_OUT || categoryId === SAVINGS_IN;

/**
 * Crée les catégories par défaut absentes (y compris celles ajoutées dans une version récente).
 * Une catégorie supprimée reste marquée supprimée : elle n'est pas recréée.
 */
export async function seedDefaults() {
  const existing = new Set((await db.categories.toArray()).map((c) => c.id));
  // updatedAt = 0 : la version du serveur, si elle existe, l'emporte toujours.
  const missing = DEFAULT_CATEGORIES
    .map(([id, name, icon, type], i) => ({
      id, name, icon, type, budget: null, position: i, updatedAt: 0, deleted: false, dirty: 1 as const,
    }))
    .filter((c) => !existing.has(c.id));
  if (missing.length) await db.categories.bulkPut(missing);
}
