-- Trading Journal — Supabase schema
-- Execute este arquivo no SQL Editor do seu projeto Supabase.
-- RLS garante que cada usuário só consulte/altere os próprios trades.

create extension if not exists pgcrypto;

create table if not exists public.trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trade_date date not null,
  trade_time time,
  asset text not null check (asset in ('Nasdaq', 'Oil', 'Gold', 'SP500')),
  direction text not null check (direction in ('Compra', 'Venda')),
  setup text not null check (setup in (
    'Pullback em Linha Rápida',
    'Rompimento em Linha Lenta',
    'Ejeção',
    'Continuidade em Linha Lenta'
  )),
  emotion text not null check (emotion in (
    'Calmo',
    'Confiante',
    'Ansioso',
    'Medo de ficar de fora',
    'Vingança',
    'Frustrado',
    'Eufórico',
    'Incerto'
  )),
  mistakes text[] not null default '{}',
  gross_pnl numeric(14,2) not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trades_mistakes_valid check (
    mistakes <@ array[
      'Caçou trade',
      'Moveu stop',
      'Tamanho inadequado',
      'Sem plano',
      'Saída antecipada',
      'Saída tardia',
      'Direção errada',
      'Ignorou o sinal'
    ]::text[]
  ),
  constraint trades_notes_length check (notes is null or char_length(notes) <= 2000)
);

create index if not exists trades_user_date_idx
  on public.trades (user_id, trade_date desc);

create index if not exists trades_user_created_idx
  on public.trades (user_id, created_at desc);

create or replace function public.set_trades_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trades_updated_at on public.trades;
create trigger trades_updated_at
before update on public.trades
for each row execute function public.set_trades_updated_at();

alter table public.trades enable row level security;

drop policy if exists "Users can read their own trades" on public.trades;
create policy "Users can read their own trades"
on public.trades for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own trades" on public.trades;
create policy "Users can insert their own trades"
on public.trades for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own trades" on public.trades;
create policy "Users can update their own trades"
on public.trades for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own trades" on public.trades;
create policy "Users can delete their own trades"
on public.trades for delete
to authenticated
using ((select auth.uid()) = user_id);

-- Privilégios mínimos para o papel autenticado.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.trades to authenticated;

-- Recomendação: mantenha a confirmação de e-mail habilitada no Supabase Auth.
-- Não crie políticas permissivas para anon. Não exponha service_role no frontend.
