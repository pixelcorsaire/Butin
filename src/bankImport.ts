import { db, SAVINGS_IN, SAVINGS_OUT, type Category, type Transaction, type TxType } from './db';
import { recurringTxId } from './data';
import { addMonths, dateInMonth } from './utils';

/**
 * Import d'un export CSV de la Caisse d'Épargne (et des banques au format proche).
 * Colonnes attendues : Date operation, Libelle simplifie, Libelle operation, Reference,
 * Type operation, Categorie, Sous categorie, Debit, Credit (séparateur « ; »).
 * Le fichier est lu sur l'appareil : rien n'est envoyé ailleurs.
 */

export interface BankLine {
  date: string; // AAAA-MM-JJ
  label: string;
  rawLabel: string;
  reference: string;
  opType: string;
  bankCat: string;
  bankSub: string;
  type: TxType;
  amount: number; // centimes, positif
}

export type RowStatus = 'new' | 'imported' | 'duplicate' | 'internal' | 'review';

export interface ImportRow extends BankLine {
  key: string;
  id: string;
  recurringId: string | null;
  payment: string;
  categoryId: string;
  include: boolean;
  status: RowStatus;
}

// ---------- Lecture du fichier ----------

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** UTF-8 si possible, sinon Windows-1252 (exports bancaires « Excel »). */
export async function readText(file: File) {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

function splitCsvLine(line: string, sep: string) {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function parseDate(s: string) {
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function parseCents(s: string) {
  const v = s.replace(/[\s +€]/g, '').replace(',', '.');
  if (!v) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s'.\-/])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

/** Libellé lisible : « PAYPAL » seul ne dit rien, on garde alors le détail (« Paypal Spotify »). */
function cleanLabel(simple: string, op: string) {
  const detailed = op.replace(/^(CB|PRLV( SEPA)?|VIR( SEPA| INST)?)\s+/i, '').replace(/\s+FACT\s+\d{6}$/i, '').trim();
  const generic = ['PAYPAL', 'SUMUP', 'LYDIA', 'AMAZON'];
  const base = simple && !generic.includes(simple.toUpperCase()) ? simple : detailed || simple;
  return titleCase(base);
}

export function parseBankCsv(text: string): BankLine[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) throw new Error('Le fichier est vide.');
  const sep = (lines[0].match(/;/g)?.length ?? 0) >= (lines[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const head = splitCsvLine(lines[0], sep).map(norm);
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const c = {
    date: col('date operation'),
    dateCompta: col('date de comptabilisation', 'date'),
    simple: col('libelle simplifie'),
    op: col('libelle operation', 'libelle'),
    ref: col('reference'),
    type: col('type operation'),
    cat: col('categorie'),
    sub: col('sous categorie'),
    debit: col('debit'),
    credit: col('credit'),
  };
  if ((c.date < 0 && c.dateCompta < 0) || (c.simple < 0 && c.op < 0) || c.debit < 0 || c.credit < 0) {
    throw new Error("Format non reconnu : il faut l'export CSV des opérations (colonnes Date, Libellé, Débit, Crédit).");
  }
  if (lines.length === 1) throw new Error("Le fichier ne contient aucune opération. Vérifie la période choisie lors de l'export.");

  const out: BankLine[] = [];
  for (const line of lines.slice(1)) {
    const f = splitCsvLine(line, sep);
    const get = (i: number) => (i >= 0 ? f[i] ?? '' : '');
    const date = parseDate(get(c.date)) ?? parseDate(get(c.dateCompta));
    const debit = parseCents(get(c.debit));
    const credit = parseCents(get(c.credit));
    if (!date || (!debit && !credit)) continue;
    const simple = get(c.simple), op = get(c.op);
    out.push({
      date,
      label: cleanLabel(simple, op),
      rawLabel: op || simple,
      reference: get(c.ref),
      opType: get(c.type),
      bankCat: get(c.cat),
      bankSub: get(c.sub),
      type: debit ? 'expense' : 'income',
      amount: Math.abs(debit || credit),
    });
  }
  return out;
}

// ---------- Moyen de paiement ----------

function paymentOf(opType: string, rawLabel: string) {
  const t = norm(opType + ' ' + rawLabel);
  if (t.includes('carte') || /^cb /.test(norm(rawLabel))) return 'Carte';
  if (t.includes('prelevement') || t.includes('prlv') || t.includes('frais') || t.includes('cotisation')) return 'Prélèvement';
  if (t.includes('virement') || t.includes('vir ')) return 'Virement';
  if (t.includes('cheque')) return 'Chèque';
  if (t.includes('retrait')) return 'Espèces';
  return 'Autre';
}

// ---------- Catégorie proposée ----------

const KEYWORDS: Array<[RegExp, string, TxType | null]> = [
  [/netflix|spotify|disney|twitch|deezer|canal\+|prime video|youtube|apple\.com|icloud|ligue 1|dazn|crunchyroll|anthropic|claude|openai|chatgpt|xbox|playstation|nintendo/, 'cat-abonnements', 'expense'],
  [/mutuelle|cpam|ameli|caisse primaire/, 'cat-remboursements', 'income'],
  [/salaire|paie |paye /, 'cat-salaire', 'income'],
  [/loyer/, 'cat-logement', 'expense'],
  [/dgfip|impot|tresor public/, 'cat-impots', 'expense'],
  [/pharmacie|medecin|docteur|dentiste|kine|opticien/, 'cat-sante', 'expense'],
];

function findByName(cats: Category[], type: TxType, ...words: string[]) {
  return cats.find((c) => c.type === type && words.some((w) => norm(c.name).includes(w)))?.id;
}

function fromBankCategory(l: BankLine, cats: Category[]): string | undefined {
  const cat = norm(l.bankCat), sub = norm(l.bankSub);
  if (l.type === 'income') {
    if (cat.includes('epargne')) return SAVINGS_IN;
    if (sub.includes('salaire') || cat.includes('salaire')) return 'cat-salaire';
    if (sub.includes('rembourse')) return 'cat-remboursements';
    return undefined;
  }
  if (cat.includes('epargne')) return SAVINGS_OUT;
  if (/restaurant|restauration|fast/.test(sub)) return 'cat-restaurants';
  if (cat.includes('alimentation')) return 'cat-courses';
  if (/voyage|hotel|hebergement|avion|train/.test(sub)) return 'cat-voyages';
  if (cat.includes('transport') || /carburant|vehicule|peage|parking/.test(sub)) return 'cat-transport';
  if (/loyer|traite/.test(sub)) return 'cat-logement';
  if (/internet|telephon|electricite|gaz|eau|energie/.test(sub)) return 'cat-factures';
  if (cat.includes('logement')) return 'cat-logement';
  if (sub.includes('frais bancaire')) return findByName(cats, 'expense', 'banque', 'frais') ?? 'cat-factures';
  if (cat.includes('banque') || sub.includes('assurance')) return 'cat-assurances';
  if (cat.includes('sante')) return 'cat-sante';
  if (cat.includes('impot') || cat.includes('taxe')) return 'cat-impots';
  if (/coiffeur|soins du corps|beaute|parfum|cosmetique/.test(sub)) {
    return findByName(cats, 'expense', 'hygiene', 'beaute', 'soin') ?? 'cat-shopping';
  }
  if (sub.includes('animaux')) return findByName(cats, 'expense', 'animaux', 'animal', 'veto') ?? 'cat-autre-dep';
  if (/cadeau/.test(sub)) return 'cat-cadeaux';
  if (cat.includes('loisirs')) return 'cat-loisirs';
  if (cat.includes('shopping')) return 'cat-shopping';
  return undefined;
}

// ---------- Préparation de l'import ----------

const dayDiff = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * Pour chaque ligne : id stable (référence bancaire), détection de ce qui est déjà dans Butin
 * (import précédent, opération générée par un récurrent, saisie manuelle) et catégorie proposée.
 * Ordre de la catégorie : tes choix passés (même libellé) > mots-clés > catégorie de la banque.
 */
export async function prepareImport(lines: BankLine[], cats: Category[]): Promise<ImportRow[]> {
  const all = await db.transactions.toArray();
  const byId = new Map(all.map((t) => [t.id, t]));
  const recs = (await db.recurrings.toArray()).filter((r) => !r.deleted && r.active);
  const live = new Set(cats.map((c) => c.id));
  const catType = new Map(cats.map((c) => [c.id, c.type]));
  const valid = (id: string | undefined, type: TxType) => (id && live.has(id) && catType.get(id) === type ? id : undefined);

  // Ce que tu as déjà choisi pour un même libellé (la plus récente modification l'emporte).
  const learned = new Map<string, Transaction>();
  for (const t of all) {
    if (t.deleted || !t.note) continue;
    const k = `${t.type}|${norm(t.note)}`;
    const prev = learned.get(k);
    if (!prev || prev.updatedAt < t.updatedAt) learned.set(k, t);
  }

  const used = new Set<string>(); // opérations existantes déjà associées à une ligne
  const seen = new Map<string, number>();

  return lines.map((l, i) => {
    // Id stable : la référence unique de la banque, sinon une empreinte de la ligne.
    const fp = `${l.date}|${l.rawLabel}|${l.type}|${l.amount}`;
    const n = (seen.get(fp) ?? 0) + 1;
    seen.set(fp, n);
    let id = l.reference ? `bank-${l.reference}` : `bank-${hash(fp)}-${n}`;
    let recurringId: string | null = null;
    let status: RowStatus = 'new';
    let categoryId: string | undefined;
    let label = l.label;

    if (byId.has(id)) status = 'imported';
    else {
      // Prélèvement prévu dans tes récurrents ? On prend son id : pas de doublon à la génération.
      const ym = l.date.slice(0, 7);
      const rec = recs.find((r) => r.type === l.type && r.amount === l.amount
        && [addMonths(ym, -1), ym, addMonths(ym, 1)].some((m) => r.startMonth <= m && (!r.endMonth || m <= r.endMonth)
          && dayDiff(dateInMonth(m, r.day), l.date) <= 5 && !used.has(recurringTxId(r.id, m))));
      if (rec) {
        const m = [addMonths(ym, -1), ym, addMonths(ym, 1)].find((x) => dayDiff(dateInMonth(x, rec.day), l.date) <= 5)!;
        id = recurringTxId(rec.id, m);
        recurringId = rec.id;
        categoryId = rec.categoryId;
        label = rec.note || label;
        used.add(id);
        if (byId.has(id)) status = 'duplicate';
      } else {
        // Saisie manuelle du même montant à quelques jours près.
        const dup = all.find((t) => !t.deleted && !t.id.startsWith('bank-') && !used.has(t.id)
          && t.type === l.type && t.amount === l.amount && dayDiff(t.date, l.date) <= 4);
        if (dup) { used.add(dup.id); status = 'duplicate'; categoryId = dup.categoryId; }
      }
    }

    const text = norm(`${l.label} ${l.rawLabel}`);
    categoryId = valid(categoryId, l.type)
      ?? valid(learned.get(`${l.type}|${norm(label)}`)?.categoryId, l.type)
      ?? valid(KEYWORDS.find(([re, , t]) => (!t || t === l.type) && re.test(text))?.[1], l.type)
      ?? valid(fromBankCategory(l, cats), l.type)
      ?? '';

    if (status === 'new') {
      if (norm(l.bankCat).includes('transaction exclue')) status = 'internal';
      else if (!categoryId) status = 'review';
    }

    return {
      ...l, label, key: `${i}`, id, recurringId, categoryId, status,
      payment: paymentOf(l.opType, l.rawLabel),
      include: status === 'new',
    };
  });
}

export async function commitImport(rows: ImportRow[]) {
  const now = Date.now();
  const txs: Transaction[] = rows.filter((r) => r.include && r.categoryId).map((r) => ({
    id: r.id, type: r.type, amount: r.amount, categoryId: r.categoryId, date: r.date,
    note: r.label, payment: r.payment, recurringId: r.recurringId,
    updatedAt: now, deleted: false, dirty: 1,
  }));
  if (txs.length) await db.transactions.bulkPut(txs);
  return txs.length;
}

function hash(s: string) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
