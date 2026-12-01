import { isSavings, type Category, type Transaction } from '../db';
import { money } from '../utils';

export function TxRow({ tx, cat, onClick, showDate }: { tx: Transaction; cat?: Category; onClick: () => void; showDate?: boolean }) {
  return (
    <li>
      <button className="tx-row" onClick={onClick}>
        <span className="tx-icon" aria-hidden>{cat?.icon ?? '❔'}</span>
        <span className="tx-main">
          <span className="tx-title">{tx.note || cat?.name || 'Sans catégorie'}</span>
          <span className="tx-sub">
            {tx.note ? cat?.name ?? 'Sans catégorie' : ''}
            {tx.note ? ' · ' : ''}{tx.payment}
            {tx.recurringId ? ' · 🔁' : ''}
            {showDate ? ` · ${tx.date.slice(8, 10)}/${tx.date.slice(5, 7)}` : ''}
          </span>
        </span>
        <span className={`tx-amount ${isSavings(tx.categoryId) ? 'saving' : tx.type}`}>{tx.type === 'income' ? '+' : '−'}{money(tx.amount)}</span>
      </button>
    </li>
  );
}
