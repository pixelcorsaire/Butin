import { useState } from 'react';
import { isSavings, PAYMENT_METHODS, type Transaction, type TxType } from '../db';
import { recurringTxId, saveRecurring, saveTransaction, softDelete, useCategories } from '../data';
import { centsToInput, parseAmount, todayISO, uid } from '../utils';
import { ConfirmButton, Modal } from './ui';

export function TransactionForm({ tx, onClose }: { tx: Transaction | null; onClose: () => void }) {
  const categories = useCategories();
  const [type, setType] = useState<TxType>(tx?.type ?? 'expense');
  const [amount, setAmount] = useState(tx ? centsToInput(tx.amount) : '');
  const [categoryId, setCategoryId] = useState(tx?.categoryId ?? '');
  const [date, setDate] = useState(tx?.date ?? todayISO());
  const [payment, setPayment] = useState(tx?.payment ?? 'Carte');
  const [note, setNote] = useState(tx?.note ?? '');
  const [repeat, setRepeat] = useState(false);
  const [error, setError] = useState('');

  const cats = categories.filter((c) => c.type === type);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const cents = parseAmount(amount);
    if (!cents) return setError('Montant invalide');
    if (!categoryId || !cats.some((c) => c.id === categoryId)) return setError('Choisis une catégorie');

    const base = { type, amount: cents, categoryId, date, note: note.trim(), payment };
    if (!tx && repeat) {
      // Crée la règle récurrente ; l'opération du mois porte l'id déterministe pour éviter un doublon.
      const rid = uid();
      await saveTransaction({ ...base, id: recurringTxId(rid, date.slice(0, 7)), recurringId: rid });
      await saveRecurring({
        ...base, id: rid, day: Number(date.slice(8, 10)), startMonth: date.slice(0, 7), endMonth: null, active: true,
      });
    } else {
      await saveTransaction({ ...base, id: tx?.id ?? uid(), recurringId: tx?.recurringId ?? null });
    }
    onClose();
  }

  async function remove() {
    if (!tx) return;
    await softDelete('transactions', tx.id);
    onClose();
  }

  return (
    <Modal title={tx ? "Modifier l'opération" : 'Nouvelle opération'} onClose={onClose}>
      <form onSubmit={submit} className="form">
        <div className="segmented" role="radiogroup" aria-label="Type">
          {(['expense', 'income'] as TxType[]).map((t) => (
            <button type="button" key={t} role="radio" aria-checked={type === t}
              className={type === t ? `on ${t}` : ''} onClick={() => { setType(t); setCategoryId(''); }}>
              {t === 'expense' ? 'Dépense' : 'Revenu'}
            </button>
          ))}
        </div>

        <label className="field amount-field">
          <span>Montant</span>
          <div className="amount-input">
            <input autoFocus={!tx} inputMode="decimal" placeholder="0,00" value={amount}
              onChange={(e) => { setAmount(e.target.value); setError(''); }} aria-label="Montant en euros" />
            <span>€</span>
          </div>
        </label>

        <fieldset className="field">
          <legend>Catégorie</legend>
          <div className="chips">
            {cats.map((c) => (
              <button type="button" key={c.id} className={`chip ${categoryId === c.id ? 'on' : ''}`}
                onClick={() => { setCategoryId(c.id); setError(''); }} aria-pressed={categoryId === c.id}>
                <span aria-hidden>{c.icon}</span> {c.name}
              </button>
            ))}
          </div>
        </fieldset>

        {isSavings(categoryId) && (
          <p className="hint">🐷 Mouvement d'épargne : il n'est compté ni dans tes dépenses ni dans tes revenus.</p>
        )}

        <div className="row2">
          <label className="field"><span>Date</span>
            <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} required />
          </label>
          <label className="field"><span>Moyen de paiement</span>
            <select value={payment} onChange={(e) => setPayment(e.target.value)}>
              {PAYMENT_METHODS.map((p) => <option key={p}>{p}</option>)}
            </select>
          </label>
        </div>

        <label className="field"><span>Note (facultatif)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. Carrefour, Netflix…" maxLength={120} />
        </label>

        {!tx && (
          <label className="check">
            <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
            Répéter chaque mois (loyer, abonnement, salaire…)
          </label>
        )}
        {tx?.recurringId && <p className="hint">🔁 Opération générée par un récurrent. La modifier ne change pas les mois suivants.</p>}

        {error && <p className="error" role="alert">{error}</p>}

        <div className="form-actions">
          {tx && <ConfirmButton label="Supprimer" message="Supprimer cette opération ?" confirmLabel="Oui, supprimer" onConfirm={remove} />}
          <button type="submit" className="btn primary">Enregistrer</button>
        </div>
      </form>
    </Modal>
  );
}
