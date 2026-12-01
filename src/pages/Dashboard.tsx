import { isSavings, SAVINGS_IN, SAVINGS_OUT, type Recurring, type Transaction } from '../db';
import { byCategory, monthRange, totals, upcomingRecurring, useCategories, useCategoryMap, useRecurrings, useTransactions } from '../data';
import { addMonths, currentMonth, dateInMonth, daysInMonth, fmtPct, money, MONTHS_SHORT, pctChange, todayISO } from '../utils';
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
  const sum = (f: (r: Recurring) => boolean) => upcoming.filter(f).reduce((s, r) => s + r.amount, 0);
  const upExp = sum((r) => r.type === 'expense' && !isSavings(r.categoryId));
  const upInc = sum((r) => r.type === 'income' && !isSavings(r.categoryId));
  const upSave = sum((r) => r.categoryId === SAVINGS_OUT) - sum((r) => r.categoryId === SAVINGS_IN);
  const nbExp = upcoming.filter((r) => r.type === 'expense' && !isSavings(r.categoryId)).length;
  const dayNow = Number(todayISO().slice(8, 10));
  const dim = daysInMonth(month);
  const daysLeft = dim - dayNow + 1;
  const fixedExp = txs.filter((x) => x.type === 'expense' && x.recurringId && !isSavings(x.categoryId)).reduce((s, x) => s + x.amount, 0);
  const variableExp = t.expense - fixedExp;
  const variablePerDay = Math.round(variableExp / dayNow);
  const projectedExp = fixedExp + upExp + variablePerDay * dim;
  const resteAVivre = t.cash - upExp - upSave + upInc;

  // Mois en cours : taux prévisionnel (prélèvements à venir, puis rythme des dépenses courantes dès le 5).
  const forecastIncome = t.income + upInc;
  const forecastExp = dayNow >= 5 ? projectedExp : t.expense + upExp;
  const shownRate = isCurrent
    ? (forecastIncome ? ((forecastIncome - forecastExp) / forecastIncome) * 100 : null)
    : savingRate;
  const rateSub = isCurrent
    ? (dayNow >= 5
        ? `Prévision fin de mois · réel à ce jour : ${savingRate === null ? '—' : fmtPct(savingRate)}`
        : `Prévision avec les prélèvements à venir · réel à ce jour : ${savingRate === null ? '—' : fmtPct(savingRate)}`)
    : `Revenus − dépenses : ${money(t.balance)}`;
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

  const budgets = categories.filter((c) => c.type === 'expense' && c.budget && !isSavings(c.id));

  return (
    <div className="page">
      <MonthNav value={month} onChange={setMonth} />

      <section className="kpis">
        <Kpi label="Revenus" tone="income" value={money(t.income)} sub={<Delta pct={pctChange(t.income, p.income)} goodWhenUp suffix=" vs mois préc." />} />
        <Kpi label="Dépenses" tone="expense" value={money(t.expense)} sub={<Delta pct={pctChange(t.expense, p.expense)} goodWhenUp={false} suffix=" vs mois préc." />} />
        <Kpi label="Mis de côté" value={money(t.saved)}
          sub={t.saved < 0 ? "Retiré de ton épargne ce mois" : t.saved > 0 ? 'Versé sur ton épargne ce mois' : "Aucun mouvement d'épargne"} />
        <Kpi label={isCurrent ? "Taux d'épargne prévu" : "Taux d'épargne"} value={shownRate === null ? '—' : fmtPct(shownRate)} sub={rateSub} />
      </section>

      {isCurrent && (
        <section className="card">
          <div className="card-head">
            <h3>Prévisions de fin de mois</h3>
            <span className="muted small">{daysLeft} jour{daysLeft > 1 ? 's' : ''} restant{daysLeft > 1 ? 's' : ''}</span>
          </div>
          <div className="stats">
            <div>
              <span className="muted">Reste à vivre</span>
              <strong className={resteAVivre < 0 ? 'bad-text' : ''}>{money(resteAVivre)}</strong>
              <span className="muted small">≈ {money(Math.max(0, Math.round(resteAVivre / daysLeft)))} / jour</span>
            </div>
            <div>
              <span className="muted">Prélèvements à venir</span>
              <strong>{money(upExp)}</strong>
              <span className="muted small">{nbExp} opération{nbExp > 1 ? 's' : ''}</span>
            </div>
            {upSave !== 0 && (
              <div><span className="muted">Épargne programmée</span><strong>{money(upSave)}</strong><span className="muted small">🐷 virements à venir</span></div>
            )}
            {upInc > 0 && (
              <div><span className="muted">Revenus attendus</span><strong className="income-text">+{money(upInc)}</strong></div>
            )}
            <div>
              <span className="muted">Dépenses estimées fin de mois</span>
              <strong>{dayNow >= 5 ? money(projectedExp) : '—'}</strong>
              <span className="muted small">{dayNow >= 5 ? `Au rythme de ${money(variablePerDay)} / jour hors fixes` : 'Calculé à partir du 5 du mois'}</span>
            </div>
          </div>

          {upcoming.length > 0 && (
            <>
              <h4 className="upcoming-title">À venir</h4>
              <ul className="upcoming">
                {upcoming.map((r) => {
                  const c = catMap.get(r.categoryId);
                  const inDays = Number(dateInMonth(month, r.day).slice(8, 10)) - dayNow;
                  const saving = isSavings(r.categoryId);
                  return (
                    <li key={r.id} className={inDays <= 3 ? 'soon' : ''}>
                      <span className="up-date"><strong>{Number(dateInMonth(month, r.day).slice(8, 10))}</strong><span>{MONTHS_SHORT[Number(month.slice(5, 7)) - 1]}</span></span>
                      <span className="tx-main">
                        <span className="tx-title"><span aria-hidden>{c?.icon ?? '❔'}</span> {r.note || c?.name}</span>
                        <span className="tx-sub">{inDays === 1 ? 'demain' : `dans ${inDays} j`} · {r.payment}{r.note && c ? ` · ${c.name}` : ''}</span>
                      </span>
                      <span className={`tx-amount ${saving ? 'saving' : r.type}`}>{r.type === 'income' ? '+' : '−'}{money(r.amount)}</span>
                    </li>
                  );
                })}
              </ul>
            </>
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
