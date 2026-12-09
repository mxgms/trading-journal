-- Momentum Trading — schema original do diário
create extension if not exists pgcrypto;

create table if not exists public.trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trade_date date not null,
  trade_time time,
  asset text not null check (asset in ('Nasdaq','Oil','Gold','SP500')),
  direction text not null check (direction in ('Compra','Venda')),
  setup text not null check (setup in ('Pullback em Linha Rápida','Rompimento em Linha Lenta','Ejeção','Continuidade em Linha Lenta')),
  emotion text not null check (emotion in ('Calmo','Confiante','Ansioso','Medo de ficar de fora','Vingança','Frustrado','Eufórico','Incerto')),
  compliance text check (compliance in ('Integral','Parcial','Não cumprida')),
  mistakes text[] not null default '{}',
  gross_pnl numeric(14,2) not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trades_mistakes_allowed check (
    mistakes <@ array['Caçou trade','Moveu stop','Tamanho inadequado','Sem plano','Saída antecipada','Saída tardia','Direção errada','Ignorou o sinal']::text[]
  )
);

create index if not exists trades_user_date_idx on public.trades(user_id, trade_date desc);
create index if not exists trades_user_created_idx on public.trades(user_id, created_at desc);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_trades_updated_at on public.trades;
create trigger set_trades_updated_at
before update on public.trades
for each row execute function public.set_updated_at();

alter table public.trades enable row level security;

drop policy if exists "Users can view own trades" on public.trades;
create policy "Users can view own trades" on public.trades
for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Users can insert own trades" on public.trades;
create policy "Users can insert own trades" on public.trades
for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "Users can update own trades" on public.trades;
create policy "Users can update own trades" on public.trades
for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can delete own trades" on public.trades;
create policy "Users can delete own trades" on public.trades
for delete to authenticated using (auth.uid() = user_id);

grant select, insert, update, delete on public.trades to authenticated;
