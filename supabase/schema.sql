-- Zein da Zein? Zubietan · esquema de Supabase
-- Ejecuta este archivo en el SQL Editor del proyecto.

create extension if not exists pgcrypto;

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null unique,
  player_name text not null check (char_length(player_name) between 2 and 90),
  email text not null check (char_length(email) between 5 and 120),
  answers jsonb not null default '{}'::jsonb,
  answered_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.submissions enable row level security;
revoke all on table public.submissions from anon, authenticated;

-- RPC que usa la web. Es SECURITY DEFINER para poder escribir sin exponer la tabla.
create or replace function public.submit_game(
  p_client_id uuid,
  p_name text,
  p_email text,
  p_answers jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count int;
begin
  if now() > timestamptz '2026-12-17 23:59:59+01' then
    raise exception 'El plazo de participación ha terminado.';
  end if;

  if p_client_id is null then
    raise exception 'Falta el identificador de la partida.';
  end if;

  if p_name is null or char_length(trim(p_name)) < 2 then
    raise exception 'El nombre no es válido.';
  end if;

  if p_email is null or p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' then
    raise exception 'El email no es válido.';
  end if;

  if jsonb_typeof(p_answers) <> 'object' then
    raise exception 'Las respuestas no son válidas.';
  end if;

  select count(*) into v_count from jsonb_object_keys(p_answers);
  if v_count > 73 then
    raise exception 'Hay demasiadas respuestas.';
  end if;

  insert into public.submissions (client_id, player_name, email, answers, answered_count)
  values (p_client_id, trim(p_name), lower(trim(p_email)), p_answers, v_count)
  on conflict (client_id) do update
    set player_name = excluded.player_name,
        email = excluded.email,
        answers = excluded.answers,
        answered_count = excluded.answered_count,
        updated_at = now();
end;
$$;

revoke all on function public.submit_game(uuid, text, text, jsonb) from public;
grant execute on function public.submit_game(uuid, text, text, jsonb) to anon;

-- Para la organización:
--   select * from public.submissions order by updated_at desc;
--   copia el resultado a CSV desde el Table Editor.
--
-- Si quieres consultar desde una hoja de cálculo, añade una política de SELECT
-- solo para un usuario autenticado de administración, nunca para anon.
