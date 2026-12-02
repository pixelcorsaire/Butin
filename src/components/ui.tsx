import { useEffect, useState, type ReactNode } from 'react';

/**
 * Bouton avec confirmation intégrée à la page (les fenêtres confirm() du navigateur
 * sont bloquées dans certains contextes, notamment des applications installées).
 */
export function ConfirmButton({
  label, message, confirmLabel, onConfirm, className = 'btn danger',
}: {
  label: string;
  message: string | (() => Promise<string>);
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
  className?: string;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  if (msg === null) {
    return (
      <button type="button" className={className}
        onClick={async () => setMsg(typeof message === 'string' ? message : await message())}>
        {label}
      </button>
    );
  }
  return (
    <div className="confirm-box" role="alertdialog" aria-label={msg}>
      <p>{msg}</p>
      <div className="confirm-actions">
        <button type="button" className="btn" onClick={() => setMsg(null)} autoFocus>Annuler</button>
        <button type="button" className="btn danger-solid" onClick={() => void onConfirm()}>{confirmLabel ?? label}</button>
      </div>
    </div>
  );
}
import { addMonths, monthLabel, money } from '../utils';
import type { Category } from '../db';

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fermer">✕</button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function MonthNav({ value, onChange }: { value: string; onChange: (ym: string) => void }) {
  return (
    <div className="period-nav">
      <button className="icon-btn" onClick={() => onChange(addMonths(value, -1))} aria-label="Mois précédent">‹</button>
      <label className="period-label">
        {monthLabel(value)}
        <input type="month" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} aria-label="Choisir le mois" />
      </label>
      <button className="icon-btn" onClick={() => onChange(addMonths(value, 1))} aria-label="Mois suivant">›</button>
    </div>
  );
}

export function YearNav({ value, onChange }: { value: number; onChange: (y: number) => void }) {
  return (
    <div className="period-nav">
      <button className="icon-btn" onClick={() => onChange(value - 1)} aria-label="Année précédente">‹</button>
      <span className="period-label">{value}</span>
      <button className="icon-btn" onClick={() => onChange(value + 1)} aria-label="Année suivante">›</button>
    </div>
  );
}

/** Variation colorée : pour les dépenses, une hausse est « mauvaise ». */
export function Delta({ pct, goodWhenUp, suffix = '' }: { pct: number | null; goodWhenUp: boolean; suffix?: string }) {
  if (pct === null || !isFinite(pct)) return <span className="delta muted">—</span>;
  const rounded = Math.round(pct);
  if (rounded === 0) return <span className="delta muted">= stable{suffix}</span>;
  const good = rounded > 0 === goodWhenUp;
  return (
    <span className={`delta ${good ? 'good' : 'bad'}`}>
      {rounded > 0 ? '▲' : '▼'} {rounded > 0 ? '+' : ''}{rounded} %{suffix}
    </span>
  );
}

export function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: ReactNode; tone?: 'income' | 'expense' }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{tone && <span className={`dot ${tone}`} aria-hidden />}{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

/**
 * Liste de barres horizontales triées (répartition par catégorie).
 * Une seule teinte : la catégorie est identifiée par son libellé, pas par la couleur.
 */
export function BarList({
  rows, total, onSelect, selected,
}: {
  rows: Array<{ id: string; label: string; icon: string; value: number; extra?: ReactNode }>;
  total: number;
  onSelect?: (id: string) => void;
  selected?: string | null;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="empty">Aucune donnée pour cette période.</p>;
  return (
    <ul className="barlist">
      {rows.map((r) => {
        const pct = total ? (r.value / total) * 100 : 0;
        const content = (
          <>
            <div className="barlist-top">
              <span className="barlist-name"><span aria-hidden>{r.icon}</span> {r.label}</span>
              <span className="barlist-val">{money(r.value)} <span className="muted">· {Math.round(pct)} %</span></span>
            </div>
            <div className="bar-track" title={`${r.label} : ${money(r.value)} (${pct.toFixed(1)} %)`}>
              <div className="bar-fill" style={{ width: `${(r.value / max) * 100}%` }} />
            </div>
            {r.extra && <div className="barlist-extra">{r.extra}</div>}
          </>
        );
        return (
          <li key={r.id} className={selected === r.id ? 'selected' : ''}>
            {onSelect
              ? <button className="barlist-item barlist-btn" onClick={() => onSelect(r.id)}>{content}</button>
              : <div className="barlist-item">{content}</div>}
          </li>
        );
      })}
    </ul>
  );
}

/** Jauge de budget avec statut texte + couleur (jamais la couleur seule). */
export function BudgetGauge({ cat, spent, projected }: { cat: Category; spent: number; projected?: number }) {
  const budget = cat.budget ?? 0;
  const pct = budget ? (spent / budget) * 100 : 0;
  const status = pct > 100 ? 'critical' : pct >= 80 ? 'warning' : 'good';
  const label = pct > 100 ? `Dépassé de ${money(spent - budget)}` : `Reste ${money(budget - spent)}`;
  return (
    <div className="budget">
      <div className="barlist-top">
        <span className="barlist-name"><span aria-hidden>{cat.icon}</span> {cat.name}</span>
        <span className="barlist-val">{money(spent)} <span className="muted">/ {money(budget)}</span></span>
      </div>
      <div className="bar-track">
        <div className={`bar-fill status-${status}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <div className={`budget-status status-text-${status}`}>
        {status === 'critical' ? '⛔' : status === 'warning' ? '⚠️' : '✓'} {label}
        {projected !== undefined && projected > budget && status !== 'critical' && (
          <span className="muted"> · au rythme actuel : {money(projected)}</span>
        )}
      </div>
    </div>
  );
}
