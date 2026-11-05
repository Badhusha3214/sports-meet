-- What each login may change. Every staff login can still read everything.
--   admin, entry  : all meet data (as before)
--   running       : heats/marks and results of track and relay events
--   shot_put      : marks and results of Shot Put events
--   long_jump     : marks and results of Long Jump events
--   call_room     : athlete check-in (reported / absent) for any event

create function public.is_entry() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(public.my_role() in ('admin', 'entry'), false)
$$;

create function public.can_score(p_event bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_entry() or exists (
    select 1 from public.events e
    where e.id = p_event and case public.my_role()
      when 'running' then e.kind in ('track', 'relay')
      when 'shot_put' then e.name ilike '%shot%put%'
      when 'long_jump' then e.name ilike '%long%jump%'
      else false
    end
  )
$$;

create function public.can_check_in() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(public.my_role() in ('admin', 'entry', 'call_room'), false)
$$;

revoke execute on function public.can_score(bigint) from public, anon;
grant execute on function public.can_score(bigint) to authenticated;

-- Registration data: only admin / data entry may change it.
drop policy "athletes: staff insert" on public.athletes;
drop policy "athletes: staff update" on public.athletes;
create policy "athletes: entry insert" on public.athletes for insert to authenticated with check (public.is_entry());
create policy "athletes: entry update" on public.athletes for update to authenticated
  using (public.is_entry()) with check (public.is_entry());

drop policy "entries: staff all" on public.entries;
create policy "entries: staff read" on public.entries for select to authenticated using (public.is_staff());
create policy "entries: entry insert" on public.entries for insert to authenticated with check (public.is_entry());
create policy "entries: entry update" on public.entries for update to authenticated
  using (public.is_entry()) with check (public.is_entry());
create policy "entries: entry delete" on public.entries for delete to authenticated using (public.is_entry());

drop policy "relay_teams: staff all" on public.relay_teams;
create policy "relay_teams: staff read" on public.relay_teams for select to authenticated using (public.is_staff());
create policy "relay_teams: entry insert" on public.relay_teams for insert to authenticated with check (public.is_entry());
create policy "relay_teams: entry update" on public.relay_teams for update to authenticated
  using (public.is_entry()) with check (public.is_entry());
create policy "relay_teams: entry delete" on public.relay_teams for delete to authenticated using (public.is_entry());

drop policy "relay_members: staff all" on public.relay_members;
create policy "relay_members: staff read" on public.relay_members for select to authenticated using (public.is_staff());
create policy "relay_members: entry insert" on public.relay_members for insert to authenticated with check (public.is_entry());
create policy "relay_members: entry update" on public.relay_members for update to authenticated
  using (public.is_entry()) with check (public.is_entry());
create policy "relay_members: entry delete" on public.relay_members for delete to authenticated using (public.is_entry());

drop policy "photos: staff insert" on storage.objects;
drop policy "photos: staff update" on storage.objects;
drop policy "photos: staff delete" on storage.objects;
create policy "photos: entry insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_entry());
create policy "photos: entry update" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and public.is_entry());
create policy "photos: entry delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_entry());

-- Scoring: each station only its own events.
drop policy "results: staff all" on public.results;
create policy "results: staff read" on public.results for select to authenticated using (public.is_staff());
create policy "results: scorer insert" on public.results for insert to authenticated with check (public.can_score(event_id));
create policy "results: scorer update" on public.results for update to authenticated
  using (public.can_score(event_id)) with check (public.can_score(event_id));
create policy "results: scorer delete" on public.results for delete to authenticated using (public.can_score(event_id));

drop policy "marks: staff all" on public.marks;
create policy "marks: staff read" on public.marks for select to authenticated using (public.is_staff());
create policy "marks: scorer insert" on public.marks for insert to authenticated with check (public.can_score(event_id));
create policy "marks: scorer update" on public.marks for update to authenticated
  using (public.can_score(event_id)) with check (public.can_score(event_id));
create policy "marks: scorer delete" on public.marks for delete to authenticated using (public.can_score(event_id));

-- ---------------------------------------------------------------------------
-- Call room: who reported for an event and who is absent.
-- ---------------------------------------------------------------------------

create table public.checkins (
  id bigint generated by default as identity primary key,
  event_id bigint not null references public.events (id) on delete cascade,
  athlete_id bigint references public.athletes (id) on delete cascade,
  relay_team_id bigint references public.relay_teams (id) on delete cascade,
  status text not null check (status in ('present', 'absent')),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  check ((athlete_id is null) <> (relay_team_id is null)),
  unique (event_id, athlete_id),
  unique (event_id, relay_team_id)
);
create index checkins_event_idx on public.checkins (event_id);

-- Absent in the call room → DNS on the event's heat/final sheets (and back when they turn up).
create function public.checkin_sync_marks() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if new.status = 'absent' then
    update public.marks set status = 'DNS'
    where event_id = new.event_id and status = ''
      and athlete_id is not distinct from new.athlete_id and relay_team_id is not distinct from new.relay_team_id;
  else
    update public.marks set status = ''
    where event_id = new.event_id and status = 'DNS'
      and athlete_id is not distinct from new.athlete_id and relay_team_id is not distinct from new.relay_team_id;
  end if;
  return new;
end;
$$;

create trigger checkins_sync_marks
  before insert or update on public.checkins
  for each row execute function public.checkin_sync_marks();

-- Heats drawn after the call room: absentees start as DNS.
create function public.mark_absent_dns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = '' and exists (
    select 1 from public.checkins c
    where c.event_id = new.event_id and c.status = 'absent'
      and c.athlete_id is not distinct from new.athlete_id and c.relay_team_id is not distinct from new.relay_team_id
  ) then
    new.status := 'DNS';
  end if;
  return new;
end;
$$;

create trigger marks_absent_dns
  before insert on public.marks
  for each row execute function public.mark_absent_dns();

alter table public.checkins enable row level security;
create policy "checkins: staff read" on public.checkins for select to authenticated using (public.is_staff());
create policy "checkins: call room insert" on public.checkins for insert to authenticated with check (public.can_check_in());
create policy "checkins: call room update" on public.checkins for update to authenticated
  using (public.can_check_in()) with check (public.can_check_in());
create policy "checkins: call room delete" on public.checkins for delete to authenticated using (public.can_check_in());

alter publication supabase_realtime add table public.checkins;
