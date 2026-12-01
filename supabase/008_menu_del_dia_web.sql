-- 008_menu_del_dia_web.sql
-- The website (restaurante-sol.com) shows today's menu del dia only from 12:50 to 16:00, Barcelona time.
-- Outside that window this returns null, so a neighbour copying the menu gets nothing in advance.
-- The window is checked here, in the database: the page cannot ask for it at another time.
-- Only dish names go out (es / ca), never ids, owner or prices.
-- Apply: Supabase SQL Editor. Undo: drop function public.menu_del_dia_web();

create or replace function public.menu_del_dia_web() returns jsonb
language sql stable security definer set search_path = '' as $$
  with ahora as (select now() at time zone 'Europe/Madrid' as t),
  hoy as (
    select h.dishes::jsonb as d
    from public.menu_history h, ahora
    where h.date::text = to_char(ahora.t, 'YYYY-MM-DD')
      and ahora.t::time >= time '12:50' and ahora.t::time < time '16:00'
    limit 1
  )
  select jsonb_build_object(
    'fecha', (select to_char(t, 'YYYY-MM-DD') from ahora),
    'primer',  (select coalesce(jsonb_agg(jsonb_build_object('es', x->>'spanish', 'ca', x->>'catalan')), '[]'::jsonb)
                from jsonb_array_elements(coalesce(hoy.d->'primer', '[]'::jsonb)) x where coalesce(x->>'spanish', '') <> ''),
    'segundo', (select coalesce(jsonb_agg(jsonb_build_object('es', x->>'spanish', 'ca', x->>'catalan')), '[]'::jsonb)
                from jsonb_array_elements(coalesce(hoy.d->'segundo', '[]'::jsonb)) x where coalesce(x->>'spanish', '') <> ''),
    'postre',  (select coalesce(jsonb_agg(jsonb_build_object('es', x->>'spanish', 'ca', x->>'catalan')), '[]'::jsonb)
                from jsonb_array_elements(coalesce(hoy.d->'postre', '[]'::jsonb)) x where coalesce(x->>'spanish', '') <> '')
  )
  from hoy
$$;

revoke all on function public.menu_del_dia_web() from public;
grant execute on function public.menu_del_dia_web() to anon, authenticated;

-- Check (any time): outside 12:50-16:00 this is null; inside, today's dishes.
-- select public.menu_del_dia_web();
