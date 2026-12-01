import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { db, type TableName } from './db';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** null si Supabase n'est pas configuré : l'application fonctionne alors en local uniquement. */
export const supabase: SupabaseClient | null = URL && KEY ? createClient(URL, KEY) : null;

// ---------- État de la synchro, observable depuis React ----------

export interface SyncState {
  status: 'local' | 'signed-out' | 'idle' | 'syncing' | 'error' | 'offline';
  email: string | null;
  lastSync: number | null;
  pending: number;
  error: string | null;
}

let state: SyncState = {
  status: supabase ? 'signed-out' : 'local',
  email: null,
  lastSync: Number(localStorage.getItem('sync:last')) || null,
  pending: 0,
  error: null,
};
const listeners = new Set<() => void>();
const setState = (patch: Partial<SyncState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export const useSyncState = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );

async function countPending() {
  const n = await Promise.all((['categories', 'recurrings', 'transactions'] as TableName[]).map((t) => db.table(t).where('dirty').equals(1).count()));
  return n.reduce((a, b) => a + b, 0);
}
export const refreshPending = async () => setState({ pending: await countPending() });

// ---------- Conversion local <-> serveur (camelCase <-> snake_case) ----------

const toSnake = (s: string) => s.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const toCamel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

function toRemote(row: Record<string, unknown>, userId: string) {
  const out: Record<string, unknown> = { user_id: userId };
  for (const [k, v] of Object.entries(row)) if (k !== 'dirty') out[toSnake(k)] = v;
  return out;
}

function fromRemote(row: Record<string, unknown>) {
  const out: Record<string, unknown> = { dirty: 0 };
  for (const [k, v] of Object.entries(row)) {
    if (k === 'user_id' || k === 'server_updated_at') continue;
    out[toCamel(k)] = k === 'updated_at' ? Number(v) : v;
  }
  return out;
}

// ---------- Synchronisation d'une table ----------

const cursorKey = (userId: string, table: string) => `sync:${userId}:${table}`;

async function syncTable(client: SupabaseClient, userId: string, table: TableName) {
  const local = db.table(table);

  // 1) Récupérer ce qui a changé sur le serveur depuis la dernière fois.
  let cursor = localStorage.getItem(cursorKey(userId, table)) ?? '1970-01-01T00:00:00Z';
  for (;;) {
    const { data, error } = await client
      .from(table)
      .select('*')
      .gt('server_updated_at', cursor)
      .order('server_updated_at', { ascending: true })
      .limit(1000);
    if (error) throw error;
    if (!data.length) break;

    await db.transaction('rw', local, async () => {
      for (const remote of data) {
        const mine = await local.get(remote.id);
        // La version la plus récente gagne. Une modif locale plus récente sera envoyée juste après.
        if (!mine || !mine.dirty || mine.updatedAt <= Number(remote.updated_at)) {
          await local.put(fromRemote(remote));
        }
      }
    });
    cursor = data[data.length - 1].server_updated_at;
    localStorage.setItem(cursorKey(userId, table), cursor);
    if (data.length < 1000) break;
  }

  // 2) Envoyer les modifications locales.
  const dirty = await local.where('dirty').equals(1).toArray();
  for (let i = 0; i < dirty.length; i += 500) {
    const chunk = dirty.slice(i, i + 500);
    const { error } = await client.from(table).upsert(chunk.map((r) => toRemote(r, userId)), { onConflict: 'user_id,id' });
    if (error) throw error;
    await db.transaction('rw', local, async () => {
      for (const r of chunk) {
        const cur = await local.get(r.id);
        // Ne pas effacer le marqueur si la ligne a été re-modifiée pendant l'envoi.
        if (cur && cur.updatedAt === r.updatedAt) await local.update(r.id, { dirty: 0 });
      }
    });
  }
}

// ---------- Orchestration ----------

let running: Promise<void> | null = null;
let again = false;
let onSynced: (() => Promise<void>) | null = null;

/** Fonction appelée après chaque synchro réussie (génération des récurrents). */
export const setAfterSync = (fn: () => Promise<void>) => (onSynced = fn);

export async function syncNow(): Promise<void> {
  await refreshPending();
  if (!supabase) return;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (!user) return setState({ status: 'signed-out', email: null });
      if (!navigator.onLine) return setState({ status: 'offline', email: user.email ?? null });

      setState({ status: 'syncing', email: user.email ?? null, error: null });
      // Ordre : catégories et récurrents avant les opérations.
      for (const t of ['categories', 'recurrings', 'transactions'] as TableName[]) await syncTable(supabase, user.id, t);
      await onSynced?.();
      const now = Date.now();
      localStorage.setItem('sync:last', String(now));
      setState({ status: 'idle', lastSync: now });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
      const offline = !navigator.onLine || /fetch|network/i.test(msg);
      setState({
        status: offline ? 'offline' : 'error',
        error: offline
          ? 'Serveur injoignable (hors ligne, ou projet Supabase en pause). Tes données sont gardées sur cet appareil.'
          : msg,
      });
    } finally {
      await refreshPending();
      running = null;
      if (again) {
        again = false;
        void syncNow();
      }
    }
  })();
  return running;
}

let timer: number | undefined;
/** Synchro différée de 2 s après une modification (regroupe les saisies rapides). */
export function scheduleSync() {
  void refreshPending();
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void syncNow(), 2000);
}

export function startAutoSync() {
  void syncNow();
  window.addEventListener('online', () => void syncNow());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void syncNow());
  window.setInterval(() => void syncNow(), 5 * 60 * 1000);
  supabase?.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') void syncNow();
  });
}

export async function signIn(email: string, password: string) {
  if (!supabase) throw new Error('Supabase non configuré');
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'E-mail ou mot de passe incorrect' : error.message);
}

export async function signOut() {
  await supabase?.auth.signOut();
  setState({ status: 'signed-out', email: null });
}
