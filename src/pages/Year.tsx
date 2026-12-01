import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { byCategory, totals, useCategoryMap, useTransactions, yearRange } from '../data';
import { isSavings } from '../db';
import { MONTHS, MONTHS_SHORT, fmtPct, money, money0, pctChange, todayISO } from '../utils';
import { BarList, Delta, Kpi, YearNav } from '../components/ui';
import { useChartColors } from '../charts';

export function Year({ year, setYear }: { year: number; setYear: (y: number) => void }) {
  const txs = useTransactions(...yearRange(year));
  const prevTxs = useTransactions(...yearRange(year - 1));
  const catMap = useCategoryMap();
  const colors = useChartColors();
  const [selCat, setSelCat] = useState<string | null>(null);

  if (!txs || !prevTxs) return <YearNav value={year} onChange={setYear} />;

  const nowY = Number(todayISO().slice(0, 4));
  const monthsElapsed = year < nowY ? 12 : year > nowY ? 0 : Number(todayISO().slice(5, 7));
  // Année en cours : on compare à la même période de l'année précédente (1er janvier -> même jour).
  const samePeriodEnd = `${year - 1}-${todayISO().slice(5)}`;
  const prevComparable = year === nowY ? prevTxs.filter((x) => x.date <= samePeriodEnd) : prevTxs;
  const vsLabel = year === nowY ? ` vs ${year - 1} (même période)` : ` vs ${year - 1}`;
  const t = totals(txs);
  const p = totals(prevComparable);
  const savingRate = t.income ? (t.balance / t.income) * 100 : null;

  const monthly = MONTHS_SHORT.map((label, i) => {
    const ym = `${year}-${String(i + 1).padStart(2, '0')}`;
    const m = totals(txs.filter((x) => x.date.startsWith(ym)));
    return { label, name: MONTHS[i], ...m };
  });
  // Mois terminés uniquement (le mois en cours, incomplet, fausserait le « mois le plus économe »).
  const completed = year === nowY ? monthsElapsed - 1 : 12;
  const active = monthly.slice(0, completed).filter((m) => m.income || m.expense);
  const maxMonth = active.length ? active.reduce((a, b) => (b.expense > a.expense ? b : a)) : null;
  const minMonth = active.length ? active.reduce((a, b) => (b.expense < a.expense ? b : a)) : null;
  const biggest = txs.filter((x) => x.type === 'expense' && !isSavings(x.categoryId)).reduce<typeof txs[number] | null>((a, b) => (!a || b.amount > a.amount ? b : a), null);

  const cats = byCategory(txs);
  const prevCats = byCategory(prevComparable);
  const divisor = Math.max(1, monthsElapsed || 12);
  const rows = [...cats.entries()].sort((a, b) => b[1] - a[1]).map(([id, value]) => {
    const c = catMap.get(id);
    return {
      id, value, label: c?.name ?? 'Sans catégorie', icon: c?.icon ?? '❔',
      extra: (
        <>
          <span className="muted">{money(Math.round(value / divisor))} / mois · {year === nowY ? `${year - 1} même période` : year - 1} : {money(prevCats.get(id) ?? 0)} </span>
          <Delta pct={pctChange(value, prevCats.get(id) ?? 0)} goodWhenUp={false} />
        </>
      ),
    };
  });

  const incomeRows = [...byCategory(txs, 'income').entries()].sort((a, b) => b[1] - a[1]).map(([id, value]) => ({
    id, value, label: catMap.get(id)?.name ?? 'Sans catégorie', icon: catMap.get(id)?.icon ?? '❔',
  }));

  const payMap = new Map<string, number>();
  for (const x of txs) if (x.type === 'expense' && !isSavings(x.categoryId)) payMap.set(x.payment, (payMap.get(x.payment) ?? 0) + x.amount);
  const payRows = [...payMap.entries()].sort((a, b) => b[1] - a[1]).map(([id, value]) => ({ id, value, label: id, icon: '💳' }));

  const selected = selCat ? catMap.get(selCat) : null;
  const catMonthly = selCat
    ? MONTHS_SHORT.map((label, i) => {
        const ym = `${year}-${String(i + 1).padStart(2, '0')}`;
        return { label, name: MONTHS[i], value: txs.filter((x) => x.categoryId === selCat && x.type === 'expense' && x.date.startsWith(ym)).reduce((s, x) => s + x.amount, 0) };
      })
    : [];

  const axis = { stroke: colors.axis, fontSize: 12, tickLine: false, axisLine: { stroke: colors.grid } };
  const tooltipStyle = {
    contentStyle: { background: colors.surface, border: `1px solid ${colors.grid}`, borderRadius: 8, color: colors.text },
    labelStyle: { color: colors.text, fontWeight: 600 },
    cursor: { fill: colors.grid, opacity: 0.5 },
  };

  return (
    <div className="page">
      <YearNav value={year} onChange={setYear} />

      <section className="kpis">
        <Kpi label="Revenus de l'année" tone="income" value={money(t.income)} sub={<Delta pct={pctChange(t.income, p.income)} goodWhenUp suffix={vsLabel} />} />
        <Kpi label="Dépenses de l'année" tone="expense" value={money(t.expense)} sub={<Delta pct={pctChange(t.expense, p.expense)} goodWhenUp={false} suffix={vsLabel} />} />
        <Kpi label="Épargne de l'année" value={money(t.balance)}
          sub={`Dont ${money(t.saved)} placés · ${year - 1}${year === nowY ? ' (même période)' : ''} : ${money(p.balance)}`} />
        <Kpi label="Taux d'épargne" value={savingRate === null ? '—' : fmtPct(savingRate)} sub={`Moyenne : ${money(Math.round(t.expense / divisor))} dépensés / mois`} />
      </section>

      <section className="card">
        <h3>Revenus et dépenses par mois</h3>
        <div className="chart">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={monthly} barGap={2} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={colors.grid} />
              <XAxis dataKey="label" {...axis} interval={0} tick={{ fontSize: 11 }} />
              <YAxis {...axis} width={64} tickFormatter={(v: number) => money0(v)} />
              <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} labelFormatter={(_, p) => p?.[0]?.payload?.name ?? ''} />
              <Legend wrapperStyle={{ fontSize: 13 }} />
              <Bar dataKey="income" name="Revenus" fill={colors.income} radius={[4, 4, 0, 0]} maxBarSize={18} />
              <Bar dataKey="expense" name="Dépenses" fill={colors.expense} radius={[4, 4, 0, 0]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="card">
        <h3>Épargne par mois <span className="muted small">(revenus − dépenses)</span></h3>
        <div className="chart">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={colors.grid} />
              <XAxis dataKey="label" {...axis} interval={0} tick={{ fontSize: 11 }} />
              <YAxis {...axis} width={64} tickFormatter={(v: number) => money0(v)} />
              <ReferenceLine y={0} stroke={colors.axis} />
              <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} labelFormatter={(_, p) => p?.[0]?.payload?.name ?? ''} />
              <Bar dataKey="balance" name="Épargne" radius={[4, 4, 4, 4]} maxBarSize={28}>
                {monthly.map((m) => <Cell key={m.label} fill={m.balance >= 0 ? colors.positive : colors.negative} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="card">
        <h3>Faits marquants</h3>
        <div className="stats">
          <div><span className="muted">Mois le plus dépensier</span><strong>{maxMonth ? `${maxMonth.name} · ${money(maxMonth.expense)}` : '—'}</strong></div>
          <div><span className="muted">Mois le plus économe</span><strong>{minMonth ? `${minMonth.name} · ${money(minMonth.expense)}` : '—'}</strong></div>
          <div><span className="muted">Plus grosse dépense</span><strong>{biggest ? `${money(biggest.amount)} · ${biggest.note || catMap.get(biggest.categoryId)?.name}` : '—'}</strong></div>
          <div><span className="muted">Catégorie principale</span><strong>{rows[0] ? `${rows[0].icon} ${rows[0].label}` : '—'}</strong></div>
          <div><span className="muted">Nombre d'opérations</span><strong>{txs.length}</strong></div>
          <div><span className="muted">Revenu moyen / mois</span><strong>{money(Math.round(t.income / divisor))}</strong></div>
        </div>
      </section>

      <div className="grid2">
        <section className="card">
          <h3>Dépenses par catégorie</h3>
          <p className="hint">Touche une catégorie pour voir son évolution mois par mois.</p>
          <BarList rows={rows} total={t.expense} onSelect={(id) => setSelCat(selCat === id ? null : id)} selected={selCat} />
        </section>

        <div className="stack">
          {selected && (
            <section className="card">
              <div className="card-head">
                <h3>{selected.icon} {selected.name} en {year}</h3>
                <button className="icon-btn" onClick={() => setSelCat(null)} aria-label="Fermer">✕</button>
              </div>
              <div className="chart">
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={catMonthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke={colors.grid} />
                    <XAxis dataKey="label" {...axis} interval={0} tick={{ fontSize: 11 }} />
                    <YAxis {...axis} width={64} tickFormatter={(v: number) => money0(v)} />
                    <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} labelFormatter={(_, p) => p?.[0]?.payload?.name ?? ''} />
                    <Bar dataKey="value" name={selected.name} fill={colors.expense} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}
          <section className="card">
            <h3>Revenus par catégorie</h3>
            <BarList rows={incomeRows} total={t.income} />
          </section>
          <section className="card">
            <h3>Dépenses par moyen de paiement</h3>
            <BarList rows={payRows} total={t.expense} />
          </section>
        </div>
      </div>
    </div>
  );
}
