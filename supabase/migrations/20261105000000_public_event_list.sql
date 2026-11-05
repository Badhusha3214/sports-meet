-- Public /live schedule: tap an event to see who is in it (bib, name, school; heat & lane once drawn,
-- marks once entered). No DOB or photos. Follows the same "results public" switch as the rest of /live.

-- "100 M" = "100m", "4 x 100 M Relay" = "4×100m Relay", "Sub Junior Boys" = "SUB JUNIOR - BOYS".
create function public.norm_name(p text) returns text
language sql immutable set search_path = '' as $$
  select lower(regexp_replace(replace(coalesce(p, ''), '×', 'x'), '[^a-zA-Z0-9]', '', 'g'))
$$;

-- The meet event a schedule row refers to (null for breaks or when nothing matches).
create function public.schedule_event_id(p_schedule bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select e.id
  from public.schedule s
  join public.events e on public.norm_name(e.name) = public.norm_name(s.event)
  join public.categories c on c.id = e.category_id and public.norm_name(c.name) = public.norm_name(s.category)
  where s.id = p_schedule and not s.is_break
  limit 1
$$;

create function public.public_event_list(p_schedule bigint)
returns table (heat int, lane int, bib int, name text, school text, mark text, status text)
language sql stable security definer set search_path = '' as $$
  with ev as (
    select e.id, e.kind,
      -- Heats rows show the heats line-up; Final rows the final (field events only have a final).
      case when s.round ilike 'heat%' and e.kind <> 'field' then 'heat' else 'final' end as rnd
    from public.schedule s join public.events e on e.id = public.schedule_event_id(s.id)
    where s.id = p_schedule
  ),
  people as (
    select a.id as athlete_id, null::bigint as team_id, a.bib, a.name, sc.name as school
    from ev join public.entries en on en.event_id = ev.id
    join public.athletes a on a.id = en.athlete_id
    join public.schools sc on sc.id = a.school_id
    where ev.kind <> 'relay'
    union all
    select null, t.id, null, 'Team ' || t.team_label, sc.name
    from ev join public.relay_teams t on t.event_id = ev.id
    join public.schools sc on sc.id = t.school_id
    where ev.kind = 'relay'
  )
  select m.heat, m.lane, p.bib, p.name, p.school, coalesce(m.mark, ''), coalesce(m.status, '')
  from people p
  cross join ev
  left join public.marks m on m.event_id = ev.id and m.round = ev.rnd
    and m.athlete_id is not distinct from p.athlete_id and m.relay_team_id is not distinct from p.team_id
  where public.is_staff() or (select public_results from public.settings where id = 1)
  order by m.heat nulls last, m.lane nulls last, p.bib nulls last, p.name
$$;

revoke execute on function public.schedule_event_id(bigint) from public;
revoke execute on function public.public_event_list(bigint) from public;
grant execute on function public.schedule_event_id(bigint) to anon, authenticated;
grant execute on function public.public_event_list(bigint) to anon, authenticated;
