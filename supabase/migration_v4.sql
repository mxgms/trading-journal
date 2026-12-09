-- Momentum Trading — migração incremental v4
-- Execute uma única vez no Supabase SQL Editor, antes de publicar os arquivos v4.
-- Registros antigos permanecem NULL (Não informado); não presumimos conformidade retroativa.

alter table public.trades
  add column if not exists compliance text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.trades'::regclass
      and conname = 'trades_compliance_allowed'
  ) then
    alter table public.trades
      add constraint trades_compliance_allowed
      check (compliance is null or compliance in ('Integral', 'Parcial', 'Não cumprida'));
  end if;
end $$;
