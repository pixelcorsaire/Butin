import { useState } from 'react';
import { isSavings, PAYMENT_METHODS, SAVINGS_IN, SAVINGS_OUT, type Recurring, type TxType } from '../db';
import { frequencyLabel, occurrences, saveRecurring, softDelete, useCategories, useCategoryMap, useRecurrings, yearlyCost } from '../data';
import { addDays, centsToInput, currentMonth, dateInMonth, money, monthLabel, MONTHS_SHORT, parseAmount, todayISO, uid } from '../utils';
import { ConfirmButton, Kpi, Modal } from '../components/ui';

export function RecurringPage() {
  const recs = useRecurrings();
  const catMap = useCategoryMap();
  const [editing, setEditing] = useState<Recurring | 'new' | null>(null);

  const active = recs.filter((r) => r.active && (!r.endMonth || r.endMonth >= currentMonth()));
  // Totaux sur un an : un abonnement « toutes les 4 semaines » tombe environ 13 fois, pas 12.
  const sum = (f: (r: Recurring) => boolean) => active.filter(f).reduce((s, r) => s + yearlyCost(r), 0);
  const perMonth = (yearly: number) => money(Math.round(yearly / 12));
  const exp = sum((r) => r.type === 'expense' && !isSavings(r.categoryId));
  const inc = sum((r) => r.type === 'income' && !isSavings(r.categoryId));
  const save = sum((r) => r.categoryId === SAVINGS_OUT) - sum((r) => r.categoryId === SAVINGS_IN);
  const subs = sum((r) => r.type === 'expense' && r.categoryId === 'cat-abonnements');

  return (
    <div className="page">
      <div className="page-head">
        <p className="hint">Loyer, abonnements, salaire… Ils sont ajoutés automatiquement à la date prévue, chaque mois ou tous les X jours.</p>
        <button className="btn primary" onClick={() => setEditing('new')}>+ Ajouter</button>
      </div>

      <section className="kpis">
        <Kpi label="Dépenses fixes / mois" tone="expense" value={perMonth(exp)} sub={`Soit ${money(exp)} par an`} />
        <Kpi label="Revenus fixes / mois" tone="income" value={perMonth(inc)} sub={`Soit ${money(inc)} par an`} />
        <Kpi label="Reste après charges fixes" value={perMonth(inc - exp - save)}
          sub={save ? `Par mois, après ${perMonth(save)} d'épargne programmée` : 'Par mois'} />
        <Kpi label="Abonnements" value={perMonth(subs)} sub={`${money(subs)} par an`} />
        {save !== 0 && <Kpi label="Épargne programmée" value={perMonth(save)} sub={`Soit ${money(save)} par an`} />}
      </section>

      <section className="card">
        {recs.length === 0 && <p className="empty">Aucun récurrent pour l'instant.</p>}
        <ul className="tx-list">
          {recs.map((r) => {
            const c = catMap.get(r.categoryId);
            const ended = !r.active || (r.endMonth && r.endMonth < currentMonth());
            return (
              <li key={r.id}>
                <button className={`tx-row ${ended ? 'faded' : ''}`} onClick={() => setEditing(r)}>
                  <span className="tx-icon" aria-hidden>{c?.icon ?? '❔'}</span>
                  <span className="tx-main">
                    <span className="tx-title">{r.note || c?.name}</span>
                    <span className="tx-sub">
                      {frequencyLabel(r)} · {r.payment}{ended ? ' · en pause / terminé' : ''} · {money(yearlyCost(r))}/an
                    </span>
                  </span>
                  <span className={`tx-amount ${isSavings(r.categoryId) ? 'saving' : r.type}`}>{r.type === 'income' ? '+' : '−'}{money(r.amount)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {editing && <RecurringForm rec={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function RecurringForm({ rec, onClose }: { rec: Recurring | null; onClose: () => void }) {
  const categories = useCategories();
  const [type, setType] = useState<TxType>(rec?.type ?? 'expense');
  const [amount, setAmount] = useState(rec ? centsToInput(rec.amount) : '');
  const [categoryId, setCategoryId] = useState(rec?.categoryId ?? '');
  const [note, setNote] = useState(rec?.note ?? '');
  const [payment, setPayment] = useState(rec?.payment ?? 'Prélèvement');
  const [day, setDay] = useState(rec?.day ?? 1);
  const [startMonth, setStartMonth] = useState(rec?.startMonth ?? currentMonth());
  const [endMonth, setEndMonth] = useState(rec?.endMonth ?? '');
  const [active, setActive] = useState(rec?.active ?? true);
  // Rythme : 'month', un nombre de jours courant (7, 14, 28) ou 'custom'.
  const [freq, setFreq] = useState(!rec?.everyDays ? 'month' : [7, 14, 28].includes(rec.everyDays) ? String(rec.everyDays) : 'custom');
  const [customDays, setCustomDays] = useState(String(rec?.everyDays ?? 30));
  const [startDate, setStartDate] = useState(rec?.startDate ?? (rec ? dateInMonth(currentMonth(), rec.day) : todayISO()));
  const everyDays = freq === 'month' ? null : Number(freq === 'custom' ? customDays : freq);
  const validDays = everyDays === null || (Number.isInteger(everyDays) && everyDays >= 1 && everyDays <= 730);
  const [error, setError] = useState('');
  const cats = categories.filter((c) => c.type === type);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const cents = parseAmount(amount);
    if (!cents) return setError('Montant invalide');
    if (!cats.some((c) => c.id === categoryId)) return setError('Choisis une catégorie');
    if (!validDays) return setError('Nombre de jours invalide (1 à 730)');
    if (endMonth && endMonth < (everyDays ? startDate.slice(0, 7) : startMonth)) return setError('La fin doit être après le début');
    await saveRecurring({
      id: rec?.id ?? uid(), type, amount: cents, categoryId, note: note.trim(), payment,
      day: everyDays ? Number(startDate.slice(8, 10)) : Math.min(31, Math.max(1, day)),
      startMonth: everyDays ? startDate.slice(0, 7) : startMonth,
      endMonth: endMonth || null, active, everyDays, startDate: everyDays ? startDate : null,
    });
    onClose();
  }

  // Aperçu des prochaines dates, pour vérifier le rythme d'un coup d'œil.
  const nextDates = everyDays && validDays
    ? occurrences({ id: '', day: 1, startMonth: '', endMonth: endMonth || null, everyDays, startDate } as Recurring,
        todayISO(), addDays(startDate > todayISO() ? startDate : todayISO(), everyDays * 3)).slice(0, 3)
        .map(({ date }) => `${Number(date.slice(8, 10))} ${MONTHS_SHORT[Number(date.slice(5, 7)) - 1]}`)
    : [];

  async function remove() {
    if (!rec) return;
    await softDelete('recurrings', rec.id);
    onClose();
  }

  return (
    <Modal title={rec ? 'Modifier le récurrent' : 'Nouveau récurrent'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="segmented" role="radiogroup" aria-label="Type">
          {(['expense', 'income'] as TxType[]).map((t) => (
            <button type="button" key={t} role="radio" aria-checked={type === t} className={type === t ? `on ${t}` : ''}
              onClick={() => { setType(t); setCategoryId(''); }}>
              {t === 'expense' ? 'Dépense' : 'Revenu'}
            </button>
          ))}
        </div>
        <div className="row2">
          <label className="field"><span>Montant (€)</span>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
          </label>
          <label className="field"><span>Fréquence</span>
            <select value={freq} onChange={(e) => setFreq(e.target.value)}>
              <option value="month">Chaque mois</option>
              <option value="7">Toutes les semaines</option>
              <option value="14">Toutes les 2 semaines</option>
              <option value="28">Toutes les 4 semaines</option>
              <option value="custom">Tous les X jours…</option>
            </select>
          </label>
        </div>
        <div className="row2">
          {everyDays === null ? (
            <label className="field"><span>Jour du mois</span>
              <input type="number" min={1} max={31} value={day} onChange={(e) => setDay(Number(e.target.value))} />
            </label>
          ) : (
            <label className="field"><span>Date d'un prélèvement</span>
              <input type="date" value={startDate} onChange={(e) => e.target.value && setStartDate(e.target.value)} />
            </label>
          )}
          {freq === 'custom' && (
            <label className="field"><span>Nombre de jours</span>
              <input type="number" min={1} max={730} value={customDays} onChange={(e) => setCustomDays(e.target.value)} />
            </label>
          )}
        </div>
        {nextDates.length > 0 && <p className="hint">Prochains prélèvements : {nextDates.join(' · ')}</p>}
        <label className="field"><span>Libellé</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. Loyer, Netflix, Salaire" maxLength={120} />
        </label>
        <fieldset className="field">
          <legend>Catégorie</legend>
          <div className="chips">
            {cats.map((c) => (
              <button type="button" key={c.id} className={`chip ${categoryId === c.id ? 'on' : ''}`} onClick={() => setCategoryId(c.id)} aria-pressed={categoryId === c.id}>
                <span aria-hidden>{c.icon}</span> {c.name}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="row2">
          {everyDays === null && (
            <label className="field"><span>À partir de</span>
              <input type="month" value={startMonth} onChange={(e) => e.target.value && setStartMonth(e.target.value)} />
            </label>
          )}
          <label className="field"><span>Jusqu'à (facultatif)</span>
            <input type="month" value={endMonth} onChange={(e) => setEndMonth(e.target.value)} />
          </label>
        </div>
        <label className="field"><span>Moyen de paiement</span>
          <select value={payment} onChange={(e) => setPayment(e.target.value)}>
            {PAYMENT_METHODS.map((p) => <option key={p}>{p}</option>)}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Actif
        </label>
        {!rec && (everyDays === null ? startMonth < currentMonth() : startDate < todayISO()) && (
          <p className="hint">Les opérations depuis {monthLabel(everyDays === null ? startMonth : startDate.slice(0, 7))} seront créées automatiquement.</p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions">
          {rec && (
            <ConfirmButton label="Supprimer" confirmLabel="Oui, supprimer" onConfirm={remove}
              message="Supprimer ce récurrent ? Les opérations déjà créées sont conservées." />
          )}
          <button type="submit" className="btn primary">Enregistrer</button>
        </div>
      </form>
    </Modal>
  );
}
