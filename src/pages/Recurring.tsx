import { useState } from 'react';
import { isSavings, PAYMENT_METHODS, SAVINGS_IN, SAVINGS_OUT, type Recurring, type TxType } from '../db';
import { saveRecurring, softDelete, useCategories, useCategoryMap, useRecurrings } from '../data';
import { centsToInput, currentMonth, money, monthLabel, parseAmount, uid } from '../utils';
import { ConfirmButton, Kpi, Modal } from '../components/ui';

export function RecurringPage() {
  const recs = useRecurrings();
  const catMap = useCategoryMap();
  const [editing, setEditing] = useState<Recurring | 'new' | null>(null);

  const active = recs.filter((r) => r.active && (!r.endMonth || r.endMonth >= currentMonth()));
  const sum = (f: (r: Recurring) => boolean) => active.filter(f).reduce((s, r) => s + r.amount, 0);
  const exp = sum((r) => r.type === 'expense' && !isSavings(r.categoryId));
  const inc = sum((r) => r.type === 'income' && !isSavings(r.categoryId));
  const save = sum((r) => r.categoryId === SAVINGS_OUT) - sum((r) => r.categoryId === SAVINGS_IN);
  const subs = active.filter((r) => r.type === 'expense' && r.categoryId === 'cat-abonnements').reduce((s, r) => s + r.amount, 0);

  return (
    <div className="page">
      <div className="page-head">
        <p className="hint">Loyer, abonnements, salaire… Ils sont ajoutés automatiquement chaque mois, à la date prévue.</p>
        <button className="btn primary" onClick={() => setEditing('new')}>+ Ajouter</button>
      </div>

      <section className="kpis">
        <Kpi label="Dépenses fixes / mois" tone="expense" value={money(exp)} sub={`Soit ${money(exp * 12)} par an`} />
        <Kpi label="Revenus fixes / mois" tone="income" value={money(inc)} sub={`Soit ${money(inc * 12)} par an`} />
        <Kpi label="Reste après charges fixes" value={money(inc - exp - save)}
          sub={save ? `Par mois, après ${money(save)} d'épargne programmée` : 'Par mois'} />
        <Kpi label="Abonnements" value={money(subs)} sub={`${money(subs * 12)} par an`} />
        {save !== 0 && <Kpi label="Épargne programmée" value={money(save)} sub={`Soit ${money(save * 12)} par an`} />}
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
                      Le {r.day} de chaque mois · {r.payment}{ended ? ' · en pause / terminé' : ''} · {money(r.amount * 12)}/an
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
  const [error, setError] = useState('');
  const cats = categories.filter((c) => c.type === type);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const cents = parseAmount(amount);
    if (!cents) return setError('Montant invalide');
    if (!cats.some((c) => c.id === categoryId)) return setError('Choisis une catégorie');
    if (endMonth && endMonth < startMonth) return setError('La fin doit être après le début');
    await saveRecurring({
      id: rec?.id ?? uid(), type, amount: cents, categoryId, note: note.trim(), payment,
      day: Math.min(31, Math.max(1, day)), startMonth, endMonth: endMonth || null, active,
    });
    onClose();
  }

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
          <label className="field"><span>Jour du mois</span>
            <input type="number" min={1} max={31} value={day} onChange={(e) => setDay(Number(e.target.value))} />
          </label>
        </div>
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
          <label className="field"><span>À partir de</span>
            <input type="month" value={startMonth} onChange={(e) => e.target.value && setStartMonth(e.target.value)} />
          </label>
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
        {startMonth < currentMonth() && !rec && (
          <p className="hint">Les opérations depuis {monthLabel(startMonth)} seront créées automatiquement.</p>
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
