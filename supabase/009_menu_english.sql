-- 009_menu_english.sql
-- English dish names for the website only (restaurante-sol.com, English page). Printing does not use them.
-- 1. dishes.english: filled by the app (automatic translation, editable in the library).
-- 2. menu_del_dia_web() also returns "en" for each dish: the library's English name for that Spanish name,
--    else the English copied into the day's menu, else null (the website then shows the Spanish name).
-- Same window as 008: only 12:50-16:00 Barcelona time.
-- Apply in the Supabase SQL Editor BEFORE deploying the app (the app saves the new column).
-- Undo: run 008 again, then: alter table public.dishes drop column english;

alter table public.dishes add column if not exists english text;

create or replace function public.menu_del_dia_web() returns jsonb
language sql stable security definer set search_path = '' as $$
  with ahora as (select now() at time zone 'Europe/Madrid' as t),
  hoy as (
    select h.dishes::jsonb as d, h.owner_id as owner
    from public.menu_history h, ahora
    where h.date::text = to_char(ahora.t, 'YYYY-MM-DD')
      and ahora.t::time >= time '12:50' and ahora.t::time < time '16:00'
    limit 1
  ),
  platos as (
    select c.k, e.pos, e.x
    from hoy, (values ('primer'), ('segundo'), ('postre')) c(k),
         jsonb_array_elements(coalesce(hoy.d->c.k, '[]'::jsonb)) with ordinality e(x, pos)
    where coalesce(e.x->>'spanish', '') <> ''
  ),
  nombres as (
    select p.k, p.pos, jsonb_build_object(
      'es', p.x->>'spanish',
      'ca', p.x->>'catalan',
      'en', coalesce(
        (select nullif(btrim(l.english), '') from public.dishes l, hoy
          where l.owner_id is not distinct from hoy.owner
            and lower(btrim(l.spanish)) = lower(btrim(p.x->>'spanish'))
            and nullif(btrim(l.english), '') is not null
          limit 1),
        nullif(btrim(p.x->>'english'), ''))
    ) as j
    from platos p
  )
  select jsonb_build_object(
    'fecha', (select to_char(t, 'YYYY-MM-DD') from ahora),
    'primer',  coalesce((select jsonb_agg(j order by pos) from nombres where k = 'primer'), '[]'::jsonb),
    'segundo', coalesce((select jsonb_agg(j order by pos) from nombres where k = 'segundo'), '[]'::jsonb),
    'postre',  coalesce((select jsonb_agg(j order by pos) from nombres where k = 'postre'), '[]'::jsonb)
  )
  from hoy
$$;

revoke all on function public.menu_del_dia_web() from public;
grant execute on function public.menu_del_dia_web() to anon, authenticated;

-- Check (any time): outside 12:50-16:00 this is null; inside, today's dishes with es / ca / en.
-- select public.menu_del_dia_web();
-- Dishes still without English:
-- select spanish from public.dishes where coalesce(btrim(english), '') = '' order by spanish;
