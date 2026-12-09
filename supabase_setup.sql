-- ECHO 1v1 — Global Echo Bot Leaderboard Schema (Supabase)
-- Run this once in your Supabase project: Dashboard -> SQL Editor -> New Query -> Run

create table if not exists public.echo_bots (
  id text primary key,
  name text not null check (char_length(name) between 1 and 24),
  owner text not null default 'Player' check (char_length(owner) between 1 and 24),
  elo integer not null default 1000 check (elo between 500 and 2500),
  duel_wins integer not null default 0 check (duel_wins >= 0),
  duel_losses integer not null default 0 check (duel_losses >= 0),
  composite_rating integer not null default 100,
  profile jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_echo_bots_rating on public.echo_bots (composite_rating desc);
create index if not exists idx_echo_bots_updated on public.echo_bots (updated_at desc);

alter table public.echo_bots enable row level security;

-- Public read & upsert policies for static GitHub Pages clients (using the public anon/publishable key)
drop policy if exists "Public read echo_bots" on public.echo_bots;
create policy "Public read echo_bots"
  on public.echo_bots for select
  using (true);

drop policy if exists "Public insert echo_bots" on public.echo_bots;
create policy "Public insert echo_bots"
  on public.echo_bots for insert
  with check (char_length(id) between 3 and 64);

drop policy if exists "Public update echo_bots" on public.echo_bots;
create policy "Public update echo_bots"
  on public.echo_bots for update
  using (true)
  with check (char_length(id) between 3 and 64);
