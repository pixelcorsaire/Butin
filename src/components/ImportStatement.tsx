import { useMemo, useState } from 'react';
import { commitImport, parseBankCsv, prepareImport, readText, type ImportRow, type RowStatus } from '../bankImport';
import { generateRecurring, useCategories } from '../data';
import { db, isSavings } from '../db';
import { scheduleSync } from '../sync';
import { money } from '../utils';
import { Modal } from './ui';

const STATUS: Record<RowStatus, string> = {
  new: '',
  imported: 'Déjà importée',
  duplicate: 'Déjà dans Butin',
  internal: 'Virement interne',
  review: 'À classer',
};

type Filter = 'todo' | 'all';

export function ImportStatement({ onClose }: { onClose: () => void }) {
  const categories = useCategories();
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');

  async function load(file: File) {
    setError(''); setDone(null);
    try {
      const lines = parseBankCsv(await readText(file));
      // Lecture directe : la liste du hook peut ne pas être encore chargée.
      const cats = (await db.categories.toArray()).filter((c) => !c.deleted);
      setRows(await prepareImport(lines, cats));
    } catch (e) {
      setRows(null);
      setError((e as Error).message);
    }
  }

  const update = (key: string, patch: Partial<ImportRow>) =>
    setRows((rs) => rs && rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const selected = useMemo(() => (rows ?? []).filter((r) => r.include && r.categoryId), [rows]);
  const sum = (type: 'income' | 'expense') =>
    selected.filter((r) => r.type === type && !isSavings(r.categoryId)).reduce((s, r) => s + r.amount, 0);
  const toClassify = (rows ?? []).filter((r) => r.include && !r.categoryId).length;
  const visible = (rows ?? []).filter((r) => filter === 'all' || r.status === 'review' || r.status === 'internal');

  async function confirm() {
    if (!rows) return;
    setBusy(true);
    const n = await commitImport(rows);
    await generateRecurring();
    scheduleSync();
    setBusy(false);
    setDone(n);
    setRows(null);
  }

  return (
    <Modal title="Importer un relevé" onClose={onClose} wide>
      {!rows && (
        <div className="form">
          <p className="hint">
            Sur le site de ta banque (sur ordinateur), ouvre ton compte et exporte les opérations au format <strong>CSV</strong>.
            Le fichier est lu sur cet appareil uniquement. Tu pourras tout vérifier avant l'import, et une opération déjà présente n'est jamais ajoutée deux fois.
          </p>
          {done !== null && <p className="ok-text">✓ {done} opération{done > 1 ? 's' : ''} importée{done > 1 ? 's' : ''}.</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <label className="btn primary">
            Choisir le fichier CSV
            <input type="file" accept=".csv,text/csv" hidden
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ''; }} />
          </label>
        </div>
      )}

      {rows && (
        <>
          <div className="import-summary">
            <span><strong>{selected.length}</strong> à importer sur {rows.length}</span>
            <span className="income-text">+{money(sum('income'))}</span>
            <span>−{money(sum('expense'))}</span>
          </div>
          <div className="segmented">
            <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>Toutes ({rows.length})</button>
            <button className={filter === 'todo' ? 'on' : ''} onClick={() => setFilter('todo')}>
              À vérifier ({rows.filter((r) => r.status === 'review' || r.status === 'internal').length})
            </button>
          </div>
          <p className="hint">
            Les lignes décochées ne seront pas importées. Les virements entre tes comptes sont décochés par défaut :
            choisis « Épargne » si c'est de l'argent mis de côté.
          </p>

          <ul className="import-list">
            {visible.map((r) => {
              const cats = categories.filter((c) => c.type === r.type);
              const locked = r.status === 'imported' || r.status === 'duplicate';
              return (
                <li key={r.key} className={r.include ? '' : 'off'}>
                  <label className="import-check">
                    <input type="checkbox" checked={r.include}
                      onChange={(e) => update(r.key, { include: e.target.checked })} aria-label={`Importer ${r.label}`} />
                  </label>
                  <div className="import-main">
                    <div className="import-top">
                      <span className="tx-title">{r.label}</span>
                      <span className={`tx-amount ${isSavings(r.categoryId) ? 'saving' : r.type}`}>
                        {r.type === 'income' ? '+' : '−'}{money(r.amount)}
                      </span>
                    </div>
                    <div className="import-bottom">
                      <span className="tx-sub">{r.date.slice(8, 10)}/{r.date.slice(5, 7)} · {r.payment}</span>
                      {r.status !== 'new' && <span className={`badge badge-${r.status}`}>{STATUS[r.status]}</span>}
                      {r.recurringId && <span className="badge">🔁 récurrent</span>}
                    </div>
                    <select value={r.categoryId} aria-label={`Catégorie de ${r.label}`}
                      onChange={(e) => update(r.key, { categoryId: e.target.value, include: locked ? r.include : !!e.target.value })}>
                      <option value="">— Choisir une catégorie —</option>
                      {cats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
                    </select>
                  </div>
                </li>
              );
            })}
          </ul>

          {toClassify > 0 && <p className="error">{toClassify} ligne(s) cochée(s) sans catégorie : elles seront ignorées.</p>}
          <div className="form-actions sticky-actions">
            <button className="btn" onClick={() => setRows(null)}>Changer de fichier</button>
            <button className="btn primary" onClick={() => void confirm()} disabled={busy || selected.length === 0}>
              {busy ? 'Import…' : `Importer ${selected.length} opération${selected.length > 1 ? 's' : ''}`}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
