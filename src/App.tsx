import { useState } from 'react';
import type { Transaction } from './db';
import { currentMonth } from './utils';
import { useSyncState } from './sync';
import { Dashboard } from './pages/Dashboard';
import { Transactions } from './pages/Transactions';
import { Year } from './pages/Year';
import { RecurringPage } from './pages/Recurring';
import { Settings } from './pages/Settings';
import { TransactionForm } from './components/TransactionForm';

type Tab = 'month' | 'transactions' | 'year' | 'recurring' | 'settings';

const TABS: Array<{ id: Tab; label: string; icon: string }> = [
  { id: 'month', label: 'Mois', icon: '📊' },
  { id: 'transactions', label: 'Opérations', icon: '🧾' },
  { id: 'year', label: 'Année', icon: '📅' },
  { id: 'recurring', label: 'Récurrents', icon: '🔁' },
  { id: 'settings', label: 'Réglages', icon: '⚙️' },
];

function SyncBadge({ onClick }: { onClick: () => void }) {
  const s = useSyncState();
  const map = {
    local: ['💾', 'Local'],
    'signed-out': ['💾', 'Local'],
    idle: ['☁️', 'Synchronisé'],
    syncing: ['🔄', 'Synchro…'],
    offline: ['📴', 'Hors ligne'],
    error: ['⚠️', 'Erreur synchro'],
  } as const;
  const [icon, text] = map[s.status];
  return (
    <button className="sync-badge" onClick={onClick} title={s.error ?? text}>
      <span aria-hidden>{icon}</span> {text}{s.pending > 0 && s.status !== 'local' ? ` · ${s.pending} en attente` : ''}
    </button>
  );
}

export default function App() {
  const [tab, setTab] = useState<Tab>('month');
  const [month, setMonth] = useState(currentMonth());
  const [year, setYear] = useState(Number(currentMonth().slice(0, 4)));
  const [editing, setEditing] = useState<Transaction | 'new' | null>(null);

  const go = (t: Tab) => { setTab(t); window.scrollTo(0, 0); };

  return (
    <div className="app">
      <nav className="nav" aria-label="Navigation principale">
        <div className="brand"><img src="/icon.svg" alt="" width={28} height={28} /> Butin</div>
        {TABS.map((t) => (
          <button key={t.id} className={`nav-item ${tab === t.id ? 'active' : ''}`} onClick={() => go(t.id)} aria-current={tab === t.id ? 'page' : undefined}>
            <span className="nav-icon" aria-hidden>{t.icon}</span>
            <span className="nav-label">{t.label}</span>
          </button>
        ))}
      </nav>

      <main className="main">
        <header className="topbar">
          <h1 className="topbar-title">{TABS.find((t) => t.id === tab)?.label}</h1>
          <SyncBadge onClick={() => go('settings')} />
        </header>
        {tab === 'month' && <Dashboard month={month} setMonth={setMonth} onEdit={setEditing} goTo={go} />}
        {tab === 'transactions' && <Transactions month={month} setMonth={setMonth} onEdit={setEditing} />}
        {tab === 'year' && <Year year={year} setYear={setYear} />}
        {tab === 'recurring' && <RecurringPage />}
        {tab === 'settings' && <Settings />}
      </main>

      {tab !== 'settings' && tab !== 'recurring' && (
        <button className="fab" onClick={() => setEditing('new')} aria-label="Ajouter une opération">+</button>
      )}
      {editing && <TransactionForm tx={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
