import type { Transaction } from '../db';
import { byCategory, monthRange, totals, upcomingRecurring, useCategories, useCategoryMap, useRecurrings, useTransactions } from '../data';
import { addMonths, currentMonth, daysInMonth, fmtPct, money, pctChange, todayISO } from '../utils';
import { BarList, BudgetGauge, Delta, Kpi, MonthNav } from '../components/ui';
import { TxRow } from '../components/TxRow';

export function Dashboard({ month, setMonth, onEdit, goTo }: {
  month: string; setMonth: (m: string) => void; onEdit: (t: Transaction) => void; goTo: (tab: 'transactions') => void;
}) {
  const txs = useTransactions(...monthRange(month));
  const prev = useTransactions(...monthRange(addMonths(month, -1)));
  const lastYear = useTransactions(...monthRange(addMonths(month, -12)));
  const catMap = useCategoryMap();
  const categories = useCategories();
  const recurrings = useRecurrings();

  if (!txs || !prev || !lastYear) return <MonthNav value={month} onChange={setMonth} />;

  const t = totals(txs);
  const p = totals(prev);
  const ly = totals(lastYear);
  const savingRate = t.income ? (t.balance / t.income) * 100 : null;

  // Mois en cours : prévisions
  const isCurrent = month === currentMonth();
  const upcoming = isCurrent ? upcomingRecurring(recurrings, month) : [];
  const upExp = upcoming.filter((r) => r.type === 'expense').reduce((s, r) => s + r.amount, 0);
  const upInc = upcoming.filter((r) => r.type === 'income').reduce((s, r) => s + r.amount, 0);
  const dayNow = Number(todayISO().slice(8, 10));
  const dim = daysInMonth(month);
  const fixedExp = txs.filter((x) => x.type === 'expense' && x.recurringId).reduce((s, x) => s + x.amount, 0);
  const variableExp = t.expense - fixedExp;
  const projectedExp = fixedExp + upExp + Math.round((variableExp / dayNow) * dim);
  const daysForAvg = isCurrent ? dayNow : dim;

  const cats = byCategory(txs);
  const prevCats = byCategory(prev);
  const rows = [...cats.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, value]) => {
      const c = catMap.get(id);
      return {
        id, value, label: c?.name ?? 'Sans catégorie', icon: c?.icon ?? '❔',
        extra: <Delta pct={pctChange(value, prevCats.get(id) ?? 0)} goodWhenUp={false} suffix=" vs mois préc." />,
      };
    });

  const budgets = categories.filter((c) => c.type === 'expense' && c.budget);

  return (
    <div className="page">
      <MonthNav value={month} onChange={setMonth} />

      <section className="kpis">
        <Kpi label="Revenus" tone="income" value={money(t.income)} sub={<Delta pct={pctChange(t.income, p.income)} goodWhenUp suffix=" vs mois préc." />} />
        <Kpi label="Dépenses" tone="expense" value={money(t.expense)} sub={<Delta pct={pctChange(t.expense, p.expense)} goodWhenUp={false} suffix=" vs mois préc." />} />
        <Kpi label="Solde du mois" value={money(t.balance)} sub={t.balance >= 0 ? 'Tu as dépensé moins que tes revenus' : 'Tu as dépensé plus que tes revenus'} />
        <Kpi label="Taux d'épargne" value={savingRate === null ? '—' : fmtPct(savingRate)} sub="Part des revenus non dépensée" />
      </section>

      {isCurrent && (
        <section className="card">
          <h3>Prévisions de fin de mois</h3>
          <div className="stats">
            <div><span className="muted">Prélèvements à venir</span><strong>{money(upExp)}</strong></div>
            <div><span className="muted">Reste à vivre</span><strong>{money(t.balance - upExp + upInc)}</strong></div>
            <div>
              <span className="muted">Dépenses estimées fin de mois</span>
              <strong>{dayNow >= 5 ? money(projectedExp) : '— (dès le 5 du mois)'}</strong>
            </div>
            <div><span className="muted">Dépenses variables / jour</span><strong>{money(Math.round(variableExp / dayNow))}</strong></div>
          </div>
          {upcoming.length > 0 && (
            <p className="hint">À venir : {upcoming.map((r) => `${r.note || catMap.get(r.categoryId)?.name} (le ${r.day})`).join(', ')}</p>
          )}
        </section>
      )}

      <div className="grid2">
        <section className="card">
          <h3>Dépenses par catégorie</h3>
          <BarList rows={rows} total={t.expense} />
        </section>

        <div className="stack">
          {budgets.length > 0 && (
            <section className="card">
              <h3>Budgets</h3>
              {budgets.map((c) => {
                const spent = cats.get(c.id) ?? 0;
                return <BudgetGauge key={c.id} cat={c} spent={spent} projected={isCurrent ? Math.round((spent / dayNow) * dim) : undefined} />;
              })}
            </section>
          )}

          <section className="card">
            <h3>Repères</h3>
            <div className="stats">
              <div><span className="muted">Dépense moyenne / jour</span><strong>{money(Math.round(t.expense / daysForAvg))}</strong></div>
              <div><span className="muted">Nombre d'opérations</span><strong>{txs.length}</strong></div>
              <div><span className="muted">Dépenses fixes (récurrentes)</span><strong>{money(fixedExp)}</strong></div>
              <div>
                <span className="muted">Dépenses il y a un an</span>
                <strong>{money(ly.expense)}</strong>
                <Delta pct={pctChange(t.expense, ly.expense)} goodWhenUp={false} suffix=" sur un an" />
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h3>Dernières opérations</h3>
              <button className="link" onClick={() => goTo('transactions')}>Tout voir</button>
            </div>
            {txs.length === 0 ? (
              <p className="empty">Aucune opération ce mois-ci. Appuie sur « + » pour en ajouter une.</p>
            ) : (
              <ul className="tx-list">
                {txs.slice(0, 6).map((x) => <TxRow key={x.id} tx={x} cat={catMap.get(x.categoryId)} onClick={() => onEdit(x)} showDate />)}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
