import { useMemo, useState } from 'react';
import type { Transaction } from '../db';
import { monthRange, totals, useCategories, useCategoryMap, useTransactions } from '../data';
import { dayLabel, money } from '../utils';
import { MonthNav } from '../components/ui';
import { TxRow } from '../components/TxRow';
import { ImportStatement } from '../components/ImportStatement';

export function Transactions({ month, setMonth, onEdit }: { month: string; setMonth: (m: string) => void; onEdit: (t: Transaction) => void }) {
  const txs = useTransactions(...monthRange(month));
  const catMap = useCategoryMap();
  const categories = useCategories();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [type, setType] = useState('');
  const [importing, setImporting] = useState(false);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (txs ?? []).filter((t) =>
      (!cat || t.categoryId === cat) &&
      (!type || t.type === type) &&
      (!s || t.note.toLowerCase().includes(s) || (catMap.get(t.categoryId)?.name ?? '').toLowerCase().includes(s) || (t.amount / 100).toFixed(2).includes(s.replace(',', '.'))),
    );
  }, [txs, q, cat, type, catMap]);

  const groups = useMemo(() => {
    const m = new Map<string, Transaction[]>();
    for (const t of filtered) m.set(t.date, [...(m.get(t.date) ?? []), t]);
    return [...m.entries()];
  }, [filtered]);

  const t = totals(filtered);

  return (
    <div className="page">
      <MonthNav value={month} onChange={setMonth} />
      <div className="page-head">
        <p className="hint">Saisis tes opérations avec « + » ou importe le relevé CSV de ta banque.</p>
        <button className="btn" onClick={() => setImporting(true)}>📥 Importer un relevé</button>
      </div>
      {importing && <ImportStatement onClose={() => setImporting(false)} />}
      <div className="filters">
        <input type="search" placeholder="Rechercher (note, catégorie, montant)…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher" />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
          <option value="">Tout</option>
          <option value="expense">Dépenses</option>
          <option value="income">Revenus</option>
        </select>
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Catégorie">
          <option value="">Toutes catégories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
        </select>
      </div>

      <div className="summary-bar">
        <span>{filtered.length} opération{filtered.length > 1 ? 's' : ''}</span>
        <span className="income-text">+{money(t.income)}</span>
        <span className="expense-text">−{money(t.expense)}</span>
        {t.saved !== 0 && <span className="saving-text">🐷 {money(t.saved)}</span>}
      </div>

      {groups.length === 0 && <p className="empty card">Aucune opération.</p>}
      {groups.map(([date, list]) => (
        <section key={date} className="card day-group">
          <h4>{dayLabel(date)}</h4>
          <ul className="tx-list">
            {list.map((x) => <TxRow key={x.id} tx={x} cat={catMap.get(x.categoryId)} onClick={() => onEdit(x)} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}
