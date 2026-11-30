-- Many meets in one app. A superadmin creates meets and their admins; every login belongs to one meet
-- and only ever sees that meet's data. The existing meet becomes meet 1, so nothing about it changes.
--
-- Isolation is enforced by the database, not the screens:
--   * every data table has meet_id, filled in automatically from the signed-in user's meet;
--   * a RESTRICTIVE row-level-security policy on each table ANDs "meet_id = my meet" onto the existing rules;
--   * a trigger stops rows pointing at another meet's rows (e.g. an entry for another meet's athlete);
--   * every SECURITY DEFINER function (which skips row-level security) filters by meet itself.

-- ---------------------------------------------------------------------------
-- Meets: the settings table, one row per meet
-- ---------------------------------------------------------------------------

alter table public.settings drop constraint settings_id_check;
create sequence public.settings_id_seq owned by public.settings.id;
select setval('public.settings_id_seq', greatest((select max(id) from public.settings), 1));
alter table public.settings alter column id set default nextval('public.settings_id_seq');

alter table public.settings
  add column slug text,
  add column logo_path text,
  add column created_at timestamptz not null default now();
-- "VELOCIA 26" → "velocia-26": the meet's public address, /live?m=velocia-26.
update public.settings
  set slug = coalesce(nullif(trim(both '-' from lower(regexp_replace(meet_name, '[^a-zA-Z0-9]+', '-', 'g'))), ''), 'meet-' || id);
alter table public.settings
  alter column slug set not null,
  add constraint settings_slug_key unique (slug),
  add constraint settings_slug_check check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$');

-- ---------------------------------------------------------------------------
-- Logins belong to a meet
-- ---------------------------------------------------------------------------

alter table public.profiles add column meet_id int references public.settings (id) on delete set null;
update public.profiles set meet_id = (select min(id) from public.settings);

create function public.my_meet() returns int
language sql stable security definer set search_path = '' as $$
  select meet_id from public.profiles where id = auth.uid()
$$;

create function public.is_superadmin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select role = 'superadmin' from public.profiles where id = auth.uid()), false)
$$;

-- Inside the meet they have open, a superadmin has every admin right.
create or replace function public.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select case when role = 'superadmin' then 'admin'::public.app_role else role end
  from public.profiles where id = auth.uid()
$$;

-- The meet a public page asks for; staff default to their own, visitors to the first meet.
create function public.resolve_meet(p_meet int) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(p_meet, public.my_meet(), (select min(id) from public.settings))
$$;

-- Results of a meet are visible to its own staff, the superadmin, and everyone once it is made public.
create function public.can_view_meet(p_meet int) returns boolean
language sql stable security definer set search_path = '' as $$
  select (public.is_staff() and public.my_meet() = p_meet)
    or public.is_superadmin()
    or coalesce((select public_results from public.settings where id = p_meet), false)
$$;

-- First account in a fresh install is the superadmin. Accounts made from the app are given their meet
-- and role straight after (users/actions.ts, superadmin/actions.ts).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  first boolean := not exists (select 1 from public.profiles);
begin
  insert into public.profiles (id, email, full_name, role, meet_id)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case when first then 'superadmin'::public.app_role else 'entry'::public.app_role end,
    case when first then (select min(id) from public.settings) end
  );
  return new;
end;
$$;

-- Admins manage their own meet's logins only; only the superadmin moves logins between meets.
create function public.guard_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.is_superadmin() then
    return new;
  end if;
  if new.meet_id is distinct from old.meet_id then
    raise exception 'Only the superadmin can move a login to another meet.';
  end if;
  if (new.role = 'superadmin') <> (old.role = 'superadmin') then
    raise exception 'Only the superadmin can change that login.';
  end if;
  return new;
end;
$$;
create trigger profiles_guard before update on public.profiles for each row execute function public.guard_profile();

create policy "profiles: meet scope" on public.profiles as restrictive for all to authenticated
  using (id = auth.uid() or public.is_superadmin() or (meet_id = (select public.my_meet()) and role <> 'superadmin'))
  with check (id = auth.uid() or public.is_superadmin() or (meet_id = (select public.my_meet()) and role <> 'superadmin'));

-- Settings: each meet reads and edits its own row; the superadmin sees them all.
drop policy "settings: staff read" on public.settings;
drop policy "settings: admin update" on public.settings;
create policy "settings: own meet read" on public.settings for select to authenticated
  using (id = (select public.my_meet()) or public.is_superadmin());
create policy "settings: admin update" on public.settings for update to authenticated
  using (public.is_admin() and id = (select public.my_meet()))
  with check (public.is_admin() and id = (select public.my_meet()));

create function public.guard_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_superadmin() and new.slug is distinct from old.slug then
    raise exception 'Only the superadmin can change the meet''s web address.';
  end if;
  new.slug := lower(trim(new.slug));
  return new;
end;
$$;
create trigger settings_guard before update on public.settings for each row execute function public.guard_settings();

-- ---------------------------------------------------------------------------
-- Classes (Std 8 A …) and the athlete's class
-- ---------------------------------------------------------------------------

create table public.classes (
  id bigint generated by default as identity primary key,
  name text not null check (length(trim(name)) > 0),
  sort_order int not null default 0
);
alter table public.classes enable row level security;
create policy "classes: staff read" on public.classes for select to authenticated using (public.is_staff());
create policy "classes: admin write" on public.classes for all to authenticated using (public.is_admin()) with check (public.is_admin());

alter table public.athletes add column class_name text;

-- ---------------------------------------------------------------------------
-- meet_id on every data table
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['schools', 'categories', 'events', 'athletes', 'entries', 'relay_teams', 'relay_members',
                           'results', 'schedule', 'marks', 'checkins', 'classes'] loop
    -- A constant default fills existing rows without firing their triggers; then new rows default to the user's meet.
    execute format('alter table public.%I add column meet_id int not null default 1', t);
    execute format('alter table public.%I alter column meet_id set default public.my_meet()', t);
    execute format('alter table public.%I add constraint %I foreign key (meet_id) references public.settings (id) on delete cascade', t, t || '_meet_fk');
    execute format('create index %I on public.%I (meet_id)', t || '_meet_idx', t);
    execute format(
      'create policy "meet scope" on public.%I as restrictive for all to authenticated
         using (meet_id = (select public.my_meet())) with check (meet_id = (select public.my_meet()))', t);
  end loop;
end;
$$;

-- Names and bibs only need to be unique within a meet.
alter table public.schools drop constraint schools_name_key, drop constraint schools_short_code_key;
alter table public.schools add constraint schools_meet_name_key unique (meet_id, name),
  add constraint schools_meet_short_code_key unique (meet_id, short_code);
alter table public.categories drop constraint categories_name_key;
alter table public.categories add constraint categories_meet_name_key unique (meet_id, name);
alter table public.athletes drop constraint athletes_bib_key;
alter table public.athletes add constraint athletes_meet_bib_key unique (meet_id, bib);
alter table public.classes add constraint classes_meet_name_key unique (meet_id, name);

-- A row may only point at rows of its own meet. Arguments: pairs of (column, table).
-- SECURITY DEFINER so it also sees rows the user can't, which is exactly what it has to catch.
create function public.meet_scope() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  j jsonb := to_jsonb(new);
  i int := 0;
  ref bigint;
  owner int;
begin
  while i < tg_nargs loop
    ref := (j ->> tg_argv[i])::bigint;
    if ref is not null then
      execute format('select meet_id from public.%I where id = $1', tg_argv[i + 1]) into owner using ref;
      if owner is not null and owner <> new.meet_id then
        raise exception 'That % belongs to another meet.', replace(rtrim(tg_argv[i + 1], 's'), '_', ' ');
      end if;
    end if;
    i := i + 2;
  end loop;
  return new;
end;
$$;

-- Named a_… so they run before the other checks on the same table.
create trigger a_meet_scope before insert or update on public.events
  for each row execute function public.meet_scope('category_id', 'categories');
create trigger a_meet_scope before insert or update on public.athletes
  for each row execute function public.meet_scope('school_id', 'schools', 'category_id', 'categories');
create trigger a_meet_scope before insert or update on public.entries
  for each row execute function public.meet_scope('athlete_id', 'athletes', 'event_id', 'events');
create trigger a_meet_scope before insert or update on public.relay_teams
  for each row execute function public.meet_scope('event_id', 'events', 'school_id', 'schools');
create trigger a_meet_scope before insert or update on public.relay_members
  for each row execute function public.meet_scope('team_id', 'relay_teams', 'athlete_id', 'athletes');
create trigger a_meet_scope before insert or update on public.results
  for each row execute function public.meet_scope('event_id', 'events', 'athlete_id', 'athletes', 'relay_team_id', 'relay_teams');
create trigger a_meet_scope before insert or update on public.marks
  for each row execute function public.meet_scope('event_id', 'events', 'athlete_id', 'athletes', 'relay_team_id', 'relay_teams');
create trigger a_meet_scope before insert or update on public.checkins
  for each row execute function public.meet_scope('event_id', 'events', 'athlete_id', 'athletes', 'relay_team_id', 'relay_teams');

-- ---------------------------------------------------------------------------
-- Validation and relay functions that assumed one meet
-- ---------------------------------------------------------------------------

create or replace function public.validate_athlete() returns trigger
language plpgsql set search_path = '' as $$
declare
  c public.categories;
  finalized boolean;
begin
  select * into c from public.categories where id = new.category_id;
  if c.gender <> new.gender then
    raise exception 'Category % is for %, but the athlete is %.', c.name, c.gender, new.gender;
  end if;
  if new.dob < c.dob_from or (c.dob_to is not null and new.dob > c.dob_to) then
    raise exception 'Date of birth % is not eligible for category %.', to_char(new.dob, 'DD-MM-YYYY'), c.name;
  end if;

  new.name := regexp_replace(trim(new.name), '\s+', ' ', 'g');
  new.class_name := nullif(regexp_replace(trim(coalesce(new.class_name, '')), '\s+', ' ', 'g'), '');

  if tg_op = 'UPDATE' then
    if new.bib is distinct from old.bib then
      select bibs_finalized into finalized from public.settings where id = new.meet_id;
      if not public.is_admin() and auth.uid() is not null then
        raise exception 'Only an admin can change bib numbers.';
      end if;
      if finalized and old.bib is not null then
        raise exception 'Bib numbers are finalized. Un-finalize them before changing an existing bib.';
      end if;
    end if;
    -- Moving to another category drops entries that no longer belong to it.
    if new.category_id <> old.category_id then
      delete from public.entries e
      using public.events ev
      where e.athlete_id = new.id and ev.id = e.event_id and ev.category_id <> new.category_id;
      delete from public.relay_members m where m.athlete_id = new.id;
    end if;
    if new.school_id <> old.school_id then
      delete from public.relay_members m where m.athlete_id = new.id;
    end if;
    new.updated_at := now();
  elsif new.bib is not null and not public.is_admin() and auth.uid() is not null then
    raise exception 'Only an admin can assign bib numbers.';
  end if;
  return new;
end;
$$;

-- Relay letters follow the alphabetical order of the meet's own schools.
create or replace function public.relabel_relay_teams(p_event bigint) returns void
language plpgsql set search_path = '' as $$
declare
  m int := (select meet_id from public.events where id = p_event);
begin
  perform pg_advisory_xact_lock(p_event);
  -- Two steps so letters can move between teams without hitting the unique (event, letter) rule.
  update public.relay_teams t set team_label = '~' || t.id
  from (
    select x.id,
      public.relay_label(r.sr::int)
        || case when row_number() over (partition by x.school_id order by x.created_at, x.id) > 1
             then (row_number() over (partition by x.school_id order by x.created_at, x.id))::text else '' end as label
    from public.relay_teams x
    join (select id, row_number() over (order by name) as sr from public.schools where meet_id = m) r on r.id = x.school_id
    where x.event_id = p_event
  ) r
  where r.id = t.id and t.team_label <> r.label;

  update public.relay_teams t set team_label = r.label
  from (
    select x.id,
      public.relay_label(r.sr::int)
        || case when row_number() over (partition by x.school_id order by x.created_at, x.id) > 1
             then (row_number() over (partition by x.school_id order by x.created_at, x.id))::text else '' end as label
    from public.relay_teams x
    join (select id, row_number() over (order by name) as sr from public.schools where meet_id = m) r on r.id = x.school_id
    where x.event_id = p_event
  ) r
  where r.id = t.id and t.team_label <> r.label;
end;
$$;

create or replace function public.schools_relabel_relays() returns trigger
language plpgsql set search_path = '' as $$
declare
  e bigint;
begin
  for e in select distinct event_id from public.relay_teams where public.my_meet() is null or meet_id = public.my_meet() loop
    perform public.relabel_relay_teams(e);
  end loop;
  return null;
end;
$$;

create or replace function public.schedule_event_id(p_schedule bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select e.id
  from public.schedule s
  join public.events e on e.meet_id = s.meet_id and public.norm_name(e.name) = public.norm_name(s.event)
  join public.categories c on c.id = e.category_id and public.norm_name(c.name) = public.norm_name(s.category)
  where s.id = p_schedule and not s.is_break
  limit 1
$$;

-- ---------------------------------------------------------------------------
-- Bibs
-- ---------------------------------------------------------------------------

create or replace function public.allocate_bibs(p_order text, p_start integer, p_block integer default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  m int := public.my_meet();
  n int;
  big record;
begin
  if not public.is_admin() then
    raise exception 'Only an admin can allocate bib numbers.';
  end if;
  if (select bibs_finalized from public.settings where id = m) then
    raise exception 'Bib numbers are finalized. Un-finalize them first.';
  end if;
  if p_start is null or p_start < 1 then
    raise exception 'Starting bib must be a positive number.';
  end if;
  if p_block is not null and p_block < 1 then
    raise exception 'Bibs per school must be a positive number.';
  end if;
  if p_order <> 'school' then
    p_block := null;
  end if;

  if p_block is not null then
    select s.name, count(*) as n into big
    from public.athletes a join public.schools s on s.id = a.school_id
    where a.meet_id = m
    group by s.name having count(*) > p_block
    order by count(*) desc limit 1;
    if found then
      raise exception '% has % athletes, more than % bibs per school. Use a bigger block.', big.name, big.n, p_block;
    end if;
  end if;

  update public.athletes set bib = null where bib is not null and meet_id = m;

  if p_block is not null then
    with ranks as (
      select id, row_number() over (order by name) as sr from public.schools where meet_id = m
    ), ordered as (
      select a.id, r.sr,
        row_number() over (partition by a.school_id order by c.sort_order, lower(a.name), a.id) as rn
      from public.athletes a
      join ranks r on r.id = a.school_id
      join public.categories c on c.id = a.category_id
      where a.meet_id = m
    )
    update public.athletes a set bib = p_start + (o.sr - 1) * p_block + o.rn - 1
    from ordered o where o.id = a.id;
  else
    with ordered as (
      select a.id, row_number() over (
        order by
          case when p_order = 'school' then s.name end,
          case when p_order in ('school', 'category') then c.sort_order end,
          case when p_order = 'category' then s.name end,
          lower(a.name), a.id
      ) as rn
      from public.athletes a
      join public.schools s on s.id = a.school_id
      join public.categories c on c.id = a.category_id
      where a.meet_id = m
    )
    update public.athletes a set bib = p_start + o.rn - 1
    from ordered o where o.id = a.id;
  end if;

  get diagnostics n = row_count;
  update public.settings set bib_start = p_start, bib_block = p_block where id = m;
  return n;
end;
$$;

create or replace function public.assign_missing_bibs() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  m int := public.my_meet();
  st public.settings;
  a record;
  lo int;
  nb int;
  n int := 0;
begin
  if not public.is_admin() then
    raise exception 'Only an admin can allocate bib numbers.';
  end if;
  select * into st from public.settings where id = m;

  if st.bib_block is null then
    select greatest(coalesce(max(bib), 0) + 1, st.bib_start) into nb from public.athletes where meet_id = m;
    with ordered as (
      select id, row_number() over (order by created_at, id) as rn
      from public.athletes where bib is null and meet_id = m
    )
    update public.athletes x set bib = nb + o.rn - 1
    from ordered o where o.id = x.id;
    get diagnostics n = row_count;
    return n;
  end if;

  for a in
    select x.id, x.school_id, s.name as school
    from public.athletes x join public.schools s on s.id = x.school_id
    where x.bib is null and x.meet_id = m order by s.name, x.created_at, x.id
  loop
    select st.bib_start + ((min(bib) - st.bib_start) / st.bib_block) * st.bib_block into lo
    from public.athletes where school_id = a.school_id and bib >= st.bib_start;
    if lo is null then
      select st.bib_start + (coalesce((max(bib) - st.bib_start) / st.bib_block, -1) + 1) * st.bib_block into lo
      from public.athletes where bib >= st.bib_start and meet_id = m;
    end if;
    select coalesce(max(bib) + 1, lo) into nb
    from public.athletes where bib between lo and lo + st.bib_block - 1 and meet_id = m;
    if nb > lo + st.bib_block - 1 then
      raise exception 'No free bib left in the block for % (% to %).', a.school, lo, lo + st.bib_block - 1;
    end if;
    update public.athletes set bib = nb where id = a.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.set_bibs_finalized(p_value boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m int := public.my_meet();
begin
  if not public.is_admin() then
    raise exception 'Only an admin can finalize bib numbers.';
  end if;
  if p_value and exists (select 1 from public.athletes where bib is null and meet_id = m) then
    raise exception 'Some athletes have no bib number yet.';
  end if;
  update public.settings set bibs_finalized = p_value where id = m;
end;
$$;

-- ---------------------------------------------------------------------------
-- Public pages: each takes the meet (from /live?m=…); left out, staff get their own meet
-- and visitors the first meet, so the existing /live link and QR keep working.
-- ---------------------------------------------------------------------------

drop function public.public_meet_info();
create function public.public_meet_info(p_slug text default null)
returns table (id int, slug text, meet_name text, venue text, meet_date date, public_results boolean, organiser text, logo_path text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.slug, s.meet_name, s.venue, s.meet_date, s.public_results, s.organiser, s.logo_path
  from public.settings s
  where case when coalesce(trim(p_slug), '') = '' then s.id = public.resolve_meet(null) else s.slug = lower(trim(p_slug)) end
$$;

create function public.public_schedule(p_meet int default null)
returns setof public.schedule
language sql stable security definer set search_path = '' as $$
  select * from public.schedule where meet_id = public.resolve_meet(p_meet) order by sort_order, id
$$;

drop function public.public_categories();
create function public.public_categories(p_meet int default null)
returns table (id bigint, name text, sort_order int, counts_for_points boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.sort_order, c.counts_for_points
  from public.categories c
  where c.meet_id = public.resolve_meet(p_meet) and public.can_view_meet(public.resolve_meet(p_meet))
  order by c.sort_order, c.name
$$;

create or replace function public.public_event_list(p_schedule bigint)
returns table (heat int, lane int, bib int, name text, school text, mark text, status text)
language sql stable security definer set search_path = '' as $$
  with ev as (
    select e.id, e.kind,
      -- Heats rows show the heats line-up; Final rows the final (field events only have a final).
      case when s.round ilike 'heat%' and e.kind <> 'field' then 'heat' else 'final' end as rnd
    from public.schedule s join public.events e on e.id = public.schedule_event_id(s.id)
    where s.id = p_schedule and public.can_view_meet(s.meet_id)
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
  order by m.heat nulls last, m.lane nulls last, p.bib nulls last, p.name
$$;

drop function public.public_individual_scores();
create function public.public_individual_scores(p_meet int default null)
returns table (athlete_id bigint, category_id bigint, name text, bib int, school text, gold int, silver int, bronze int, points int, wins text)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.settings where id = public.resolve_meet(p_meet))
  select a.id, a.category_id, a.name, a.bib, sc.name,
    count(*) filter (where r.position = 1)::int,
    count(*) filter (where r.position = 2)::int,
    count(*) filter (where r.position = 3)::int,
    sum(case r.position when 1 then s.points_first when 2 then s.points_second when 3 then s.points_third else 0 end)::int,
    string_agg(ev.name || ' ' || case r.position when 1 then '1st' when 2 then '2nd' else '3rd' end, ' · ' order by ev.sort_order, r.position)
  from s
  join public.results r on r.meet_id = s.id
  join public.events ev on ev.id = r.event_id and ev.kind <> 'relay'
  join public.athletes a on a.id = r.athlete_id
  join public.schools sc on sc.id = a.school_id
  where public.can_view_meet(s.id)
  group by a.id, a.category_id, a.name, a.bib, sc.name
$$;

drop function public.public_results();
create function public.public_results(p_meet int default null)
returns table (event_id bigint, event text, kind public.event_kind, category text, category_order int, "position" smallint,
               performance text, competitor text, school text)
language sql stable security definer set search_path = '' as $$
  select ev.id, ev.name, ev.kind, c.name, c.sort_order, r.position, r.performance,
    coalesce(a.name, sc_t.name || ' ' || t.team_label),
    coalesce(sc_a.name, sc_t.name)
  from public.results r
  join public.events ev on ev.id = r.event_id
  join public.categories c on c.id = ev.category_id
  left join public.athletes a on a.id = r.athlete_id
  left join public.schools sc_a on sc_a.id = a.school_id
  left join public.relay_teams t on t.id = r.relay_team_id
  left join public.schools sc_t on sc_t.id = t.school_id
  where r.meet_id = public.resolve_meet(p_meet) and public.can_view_meet(public.resolve_meet(p_meet))
  order by c.sort_order, ev.sort_order, ev.name, r.position
$$;

drop function public.school_category_points();
create function public.school_category_points(p_meet int default null)
returns table (school_id bigint, category_id bigint, gold int, silver int, bronze int, points int)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.settings where id = public.resolve_meet(p_meet))
  select coalesce(a.school_id, t.school_id), ev.category_id,
    count(*) filter (where r.position = 1)::int,
    count(*) filter (where r.position = 2)::int,
    count(*) filter (where r.position = 3)::int,
    sum(
      case when ev.kind = 'relay' then
        case r.position when 1 then s.relay_points_first when 2 then s.relay_points_second when 3 then s.relay_points_third else 0 end
      else
        case r.position when 1 then s.points_first when 2 then s.points_second when 3 then s.points_third else 0 end
      end
    )::int
  from s
  join public.results r on r.meet_id = s.id
  join public.events ev on ev.id = r.event_id
  left join public.athletes a on a.id = r.athlete_id
  left join public.relay_teams t on t.id = r.relay_team_id
  where public.can_view_meet(s.id)
  group by 1, 2
$$;

drop function public.school_points();
create function public.school_points(p_meet int default null)
returns table (school_id bigint, school text, gold int, silver int, bronze int, points int)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.settings where id = public.resolve_meet(p_meet)),
  placed as (
    select coalesce(a.school_id, t.school_id) as school_id, r.position, ev.kind
    from s
    join public.results r on r.meet_id = s.id
    join public.events ev on ev.id = r.event_id
    join public.categories c on c.id = ev.category_id
    left join public.athletes a on a.id = r.athlete_id
    left join public.relay_teams t on t.id = r.relay_team_id
    where c.counts_for_points
  )
  select sc.id, sc.name,
    count(*) filter (where p.position = 1)::int,
    count(*) filter (where p.position = 2)::int,
    count(*) filter (where p.position = 3)::int,
    coalesce(sum(
      case when p.kind = 'relay' then
        case p.position when 1 then s.relay_points_first when 2 then s.relay_points_second when 3 then s.relay_points_third else 0 end
      else
        case p.position when 1 then s.points_first when 2 then s.points_second when 3 then s.points_third else 0 end
      end
    ), 0)::int
  from s
  join public.schools sc on sc.meet_id = s.id
  left join placed p on p.school_id = sc.id
  where public.can_view_meet(s.id)
  group by sc.id, sc.name
  order by 6 desc, 3 desc, 4 desc, 5 desc, sc.name
$$;

-- Certificate numbers stay global (W<result>-<athlete>-XXXX); the meet is taken from the result or athlete.
create or replace function public.verify_certificate(p_no text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  n text := upper(regexp_replace(coalesce(p_no, ''), '\s', '', 'g'));
  m text[];
  s public.settings;
  r public.results;
  a public.athletes;
  ev public.events;
  events_text text;
begin
  m := regexp_match(n, '^(W(\d+)-(\d+))-([0-9A-F]{4})$');
  if m is not null then
    select * into r from public.results where id = m[2]::bigint;
    if not found then return null; end if;
    select * into s from public.settings where id = r.meet_id;
    if not public.can_view_meet(s.id) or public.certificate_check(s.cert_salt, m[1]) <> m[4] then return null; end if;
    select * into a from public.athletes where id = m[3]::bigint and meet_id = r.meet_id;
    if not found then return null; end if;
    if not (r.athlete_id = a.id or exists (
      select 1 from public.relay_members rm where rm.team_id = r.relay_team_id and rm.athlete_id = a.id)) then
      return null;
    end if;
    select * into ev from public.events where id = r.event_id;
    return jsonb_build_object(
      'meet_name', s.meet_name, 'venue', s.venue, 'meet_date', s.meet_date, 'organiser', s.organiser,
      'director_name', s.director_name, 'principal_name', s.principal_name,
      'kind', 'merit', 'number', n, 'name', a.name, 'gender', a.gender, 'bib', a.bib,
      'school', (select name from public.schools where id = a.school_id),
      'category', (select name from public.categories where id = ev.category_id),
      'event', ev.name, 'position', r.position, 'performance', r.performance);
  end if;

  m := regexp_match(n, '^(P(\d+))-([0-9A-F]{4})$');
  if m is not null then
    select * into a from public.athletes where id = m[2]::bigint;
    if not found then return null; end if;
    select * into s from public.settings where id = a.meet_id;
    if not public.can_view_meet(s.id) or public.certificate_check(s.cert_salt, m[1]) <> m[3] then return null; end if;
    select string_agg(x.name, ', ' order by x.sort_order, x.name) into events_text from (
      select e.name, e.sort_order from public.entries en join public.events e on e.id = en.event_id where en.athlete_id = a.id
      union
      select e.name, e.sort_order from public.relay_members rm
        join public.relay_teams t on t.id = rm.team_id join public.events e on e.id = t.event_id
      where rm.athlete_id = a.id
    ) x;
    if events_text is null then return null; end if;
    return jsonb_build_object(
      'meet_name', s.meet_name, 'venue', s.venue, 'meet_date', s.meet_date, 'organiser', s.organiser,
      'director_name', s.director_name, 'principal_name', s.principal_name,
      'kind', 'participation', 'number', n, 'name', a.name, 'gender', a.gender, 'bib', a.bib,
      'school', (select name from public.schools where id = a.school_id),
      'category', (select name from public.categories where id = a.category_id),
      'event', events_text);
  end if;

  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Backup restore: only the admin's own meet is replaced
-- ---------------------------------------------------------------------------

create or replace function public.restore_backup(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m int := public.my_meet();
begin
  if not public.is_admin() or m is null then
    raise exception 'Only an admin can restore a backup.';
  end if;
  if p ->> 'app' is distinct from 'sports-meet' then
    raise exception 'This file is not a Sports Meet backup.';
  end if;

  delete from public.results where meet_id = m;
  delete from public.relay_members where meet_id = m;
  delete from public.relay_teams where meet_id = m;
  delete from public.entries where meet_id = m;
  delete from public.athletes where meet_id = m;
  delete from public.events where meet_id = m;
  delete from public.categories where meet_id = m;
  delete from public.schools where meet_id = m;
  if p ? 'classes' then
    delete from public.classes where meet_id = m;
  end if;

  -- Rows keep their ids so printed certificate numbers stay valid. Ids taken by another meet mean
  -- the file came from a different meet.
  if exists (select 1 from public.schools where id in (select (x ->> 'id')::bigint from jsonb_array_elements(coalesce(p -> 'schools', '[]')) x))
    or exists (select 1 from public.categories where id in (select (x ->> 'id')::bigint from jsonb_array_elements(coalesce(p -> 'categories', '[]')) x))
    or exists (select 1 from public.events where id in (select (x ->> 'id')::bigint from jsonb_array_elements(coalesce(p -> 'events', '[]')) x))
    or exists (select 1 from public.athletes where id in (select (x ->> 'id')::bigint from jsonb_array_elements(coalesce(p -> 'athletes', '[]')) x))
    or exists (select 1 from public.relay_teams where id in (select (x ->> 'id')::bigint from jsonb_array_elements(coalesce(p -> 'relay_teams', '[]')) x))
    or exists (select 1 from public.results where id in (select (x ->> 'id')::bigint from jsonb_array_elements(coalesce(p -> 'results', '[]')) x))
  then
    raise exception 'This backup belongs to a different meet and can only be restored into that meet.';
  end if;

  update public.settings s set
    meet_name = x.meet_name, venue = x.venue, meet_date = x.meet_date, organiser = x.organiser,
    principal_name = x.principal_name, director_name = x.director_name, bib_start = x.bib_start,
    bibs_finalized = false, points_first = x.points_first, points_second = x.points_second,
    points_third = x.points_third,
    relay_points_first = coalesce(x.relay_points_first, 10),
    relay_points_second = coalesce(x.relay_points_second, 6),
    relay_points_third = coalesce(x.relay_points_third, 4),
    public_results = x.public_results,
    cert_salt = coalesce(nullif(x.cert_salt, ''), s.cert_salt)
  from jsonb_populate_record(null::public.settings, p -> 'settings') x
  where s.id = m;

  insert into public.schools (id, meet_id, name, short_code, created_at)
  select id, m, name, short_code, coalesce(created_at, now())
  from jsonb_populate_recordset(null::public.schools, coalesce(p -> 'schools', '[]'));

  insert into public.categories (id, meet_id, name, gender, dob_from, dob_to, sort_order, counts_for_points)
  select id, m, name, gender, dob_from, dob_to, sort_order, coalesce(counts_for_points, true)
  from jsonb_populate_recordset(null::public.categories, coalesce(p -> 'categories', '[]'));

  insert into public.classes (meet_id, name, sort_order)
  select m, name, coalesce(sort_order, 0)
  from jsonb_populate_recordset(null::public.classes, coalesce(p -> 'classes', '[]'));

  insert into public.events (id, meet_id, category_id, name, kind, max_per_school, sort_order)
  select id, m, category_id, name, kind, max_per_school, sort_order
  from jsonb_populate_recordset(null::public.events, coalesce(p -> 'events', '[]'));

  insert into public.athletes (id, meet_id, school_id, category_id, name, dob, gender, bib, photo_path, class_name, created_at, updated_at)
  select id, m, school_id, category_id, name, dob, gender, bib, photo_path, class_name, coalesce(created_at, now()), coalesce(updated_at, now())
  from jsonb_populate_recordset(null::public.athletes, coalesce(p -> 'athletes', '[]'));

  insert into public.entries (meet_id, athlete_id, event_id, created_at)
  select m, athlete_id, event_id, coalesce(created_at, now())
  from jsonb_populate_recordset(null::public.entries, coalesce(p -> 'entries', '[]'));

  -- Teams whose letter is unique within their relay keep it; the rest get the next free letter.
  create temp table restore_teams on commit drop as
  select id, event_id, school_id, team_label, coalesce(created_at, now()) as created_at,
    count(*) over (partition by event_id, upper(trim(team_label))) = 1 as keep_label
  from jsonb_populate_recordset(null::public.relay_teams, coalesce(p -> 'relay_teams', '[]'));

  insert into public.relay_teams (id, meet_id, event_id, school_id, team_label, created_at)
  select id, m, event_id, school_id, team_label, created_at from restore_teams where keep_label order by id;
  insert into public.relay_teams (id, meet_id, event_id, school_id, team_label, created_at)
  select id, m, event_id, school_id, null, created_at from restore_teams where not keep_label order by id;

  insert into public.relay_members (meet_id, team_id, athlete_id)
  select distinct m, team_id, athlete_id
  from jsonb_to_recordset(coalesce(p -> 'relay_members', '[]')) as x(team_id bigint, athlete_id bigint);

  insert into public.results (id, meet_id, event_id, athlete_id, relay_team_id, position, performance, created_at)
  select id, m, event_id, athlete_id, relay_team_id, position, coalesce(performance, ''), coalesce(created_at, now())
  from jsonb_populate_recordset(null::public.results, coalesce(p -> 'results', '[]'));

  update public.settings s set bibs_finalized = coalesce((p -> 'settings' ->> 'bibs_finalized')::boolean, false) where s.id = m;

  perform setval(pg_get_serial_sequence('public.schools', 'id'), coalesce((select max(id) from public.schools), 0) + 1, false);
  perform setval(pg_get_serial_sequence('public.categories', 'id'), coalesce((select max(id) from public.categories), 0) + 1, false);
  perform setval(pg_get_serial_sequence('public.events', 'id'), coalesce((select max(id) from public.events), 0) + 1, false);
  perform setval(pg_get_serial_sequence('public.athletes', 'id'), coalesce((select max(id) from public.athletes), 0) + 1, false);
  perform setval(pg_get_serial_sequence('public.relay_teams', 'id'), coalesce((select max(id) from public.relay_teams), 0) + 1, false);
  perform setval(pg_get_serial_sequence('public.results', 'id'), coalesce((select max(id) from public.results), 0) + 1, false);
end;
$$;

-- ---------------------------------------------------------------------------
-- Superadmin tools
-- ---------------------------------------------------------------------------

create function public.superadmin_meets()
returns table (id int, slug text, meet_name text, venue text, meet_date date, logo_path text, created_at timestamptz,
               athletes bigint, events bigint, admins text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.slug, s.meet_name, s.venue, s.meet_date, s.logo_path, s.created_at,
    (select count(*) from public.athletes a where a.meet_id = s.id),
    (select count(*) from public.events e where e.meet_id = s.id),
    (select string_agg(p.email, ', ' order by p.created_at) from public.profiles p where p.meet_id = s.id and p.role = 'admin')
  from public.settings s
  where public.is_superadmin()
  order by s.id
$$;

-- New meet, optionally starting with another meet's categories, events, classes and points.
create function public.create_meet(p_name text, p_slug text, p_copy_from int default null) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v int;
begin
  if not public.is_superadmin() then
    raise exception 'Only the superadmin can create meets.';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Give the meet a name.';
  end if;
  insert into public.settings (meet_name, slug) values (trim(p_name), lower(trim(p_slug))) returning id into v;

  if p_copy_from is not null then
    update public.settings t set
      points_first = f.points_first, points_second = f.points_second, points_third = f.points_third,
      relay_points_first = f.relay_points_first, relay_points_second = f.relay_points_second,
      relay_points_third = f.relay_points_third
    from public.settings f where f.id = p_copy_from and t.id = v;

    drop table if exists copy_categories;
    create temp table copy_categories on commit drop as
    select c.id as old_id, nextval(pg_get_serial_sequence('public.categories', 'id')) as new_id
    from public.categories c where c.meet_id = p_copy_from;

    insert into public.categories (id, meet_id, name, gender, dob_from, dob_to, sort_order, counts_for_points)
    select k.new_id, v, c.name, c.gender, c.dob_from, c.dob_to, c.sort_order, c.counts_for_points
    from public.categories c join copy_categories k on k.old_id = c.id;

    insert into public.events (meet_id, category_id, name, kind, max_per_school, sort_order)
    select v, k.new_id, e.name, e.kind, e.max_per_school, e.sort_order
    from public.events e join copy_categories k on k.old_id = e.category_id;

    insert into public.classes (meet_id, name, sort_order)
    select v, c.name, c.sort_order from public.classes c where c.meet_id = p_copy_from;
  end if;
  return v;
end;
$$;

-- Deletes a meet and everything in it. Its logins are removed by the caller (superadmin/actions.ts).
create function public.delete_meet(p_id int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_superadmin() then
    raise exception 'Only the superadmin can delete meets.';
  end if;
  delete from public.results where meet_id = p_id;
  delete from public.checkins where meet_id = p_id;
  delete from public.marks where meet_id = p_id;
  delete from public.relay_members where meet_id = p_id;
  delete from public.relay_teams where meet_id = p_id;
  delete from public.entries where meet_id = p_id;
  delete from public.athletes where meet_id = p_id;
  delete from public.events where meet_id = p_id;
  delete from public.categories where meet_id = p_id;
  delete from public.schools where meet_id = p_id;
  delete from public.schedule where meet_id = p_id;
  delete from public.classes where meet_id = p_id;
  delete from public.settings where id = p_id;
end;
$$;

-- The superadmin works inside one meet at a time.
create function public.open_meet(p_id int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_superadmin() then
    raise exception 'Only the superadmin can switch meets.';
  end if;
  if not exists (select 1 from public.settings where id = p_id) then
    raise exception 'That meet no longer exists.';
  end if;
  update public.profiles set meet_id = p_id where id = auth.uid();
end;
$$;

revoke execute on function public.superadmin_meets() from public, anon;
revoke execute on function public.create_meet(text, text, int) from public, anon;
revoke execute on function public.delete_meet(int) from public, anon;
revoke execute on function public.open_meet(int) from public, anon;
grant execute on function public.superadmin_meets() to authenticated;
grant execute on function public.create_meet(text, text, int) to authenticated;
grant execute on function public.delete_meet(int) to authenticated;
grant execute on function public.open_meet(int) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: photos stay inside their meet; each meet has its own logo
-- ---------------------------------------------------------------------------

-- New photos are stored under "<meet id>/…"; older ones are matched through the athlete that uses them.
create policy "photos: meet scope" on storage.objects as restrictive for all to authenticated
  using (
    bucket_id <> 'photos'
    or (storage.foldername(objects.name))[1] = (select public.my_meet())::text
    or exists (select 1 from public.athletes a where a.photo_path = objects.name)
  )
  with check (bucket_id <> 'photos' or (storage.foldername(objects.name))[1] = (select public.my_meet())::text);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "logos: admin insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'logos' and public.is_admin() and (storage.foldername(name))[1] = (select public.my_meet())::text);
create policy "logos: admin update" on storage.objects for update to authenticated
  using (bucket_id = 'logos' and public.is_admin() and (storage.foldername(name))[1] = (select public.my_meet())::text);
create policy "logos: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'logos' and public.is_admin() and (storage.foldername(name))[1] = (select public.my_meet())::text);
create policy "logos: read" on storage.objects for select to authenticated
  using (bucket_id = 'logos');
