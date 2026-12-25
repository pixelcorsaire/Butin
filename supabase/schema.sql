-- ============================================================
-- Butin (Pixel Corsaire) : tables Supabase
-- À coller dans Supabase > SQL Editor > New query, puis "Run".
-- ============================================================

-- Met à jour l'horodatage serveur à chaque écriture (sert de curseur de synchro).
create or replace function public.touch_server_updated_at()
returns trigger language plpgsql as $$
begin
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

create table if not exists public.categories (
  id text not null,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  icon text not null default '',
  type text not null check (type in ('expense', 'income')),
  budget bigint,
  position integer not null default 0,
  updated_at bigint not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table if not exists public.recurrings (
  id text not null,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  type text not null check (type in ('expense', 'income')),
  amount bigint not null,
  category_id text not null,
  note text not null default '',
  payment text not null default '',
  day integer not null,
  start_month text not null,
  end_month text,
  active boolean not null default true,
  updated_at bigint not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

-- Récurrents tous les X jours (ajouté en v1.1) : sans effet si les colonnes existent déjà.
alter table public.recurrings add column if not exists every_days integer;
alter table public.recurrings add column if not exists start_date date;

create table if not exists public.transactions (
  id text not null,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  type text not null check (type in ('expense', 'income')),
  amount bigint not null,          -- en centimes
  category_id text not null,
  date date not null,
  note text not null default '',
  payment text not null default '',
  recurring_id text,
  updated_at bigint not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create index if not exists categories_sync_idx on public.categories (user_id, server_updated_at);
create index if not exists recurrings_sync_idx on public.recurrings (user_id, server_updated_at);
create index if not exists transactions_sync_idx on public.transactions (user_id, server_updated_at);

do $$
declare t text;
begin
  foreach t in array array['categories', 'recurrings', 'transactions'] loop
    execute format('drop trigger if exists touch on public.%I', t);
    execute format('create trigger touch before insert or update on public.%I
                    for each row execute function public.touch_server_updated_at()', t);

    -- Sécurité : chaque utilisateur ne voit et ne modifie que ses propres données.
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own_rows on public.%I', t);
    execute format('create policy own_rows on public.%I for all to authenticated
                    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);

    -- Accès via l'API uniquement pour les utilisateurs connectés (jamais pour les visiteurs anonymes).
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
