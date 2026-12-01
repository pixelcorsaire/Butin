import { useState } from 'react';
import { db, isSavings, type Category, type TableName, type TxType } from '../db';
import { saveCategory, softDelete, useCategories } from '../data';
import { signIn, signOut, supabase, syncNow, useSyncState } from '../sync';
import { centsToInput, parseAmount, todayISO, uid } from '../utils';
import { ConfirmButton, Modal } from '../components/ui';

export function Settings() {
  return (
    <div className="page">
      <SyncCard />
      <CategoriesCard />
      <DataCard />
      <p className="hint center">Butin · v1.0 · Pixel Corsaire · données stockées sur cet appareil{supabase ? ' et synchronisées avec ton Supabase' : ''}.</p>
    </div>
  );
}

function SyncCard() {
  const s = useSyncState();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  if (!supabase) {
    return (
      <section className="card">
        <h3>Synchronisation</h3>
        <p>Mode <strong>local uniquement</strong> : les données restent sur cet appareil.</p>
        <p className="hint">Pour synchroniser PC et téléphone, renseigne VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY (voir README).</p>
      </section>
    );
  }

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await signIn(email.trim(), password); setPassword(''); } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }

  if (s.status === 'signed-out') {
    return (
      <section className="card">
        <h3>Synchronisation</h3>
        <p className="hint">Connecte-toi pour synchroniser tes appareils. Tes données locales seront envoyées sur ton compte.</p>
        <form className="form" onSubmit={login}>
          <label className="field"><span>E-mail</span><input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
          <label className="field"><span>Mot de passe</span><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
          {err && <p className="error" role="alert">{err}</p>}
          <button className="btn primary" disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</button>
        </form>
      </section>
    );
  }

  const label = { syncing: '🔄 Synchronisation…', idle: '✓ À jour', error: '⛔ Erreur', offline: '📴 Hors ligne', local: '', 'signed-out': '' }[s.status];
  return (
    <section className="card">
      <h3>Synchronisation</h3>
      <div className="stats">
        <div><span className="muted">Compte</span><strong>{s.email}</strong></div>
        <div><span className="muted">État</span><strong>{label}</strong></div>
        <div><span className="muted">Dernière synchro</span><strong>{s.lastSync ? new Date(s.lastSync).toLocaleString('fr-FR') : 'jamais'}</strong></div>
        <div><span className="muted">En attente d'envoi</span><strong>{s.pending}</strong></div>
      </div>
      {s.error && <p className={s.status === 'error' ? 'error' : 'hint'}>{s.error}</p>}
      <div className="form-actions">
        <ConfirmButton label="Se déconnecter" className="btn" confirmLabel="Oui, me déconnecter"
          message="Se déconnecter ? Les données restent sur cet appareil." onConfirm={signOut} />
        <button className="btn primary" onClick={() => syncNow()} disabled={s.status === 'syncing'}>Synchroniser</button>
      </div>
    </section>
  );
}

function CategoriesCard() {
  const categories = useCategories();
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const [tab, setTab] = useState<TxType>('expense');
  const list = categories.filter((c) => c.type === tab);
  return (
    <section className="card">
      <div className="card-head">
        <h3>Catégories et budgets</h3>
        <button className="btn small" onClick={() => setEditing('new')}>+ Ajouter</button>
      </div>
      <div className="segmented">
        <button className={tab === 'expense' ? 'on expense' : ''} onClick={() => setTab('expense')}>Dépenses</button>
        <button className={tab === 'income' ? 'on income' : ''} onClick={() => setTab('income')}>Revenus</button>
      </div>
      <ul className="tx-list">
        {list.map((c) => (
          <li key={c.id}>
            <button className="tx-row" onClick={() => setEditing(c)}>
              <span className="tx-icon" aria-hidden>{c.icon}</span>
              <span className="tx-main"><span className="tx-title">{c.name}</span></span>
              <span className="muted">{c.budget ? `Budget ${centsToInput(c.budget)} €` : ''}</span>
            </button>
          </li>
        ))}
      </ul>
      {editing && (
        <CategoryForm cat={editing === 'new' ? null : editing} defaultType={tab}
          nextPosition={categories.length ? Math.max(...categories.map((c) => c.position)) + 1 : 0}
          onClose={() => setEditing(null)} />
      )}
    </section>
  );
}

function CategoryForm({ cat, defaultType, nextPosition, onClose }: { cat: Category | null; defaultType: TxType; nextPosition: number; onClose: () => void }) {
  const [name, setName] = useState(cat?.name ?? '');
  const [icon, setIcon] = useState(cat?.icon ?? '📁');
  const [type, setType] = useState<TxType>(cat?.type ?? defaultType);
  const [budget, setBudget] = useState(cat?.budget ? centsToInput(cat.budget) : '');
  const [err, setErr] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setErr('Nom requis');
    const b = budget.trim() ? parseAmount(budget) : null;
    if (budget.trim() && !b) return setErr('Budget invalide');
    await saveCategory({ id: cat?.id ?? uid(), name: name.trim(), icon: icon.trim() || '📁', type, budget: type === 'expense' ? b : null, position: cat?.position ?? nextPosition });
    onClose();
  }

  async function removeMessage() {
    if (!cat) return '';
    const used = await db.transactions.where('categoryId').equals(cat.id).filter((t) => !t.deleted).count();
    return used
      ? `${used} opération(s) utilisent cette catégorie. Elles seront conservées mais n'apparaîtront plus dans le choix des catégories. Supprimer ?`
      : 'Supprimer cette catégorie ?';
  }

  async function remove() {
    if (!cat) return;
    await softDelete('categories', cat.id);
    onClose();
  }

  return (
    <Modal title={cat ? 'Modifier la catégorie' : 'Nouvelle catégorie'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {!cat && (
          <div className="segmented">
            <button type="button" className={type === 'expense' ? 'on expense' : ''} onClick={() => setType('expense')}>Dépense</button>
            <button type="button" className={type === 'income' ? 'on income' : ''} onClick={() => setType('income')}>Revenu</button>
          </div>
        )}
        <div className="row2 icon-row">
          <label className="field"><span>Icône (emoji)</span><input value={icon} onChange={(e) => setIcon(e.target.value)} maxLength={4} /></label>
          <label className="field"><span>Nom</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus /></label>
        </div>
        {type === 'expense' && !(cat && isSavings(cat.id)) && (
          <label className="field"><span>Budget mensuel (€, facultatif)</span>
            <input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="ex. 400" />
          </label>
        )}
        {err && <p className="error" role="alert">{err}</p>}
        <div className="form-actions">
          {cat && <ConfirmButton label="Supprimer" message={removeMessage} confirmLabel="Oui, supprimer" onConfirm={remove} />}
          <button className="btn primary">Enregistrer</button>
        </div>
      </form>
    </Modal>
  );
}

function download(name: string, content: string, mime: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function DataCard() {
  const [msg, setMsg] = useState('');

  async function exportCsv() {
    const cats = new Map((await db.categories.toArray()).map((c) => [c.id, c.name]));
    const txs = (await db.transactions.toArray()).filter((t) => !t.deleted).sort((a, b) => a.date.localeCompare(b.date));
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const lines = [
      'Date;Type;Montant;Catégorie;Moyen de paiement;Note;Récurrent',
      ...txs.map((t) => [
        t.date, t.type === 'income' ? 'Revenu' : 'Dépense',
        ((t.type === 'income' ? 1 : -1) * t.amount / 100).toFixed(2).replace('.', ','),
        esc(cats.get(t.categoryId) ?? ''), t.payment, esc(t.note), t.recurringId ? 'oui' : '',
      ].join(';')),
    ];
    // BOM pour qu'Excel lise correctement les accents.
    download(`butin-operations-${todayISO()}.csv`, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  }

  async function exportJson() {
    const dump = {
      app: 'butin', version: 1, exportedAt: new Date().toISOString(),
      categories: await db.categories.toArray(), recurrings: await db.recurrings.toArray(), transactions: await db.transactions.toArray(),
    };
    download(`butin-sauvegarde-${todayISO()}.json`, JSON.stringify(dump), 'application/json');
  }

  async function importJson(file: File) {
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== 'butin') throw new Error('Ce fichier n’est pas une sauvegarde Butin.');
      let n = 0;
      for (const t of ['categories', 'recurrings', 'transactions'] as TableName[]) {
        const table = db.table(t);
        for (const row of data[t] ?? []) {
          const cur = await table.get(row.id);
          if (!cur || cur.updatedAt < row.updatedAt) { await table.put({ ...row, dirty: 1 }); n++; }
        }
      }
      setMsg(`✓ ${n} élément(s) importé(s).`);
      void syncNow();
    } catch (e) {
      setMsg(`⛔ ${(e as Error).message}`);
    }
  }

  return (
    <section className="card">
      <h3>Mes données</h3>
      <p className="hint">Fais une sauvegarde de temps en temps : c'est ta garantie de ne jamais rien perdre.</p>
      <div className="btn-row">
        <button className="btn" onClick={exportCsv}>Exporter en CSV (Excel)</button>
        <button className="btn" onClick={exportJson}>Sauvegarde complète (JSON)</button>
        <label className="btn">
          Restaurer une sauvegarde
          <input type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importJson(f); e.target.value = ''; }} />
        </label>
      </div>
      {msg && <p className="hint">{msg}</p>}
    </section>
  );
}
