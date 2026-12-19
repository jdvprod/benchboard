-- FloorCall cloud schema for Supabase.
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Safe to run again.
--
-- Model: the app is local-first. Every record (team, player, match, event log, plan...) is stored as JSON
-- in one `records` table, scoped to a team. Coaches who are members of a team can read and write its records.
-- Parents follow a match through a share code with the `watch` function; they never see anything else.

create table if not exists public.teams_cloud (
  id text primary key,
  name text not null default '',
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  team_id text not null references public.teams_cloud(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'coach',            -- owner | coach | viewer
  email text,
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create table if not exists public.records (
  store text not null,                            -- teams, players, matches, logs, ...
  id text not null,
  team_id text not null references public.teams_cloud(id) on delete cascade,
  data jsonb,
  u bigint not null default 0,                    -- the editing device's timestamp (ms), for last-write-wins
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),  -- server time, used for incremental pulls
  primary key (store, id)
);
create index if not exists records_team_updated on public.records (team_id, updated_at);

create table if not exists public.invites (
  code text primary key,
  team_id text not null references public.teams_cloud(id) on delete cascade,
  role text not null default 'coach',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.live_shares (
  code text primary key,
  team_id text not null references public.teams_cloud(id) on delete cascade,
  match_id text not null,
  created_at timestamptz not null default now()
);

-- membership check used by every rule (security definer so it can read members under RLS)
create or replace function public.is_member(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where team_id = t and user_id = auth.uid());
$$;
create or replace function public.can_edit(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where team_id = t and user_id = auth.uid() and role in ('owner', 'coach'));
$$;

-- the creator of a cloud team becomes its owner
create or replace function public.add_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into members (team_id, user_id, role, email)
  values (new.id, new.owner, 'owner', (select email from auth.users where id = new.owner))
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists teams_cloud_owner on public.teams_cloud;
create trigger teams_cloud_owner after insert on public.teams_cloud for each row execute function public.add_owner();

-- last write wins: an older edit never overwrites a newer one; server stamps updated_at
create or replace function public.records_lww() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.u < old.u then return old; end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists records_lww on public.records;
create trigger records_lww before insert or update on public.records for each row execute function public.records_lww();

alter table public.teams_cloud enable row level security;
alter table public.members enable row level security;
alter table public.records enable row level security;
alter table public.invites enable row level security;
alter table public.live_shares enable row level security;

drop policy if exists "teams read" on public.teams_cloud;
create policy "teams read" on public.teams_cloud for select using (is_member(id) or owner = auth.uid());
drop policy if exists "teams create" on public.teams_cloud;
create policy "teams create" on public.teams_cloud for insert with check (owner = auth.uid());
drop policy if exists "teams update" on public.teams_cloud;
create policy "teams update" on public.teams_cloud for update using (can_edit(id));
drop policy if exists "teams delete" on public.teams_cloud;
create policy "teams delete" on public.teams_cloud for delete using (owner = auth.uid());

drop policy if exists "members read" on public.members;
create policy "members read" on public.members for select using (is_member(team_id));
drop policy if exists "members leave or remove" on public.members;
create policy "members leave or remove" on public.members for delete using (
  user_id = auth.uid() or exists (select 1 from teams_cloud t where t.id = team_id and t.owner = auth.uid()));

drop policy if exists "records read" on public.records;
create policy "records read" on public.records for select using (is_member(team_id));
drop policy if exists "records insert" on public.records;
create policy "records insert" on public.records for insert with check (can_edit(team_id));
drop policy if exists "records update" on public.records;
create policy "records update" on public.records for update using (can_edit(team_id)) with check (can_edit(team_id));

drop policy if exists "invites read" on public.invites;
create policy "invites read" on public.invites for select using (is_member(team_id));
drop policy if exists "invites create" on public.invites;
create policy "invites create" on public.invites for insert with check (can_edit(team_id));
drop policy if exists "invites delete" on public.invites;
create policy "invites delete" on public.invites for delete using (can_edit(team_id));

drop policy if exists "shares read" on public.live_shares;
create policy "shares read" on public.live_shares for select using (is_member(team_id));
drop policy if exists "shares create" on public.live_shares;
create policy "shares create" on public.live_shares for insert with check (can_edit(team_id));
drop policy if exists "shares delete" on public.live_shares;
create policy "shares delete" on public.live_shares for delete using (can_edit(team_id));

-- join a team with an invite code
-- ---------- guessing share codes (version 28) ----------
-- Share codes are short so families can type them. To stop anyone trying codes until one works, each network may try
-- 20 different wrong codes in 10 minutes, then has to wait. Only a one-way hash of the network address is kept, for an hour.
create table if not exists public.code_misses (k text not null, code text not null, at timestamptz not null default now());
create index if not exists code_misses_k on public.code_misses (k, at);
alter table public.code_misses enable row level security;  -- no policies: only the functions below touch it
create or replace function public.code_key() returns text
language plpgsql stable security definer set search_path = public as $$
declare h jsonb; ip text;
begin
  begin h := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then h := null; end;
  ip := coalesce(h->>'cf-connecting-ip', nullif(trim(split_part(h->>'x-forwarded-for', ',', 1)), ''), h->>'x-real-ip', auth.uid()::text, 'local');
  return md5('floorcall-codes:' || ip);
end $$;
create or replace function public.code_gate() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if (select count(distinct code) from code_misses where k = code_key() and at > now() - interval '10 minutes') >= 20 then
    raise exception 'Too many codes that didn''t match. Wait a few minutes, then check the code with the coach.' using errcode = 'P0429';
  end if;
end $$;
create or replace function public.code_miss(c text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  insert into code_misses (k, code) values (code_key(), md5(upper(trim(coalesce(c, '')))));
  if random() < 0.05 then delete from code_misses where at < now() - interval '1 hour'; end if;
end $$;

create or replace function public.join_team(invite text) returns text
language plpgsql security definer set search_path = public as $$
declare t text; r text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  perform code_gate();
  select team_id, role into t, r from invites where code = upper(trim(invite));
  if t is null then perform code_miss(invite); return null; end if;  -- the app says the code doesn't match
  insert into members (team_id, user_id, role, email)
  values (t, auth.uid(), r, (select email from auth.users where id = auth.uid()))
  on conflict (team_id, user_id) do nothing;
  return t;
end $$;
grant execute on function public.join_team(text) to authenticated;

-- public live view for parents: one match, the roster's names and numbers, nothing else
-- ---------- what public pages may show ----------
-- Plays only: film tags (TAG events) carry coaches' private notes, so they never leave the team.
create or replace function public.public_events(ev jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(coalesce(ev, '[]'::jsonb)) e where e->>'t' is distinct from 'TAG'
$$;
-- A picture link a public page may show: https only (pictures still embedded in a record stay private and heavy).
create or replace function public.public_url(u text) returns text
language sql immutable as $$ select case when u ~ '^https://' then left(u, 600) end $$;
-- A player on a public page: first name and last initial, or only the number when the family asked to keep them off public pages.
-- Photos only for players the family didn't keep off public pages, and only uploaded ones (never pictures embedded in the record).
create or replace function public.public_player(d jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', d->>'id', 'num', d->>'num', 'pos', d->>'pos',
    'first', case when coalesce((d->>'hidePublic')::boolean, false) then '' else coalesce(d->>'first', '') end,
    'last', case when coalesce((d->>'hidePublic')::boolean, false) then '' else left(coalesce(d->>'last', ''), 1) end,
    'photo', case when coalesce((d->>'hidePublic')::boolean, false) then null else public_url(d->>'photo') end)
$$;

create or replace function public.watch(share text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s live_shares; out jsonb;
begin
  perform code_gate();
  select * into s from live_shares where code = upper(trim(share));
  if s.code is null then perform code_miss(share); return null; end if;
  select jsonb_build_object(
    'team', (select jsonb_build_object('name', data->>'name', 'color', data->>'color', 'level', data->>'level', 'logo', public_url(data->>'logo')) from records where store = 'teams' and id = s.team_id and not deleted),
    -- only what the gamecast shows: never the coach's match notes, film link or scouting
    'match', (select jsonb_build_object('id', data->>'id', 'opp', data->>'opp', 'date', data->>'date', 'event', data->>'event', 'status', data->>'status', 'kind', data->>'kind',
                                        'bestOf', data->'bestOf', 'setTo', data->'setTo', 'cap', data->'cap', 'scrim', data->'scrim', 'oppLogo', public_url(data->>'oppLogo'), 'oppRoster', data->'oppRoster')
              from records where store = 'matches' and id = s.match_id and not deleted),
    'logs', coalesce((select jsonb_agg(public_events(data->'events')) from records where store = 'logs' and team_id = s.team_id and data->>'matchId' = s.match_id and not deleted), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(public_player(data)) from records where store = 'players' and team_id = s.team_id and not deleted), '[]'::jsonb),
    'at', now()
  ) into out;
  return out;
end $$;
grant execute on function public.watch(text) to anon, authenticated;

-- ---------- season hub: a public, read-only page for players and parents ----------
create table if not exists public.season_shares (
  code text primary key,
  team_id text not null references public.teams_cloud(id) on delete cascade,
  season_id text not null,
  created_at timestamptz not null default now()
);
alter table public.season_shares enable row level security;
drop policy if exists "season shares read" on public.season_shares;
create policy "season shares read" on public.season_shares for select using (is_member(team_id));
drop policy if exists "season shares create" on public.season_shares;
create policy "season shares create" on public.season_shares for insert with check (can_edit(team_id));
drop policy if exists "season shares delete" on public.season_shares;
create policy "season shares delete" on public.season_shares for delete using (can_edit(team_id));

-- everything the season hub shows: results, schedule, every match's plays, roster with last initials only
create or replace function public.season_view(share text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s season_shares; out jsonb;
begin
  perform code_gate();
  select * into s from season_shares where code = upper(trim(share));
  if s.code is null then perform code_miss(share); return null; end if;
  select jsonb_build_object(
    'team', (select jsonb_build_object('name', data->>'name', 'level', data->>'level', 'color', data->>'color', 'logo', public_url(data->>'logo'), 'schedule', coalesce(data->'schedule', '[]'::jsonb), 'tournaments', coalesce(data->'tournaments', '[]'::jsonb),
                                       'waitRule', data->'settings'->'waitRule') from records where store = 'teams' and id = s.team_id and not deleted),  -- v40: the team's 24/48-hour rule
    'season', (select data->>'name' from records where store = 'seasons' and id = s.season_id and not deleted),
    'matches', coalesce((select jsonb_agg(jsonb_build_object('id', data->>'id', 'opp', data->>'opp', 'date', data->>'date', 'bestOf', data->'bestOf', 'setTo', data->'setTo', 'cap', data->'cap', 'status', data->>'status', 'event', data->>'event', 'site', data->>'site', 'imported', case when data ? 'imported' then jsonb_build_object('season', data->'imported'->'season') end, 'tournamentId', data->>'tournamentId', 'oppLogo', public_url(data->>'oppLogo'), 'oppRoster', data->'oppRoster'))
                         from records where store = 'matches' and team_id = s.team_id and data->>'seasonId' = s.season_id and data->>'kind' = 'match' and not deleted), '[]'::jsonb),
    'logs', coalesce((select jsonb_agg(jsonb_build_object('matchId', l.data->>'matchId', 'events', public_events(l.data->'events')))
                      from records l where l.store = 'logs' and l.team_id = s.team_id and not l.deleted
                      and exists (select 1 from records m where m.store = 'matches' and m.id = l.data->>'matchId' and m.data->>'seasonId' = s.season_id and m.data->>'kind' = 'match' and not m.deleted)), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(public_player(data))
                         from records where store = 'players' and team_id = s.team_id and not deleted and coalesce((data->>'active')::boolean, true)), '[]'::jsonb),
    -- gamecast links the coach shared for this team's matches, so the season page can send families to the live game
    'live', coalesce((select jsonb_agg(jsonb_build_object('matchId', match_id, 'code', code)) from live_shares where team_id = s.team_id), '[]'::jsonb),
    -- v46: schedule changes the tourney function found at AES or SportWrench (public schedule facts), so families
    -- see a court move even when no coach has the app open
    'scheduleChanges', case when to_regclass('public.tourney_watch') is null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('tournamentId', w.tournament_id, 'changes', (select coalesce(jsonb_agg(c), '[]'::jsonb) from (select c from jsonb_array_elements(w.changes) c limit 12) x), 'checked', w.checked_at))
                         from tourney_watch w where w.team_id = s.team_id and w.until >= current_date - 1), '[]'::jsonb) end,
    -- upcoming practices: date, start time and title only (the drills stay with the coaches)
    'practices', coalesce((select jsonb_agg(jsonb_build_object('id', data->>'id', 'date', data->>'date', 'start', data->>'start', 'title', left(coalesce(data->>'title', ''), 80),
                             -- the blocks too when the coach chose to show the plan: names and minutes only
                             'plan', case when data->>'share' = 'true' then (select jsonb_agg(jsonb_build_object('title', left(coalesce(b->>'title', ''), 60), 'minutes', b->'minutes')) from jsonb_array_elements(coalesce(data->'blocks', '[]'::jsonb)) b) end) order by data->>'date', data->>'start')
                           from records where store = 'plans' and team_id = s.team_id and not deleted and coalesce(data->>'status', '') <> 'done' and data->>'date' >= to_char(now() at time zone 'America/Los_Angeles' - interval '1 day', 'YYYY-MM-DD')), '[]'::jsonb),
    'at', now()
  ) into out;
  return out;
end $$;
grant execute on function public.season_view(text) to anon, authenticated;

-- ---------- AI usage: a daily counter per coach, used by the "ai" edge function ----------
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default current_date,
  n int not null default 0,
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;
drop policy if exists "ai usage read own" on public.ai_usage;
create policy "ai usage read own" on public.ai_usage for select using (user_id = auth.uid());
-- called only by the edge function with the service role
create or replace function public.ai_bump(uid uuid) returns int
language sql security definer set search_path = public as $$
  insert into ai_usage (user_id, day, n) values (uid, current_date, 1)
  on conflict (user_id, day) do update set n = ai_usage.n + 1
  returning n;
$$;
revoke execute on function public.ai_bump(uuid) from public, anon, authenticated;

-- ---------- recruiting profile links: a snapshot page a coach shares with college coaches ----------
create table if not exists public.recruit_shares (
  code text primary key,
  team_id text not null references public.teams_cloud(id) on delete cascade,
  player_id text not null,
  html text not null,
  updated_at timestamptz not null default now(),
  unique (team_id, player_id)
);
alter table public.recruit_shares enable row level security;
drop policy if exists "recruit read" on public.recruit_shares;
create policy "recruit read" on public.recruit_shares for select using (is_member(team_id));
drop policy if exists "recruit create" on public.recruit_shares;
create policy "recruit create" on public.recruit_shares for insert with check (can_edit(team_id));
drop policy if exists "recruit update" on public.recruit_shares;
create policy "recruit update" on public.recruit_shares for update using (can_edit(team_id));
drop policy if exists "recruit delete" on public.recruit_shares;
create policy "recruit delete" on public.recruit_shares for delete using (can_edit(team_id));
-- the profile as data (stats, game log, highlight clips) for FloorCall Recruit; html stays as the printable sheet
alter table public.recruit_shares add column if not exists data jsonb;
create or replace function public.recruit_view(share text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare out jsonb;
begin
  perform code_gate();
  select jsonb_build_object('html', html, 'data', data, 'updated_at', updated_at) into out from recruit_shares where code = upper(trim(share));
  if out is null then perform code_miss(share); end if;
  return out;
end $$;
grant execute on function public.recruit_view(text) to anon, authenticated;
-- how often a profile is opened, so the family and coach know when colleges are looking (the page counts once per visit)
alter table public.recruit_shares add column if not exists views int not null default 0;
alter table public.recruit_shares add column if not exists last_viewed timestamptz;
create or replace function public.recruit_seen(share text) returns void
language sql volatile security definer set search_path = public as $$
  update recruit_shares set views = views + 1, last_viewed = now() where code = upper(trim(share));
$$;
grant execute on function public.recruit_seen(text) to anon, authenticated;

-- ---------- team recruiting board: one link listing every player whose family agreed to share a profile ----------
create table if not exists public.recruit_boards (
  code text primary key,
  team_id text not null unique references public.teams_cloud(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.recruit_boards enable row level security;
drop policy if exists "boards read" on public.recruit_boards;
create policy "boards read" on public.recruit_boards for select using (is_member(team_id));
drop policy if exists "boards create" on public.recruit_boards;
create policy "boards create" on public.recruit_boards for insert with check (can_edit(team_id));
drop policy if exists "boards delete" on public.recruit_boards;
create policy "boards delete" on public.recruit_boards for delete using (can_edit(team_id));
-- only players who already have a shared profile (which needs the family's consent) appear
create or replace function public.recruit_board(share text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare b recruit_boards; out jsonb;
begin
  perform code_gate();
  select * into b from recruit_boards where code = upper(trim(share));
  if b.code is null then perform code_miss(share); return null; end if;
  select jsonb_build_object(
    'team', (select jsonb_build_object('name', data->>'name', 'level', data->>'level') from records where store = 'teams' and id = b.team_id and not deleted),
    'players', coalesce((select jsonb_agg(jsonb_build_object('code', r.code, 'updated_at', r.updated_at, 'player', r.data->'player', 'profile', jsonb_build_object('club', r.data->'profile'->'club', 'video', r.data->'profile'->'video'), 'season', r.data->'season', 'clips', jsonb_array_length(coalesce(r.data->'clips', '[]'::jsonb))))
                         from recruit_shares r where r.team_id = b.team_id and r.data is not null), '[]'::jsonb)
  ) into out;
  return out;
end $$;
grant execute on function public.recruit_board(text) to anon, authenticated;

-- ---------- schema version: the app's Settings → Setup check compares this with what it expects ----------
-- ---------- match notifications for families (FloorCall Live), used only by the "notify" edge function ----------
create table if not exists public.push_subs (
  endpoint text primary key,
  team_id text not null references public.teams_cloud(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  starts boolean not null default true,
  finals boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.push_subs add column if not exists player text;  -- a player the family follows: their line goes on top of the final
alter table public.push_subs enable row level security; -- no policies: only the notify function (service role) touches it
create table if not exists public.push_sent (
  match_id text not null,
  kind text not null check (kind in ('start', 'final')),
  team_id text not null references public.teams_cloud(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (match_id, kind)
);
alter table public.push_sent enable row level security;

-- ---------- pictures: player photos and team logos (Supabase Storage, public bucket "media") ----------
-- Files live at media/<team id>/...; anyone can view them (they appear on public pages), only a team's coaches can add or change them.
-- Skipped where Storage isn't installed (plain Postgres in the tests).
do $do$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('media', 'media', true, 400000, array['image/jpeg', 'image/png', 'image/webp'])
      on conflict (id) do update set public = true, file_size_limit = 400000, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
    -- uploads replace a file at the same path (upsert), which Storage only allows with read access too
    drop policy if exists "media read" on storage.objects;
    create policy "media read" on storage.objects for select using (bucket_id = 'media');
    drop policy if exists "media add" on storage.objects;
    create policy "media add" on storage.objects for insert to authenticated with check (bucket_id = 'media' and public.can_edit((storage.foldername(name))[1]));
    drop policy if exists "media change" on storage.objects;
    create policy "media change" on storage.objects for update to authenticated using (bucket_id = 'media' and public.can_edit((storage.foldername(name))[1]));
    drop policy if exists "media remove" on storage.objects;
    create policy "media remove" on storage.objects for delete to authenticated using (bucket_id = 'media' and public.can_edit((storage.foldername(name))[1]));
    -- film sessions (version 16): short clips a coach shares with the team, at film/<team id>/<session>/<n>.webm
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('film', 'film', true, 20000000, array['video/webm', 'video/mp4'])
      on conflict (id) do update set public = true, file_size_limit = 20000000, allowed_mime_types = array['video/webm', 'video/mp4'];
    drop policy if exists "film read" on storage.objects;
    create policy "film read" on storage.objects for select using (bucket_id = 'film');
    drop policy if exists "film add" on storage.objects;
    create policy "film add" on storage.objects for insert to authenticated with check (bucket_id = 'film' and public.can_edit((storage.foldername(name))[1]));
    drop policy if exists "film change" on storage.objects;
    create policy "film change" on storage.objects for update to authenticated using (bucket_id = 'film' and public.can_edit((storage.foldername(name))[1]));
    drop policy if exists "film remove" on storage.objects;
    create policy "film remove" on storage.objects for delete to authenticated using (bucket_id = 'film' and public.can_edit((storage.foldername(name))[1]));
  end if;
end $do$;

-- ---------- admin console (the people who run FloorCall) ----------
-- Add yourself once, in the SQL Editor:  insert into public.admins select id from auth.users where email = 'you@example.com';
create table if not exists public.admins (user_id uuid primary key references auth.users(id) on delete cascade, added_at timestamptz not null default now());
alter table public.admins enable row level security;   -- no policies: only these functions read it
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$ select exists (select 1 from admins where user_id = auth.uid()) $$;
grant execute on function public.is_admin() to authenticated;

-- Crash reports from the app: the error, version and screen only (never team data). Anyone can send one; only admins read them.
create table if not exists public.app_errors (
  id bigserial primary key, at timestamptz not null default now(), uid uuid default auth.uid(),
  version text, message text not null, stack text, page text, agent text
);
alter table public.app_errors enable row level security;
drop policy if exists "errors send" on public.app_errors;
create policy "errors send" on public.app_errors for insert to anon, authenticated
  with check (length(message) <= 300 and length(coalesce(stack, '')) <= 2000 and length(coalesce(page, '')) <= 80 and length(coalesce(agent, '')) <= 200 and length(coalesce(version, '')) <= 20);
grant insert on public.app_errors to anon, authenticated;
grant usage on sequence public.app_errors_id_seq to anon, authenticated;
create index if not exists app_errors_at on public.app_errors (at);

-- How FloorCall is doing: accounts, teams, matches, what's live now, and the most active teams.
create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare out jsonb;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select jsonb_build_object(
    'users', (select count(*) from auth.users),
    'users7', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'teams', (select count(*) from teams_cloud),
    'activeTeams7', (select count(distinct team_id) from records where updated_at > now() - interval '7 days'),
    'matches', (select count(*) from records where store = 'matches' and not deleted and data->>'kind' = 'match'),
    'matches7', (select count(*) from records where store = 'matches' and not deleted and data->>'kind' = 'match' and updated_at > now() - interval '7 days'),
    'liveNow', (select count(*) from records where store = 'matches' and not deleted and data->>'status' = 'live' and updated_at > now() - interval '3 hours'),
    'teamPages', (select count(*) from season_shares), 'gamecasts', (select count(*) from live_shares), 'recruitProfiles', (select count(*) from recruit_shares),
    'notifyPhones', (select count(*) from push_subs),
    'errors', coalesce((select jsonb_agg(e order by e->>'last' desc) from (
      select jsonb_build_object('message', message, 'count', count(*), 'users', count(distinct uid), 'last', max(at), 'version', max(version), 'page', max(page), 'stack', max(stack)) e
      from app_errors where at > now() - interval '14 days' group by message order by max(at) desc limit 20) q), '[]'::jsonb),
    'recentUsers', coalesce((select jsonb_agg(jsonb_build_object('email', email, 'at', created_at) order by created_at desc) from (select email, created_at from auth.users order by created_at desc limit 12) u), '[]'::jsonb),
    'teamsList', coalesce((select jsonb_agg(x order by x->>'last' desc) from (
      select jsonb_build_object('id', t.id, 'name', t.name, 'members', (select count(*) from members m where m.team_id = t.id),
        'matches', (select count(*) from records r where r.team_id = t.id and r.store = 'matches' and not r.deleted and r.data->>'kind' = 'match'),
        'last', (select max(updated_at) from records r where r.team_id = t.id), 'created', t.created_at) x
      from teams_cloud t order by (select max(updated_at) from records r where r.team_id = t.id) desc nulls last limit 25) q), '[]'::jsonb),
    'at', now()) into out;
  return out;
end $$;
grant execute on function public.admin_overview() to authenticated;

-- Pictures teams uploaded, newest first, so an admin can take down anything that isn't appropriate.
create or replace function public.admin_pictures(lim int default 60) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if not exists (select 1 from pg_namespace where nspname = 'storage') then return '[]'::jsonb; end if;
  execute $q$ select coalesce(jsonb_agg(jsonb_build_object('path', o.name, 'at', o.created_at, 'team', (select name from public.teams_cloud t where t.id = (storage.foldername(o.name))[1])) order by o.created_at desc), '[]'::jsonb)
             from (select name, created_at from storage.objects where bucket_id = 'media' order by created_at desc limit $1) o $q$ into out using least(greatest(lim, 1), 200);
  return out;
end $$;
grant execute on function public.admin_pictures(int) to authenticated;

-- Take a picture down everywhere: the file, and every player, team, opponent or match that shows it.
create or replace function public.admin_remove_picture(path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if path is null or path = '' or path like '%..%' then raise exception 'Bad path'; end if;
  if exists (select 1 from pg_namespace where nspname = 'storage') then execute 'delete from storage.objects where bucket_id = ''media'' and name = $1' using path; end if;
  update records set data = data - 'photo', u = (extract(epoch from now()) * 1000)::bigint, updated_at = now() where store = 'players' and data->>'photo' like '%/media/' || path || '%';
  update records set data = data - 'logo', u = (extract(epoch from now()) * 1000)::bigint, updated_at = now() where store in ('teams', 'opponents') and data->>'logo' like '%/media/' || path || '%';
  update records set data = data - 'oppLogo', u = (extract(epoch from now()) * 1000)::bigint, updated_at = now() where store = 'matches' and data->>'oppLogo' like '%/media/' || path || '%';
end $$;
grant execute on function public.admin_remove_picture(text) to authenticated;

-- ---------- college coach search (FloorCall Recruit) ----------
-- A profile appears in search only when its team lists it (on top of the family's consent to share it), and only
-- college staff an admin approved (school .edu email) can search. Search returns summaries; the profile link has the rest.
alter table public.recruit_shares add column if not exists listed boolean not null default false;
create table if not exists public.college_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null, name text not null, school text not null, title text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  requested_at timestamptz not null default now(), decided_at timestamptz
);
alter table public.college_staff enable row level security;
drop policy if exists "staff own row" on public.college_staff;
create policy "staff own row" on public.college_staff for select using (user_id = auth.uid());

create or replace function public.college_request(name text, school text, title text default null) returns text
language plpgsql security definer set search_path = public, auth as $$
declare em text;
begin
  select email into em from auth.users where id = auth.uid();
  if em is null then raise exception 'Sign in first.'; end if;
  if em !~* '\.edu$' then raise exception 'Use your school email (ending in .edu) so we can confirm you coach at a college.'; end if;
  if length(trim(coalesce(name, ''))) < 2 or length(trim(coalesce(school, ''))) < 2 then raise exception 'Add your name and school.'; end if;
  insert into college_staff (user_id, email, name, school, title) values (auth.uid(), em, left(trim(name), 80), left(trim(school), 120), left(trim(coalesce(title, '')), 80))
    on conflict (user_id) do update set name = excluded.name, school = excluded.school, title = excluded.title
    where college_staff.status <> 'approved';
  return (select status from college_staff where user_id = auth.uid());
end $$;
grant execute on function public.college_request(text, text, text) to authenticated;

create or replace function public.college_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('status', status, 'name', name, 'school', school) from college_staff where user_id = auth.uid()), '{"status":"none"}'::jsonb)
$$;
grant execute on function public.college_status() to authenticated;

-- f: { grad: [2027, 2028], pos: ["OH", "S"], q: "text", region: "California", min: { kps, hitting, dps, passAvg, aps, bps, acesPs } }
create or replace function public.recruit_search(f jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if not exists (select 1 from college_staff where user_id = auth.uid() and status = 'approved') then raise exception 'College staff only'; end if;
  select coalesce(jsonb_agg(x order by (x->>'updated') desc), '[]'::jsonb) into out from (
    select jsonb_build_object('code', r.code, 'updated', r.updated_at,
      'player', r.data->'player', 'team', r.data->'team', 'ranks', coalesce(r.data->'ranks', '[]'::jsonb), 'clips', jsonb_array_length(coalesce(r.data->'clips', '[]'::jsonb)),
      'season', (select jsonb_object_agg(k, r.data->'season'->k) from unnest(array['matches', 'sets', 'kps', 'hitting', 'TA', 'dps', 'passAvg', 'R', 'aps', 'bps', 'acesPs', 'serveIn']) k)) x
    from recruit_shares r
    where r.listed and r.data is not null
      and (not (f ? 'grad') or jsonb_array_length(f->'grad') = 0 or (r.data->'player'->'grad') in (select jsonb_array_elements(f->'grad')))
      and (not (f ? 'pos') or jsonb_array_length(f->'pos') = 0 or exists (select 1 from jsonb_array_elements_text(f->'pos') p where (r.data->'player'->>'pos') ilike '%' || p || '%'))
      and (coalesce(f->>'q', '') = '' or (r.data->'player'->>'first') || ' ' || (r.data->'player'->>'last') || ' ' || coalesce(r.data->'team'->>'name', '') || ' ' || coalesce(r.data->'profile'->>'club', '') ilike '%' || (f->>'q') || '%')
      and (coalesce(f->>'region', '') = '' or coalesce(r.data->'team'->>'region', '') ilike f->>'region')
      and not exists (select 1 from jsonb_each(coalesce(f->'min', '{}'::jsonb)) m
        where jsonb_typeof(m.value) = 'number' and coalesce(case when jsonb_typeof(r.data->'season'->m.key) = 'number' then (r.data->'season'->>m.key)::numeric end, -1e9) < (m.value #>> '{}')::numeric)
    order by r.updated_at desc limit 200) q;
  return out;
end $$;
grant execute on function public.recruit_search(jsonb) to authenticated;

create or replace function public.admin_college_staff() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', user_id, 'email', email, 'name', name, 'school', school, 'title', title, 'status', status, 'at', requested_at) order by (status = 'pending') desc, requested_at desc) from college_staff), '[]'::jsonb);
end $$;
grant execute on function public.admin_college_staff() to authenticated;
create or replace function public.admin_decide_college(uid uuid, approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update college_staff set status = case when approve then 'approved' else 'denied' end, decided_at = now() where user_id = uid;
end $$;
grant execute on function public.admin_decide_college(uuid, boolean) to authenticated;

-- ---------- accounts (version 16) ----------
-- Everyone has an account now: coaches, athletes, families and fans. Name, who they are ("coach", "athlete", "parent",
-- "fan") and whether they want FloorCall news by email are kept in auth.users.raw_user_meta_data (set at sign-up,
-- changed in Account). Notifications are kept with the account that turned them on.
alter table public.push_subs add column if not exists user_id uuid;
-- Admins: everyone who said yes to news emails (for product updates; every email must have an unsubscribe link).
create or replace function public.admin_email_list() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('email', u.email, 'name', coalesce(u.raw_user_meta_data->>'name', ''), 'kind', coalesce(u.raw_user_meta_data->>'kind', ''), 'joined', u.created_at) order by u.created_at desc)
    from auth.users u where coalesce(u.raw_user_meta_data->>'email_ok', '') = 'true'), '[]'::jsonb);
end $$;
create or replace function public.admin_accounts() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'byKind', coalesce((select jsonb_object_agg(k, n) from (select coalesce(nullif(raw_user_meta_data->>'kind', ''), 'coach') k, count(*) n from auth.users group by 1) q), '{}'::jsonb),
    'emailOk', (select count(*) from auth.users where coalesce(raw_user_meta_data->>'email_ok', '') = 'true'));
end $$;
revoke all on function public.admin_email_list() from public, anon;
revoke all on function public.admin_accounts() from public, anon;
grant execute on function public.admin_email_list() to authenticated;
grant execute on function public.admin_accounts() to authenticated;

-- ---------- film sessions (version 16) ----------
-- A coach's film session from Film Room: clips (small videos in Storage at media/<team>/film/<session>/), each with the
-- coach's note and drawing. Players and families open it on FloorCall Live by its code, signed in; the coach sees who watched.
create table if not exists public.film_sessions (
  code text primary key,
  team_id text not null references public.teams_cloud(id) on delete cascade,
  session_id text not null,
  data jsonb not null,
  created_by uuid,
  updated_at timestamptz not null default now(),
  unique (team_id, session_id)
);
alter table public.film_sessions enable row level security; -- through the functions below only
create table if not exists public.film_views (
  code text not null references public.film_sessions(code) on delete cascade,
  user_id uuid not null,
  watched int[] not null default '{}',
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (code, user_id)
);
alter table public.film_views enable row level security;

create or replace function public.film_share(t text, sid text, d jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if auth.uid() is null or not can_edit(t) then raise exception 'Only the team''s coaches can share film'; end if;
  if length(d::text) > 200000 then raise exception 'That session is too big'; end if;
  select code into c from film_sessions where team_id = t and session_id = sid;
  if c is null then
    c := upper(substr(md5(random()::text || clock_timestamp()::text || sid), 1, 8));
    insert into film_sessions (code, team_id, session_id, data, created_by) values (c, t, sid, d, auth.uid());
  else
    update film_sessions set data = d, updated_at = now() where code = c;
  end if;
  return c;
end $$;
create or replace function public.film_open(c text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb; w int[];
begin
  if auth.uid() is null then raise exception 'Sign in to watch'; end if;
  perform code_gate();
  select data into d from film_sessions where code = upper(c);
  if d is null then perform code_miss(c); return null; end if;
  insert into film_views (code, user_id) values (upper(c), auth.uid()) on conflict (code, user_id) do update set last_at = now() returning watched into w;
  return d || jsonb_build_object('watched', to_jsonb(coalesce(w, '{}')));
end $$;
create or replace function public.film_watched(c text, n int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in to watch'; end if;
  update film_views set watched = (select array_agg(distinct x order by x) from unnest(watched || n) x), last_at = now() where code = upper(c) and user_id = auth.uid();
end $$;
create or replace function public.film_viewers(c text) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare t text;
begin
  select team_id into t from film_sessions where code = upper(c);
  if t is null or not can_edit(t) then raise exception 'Only the team''s coaches can see who watched'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(nullif(u.raw_user_meta_data->>'name', ''), split_part(u.email, '@', 1)), 'watched', cardinality(v.watched), 'last', v.last_at) order by v.last_at desc)
    from film_views v join auth.users u on u.id = v.user_id where v.code = upper(c)), '[]'::jsonb);
end $$;
create or replace function public.film_unshare(c text) returns void
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  select team_id into t from film_sessions where code = upper(c);
  if t is null or not can_edit(t) then raise exception 'Only the team''s coaches can take film down'; end if;
  delete from film_sessions where code = upper(c);
end $$;
revoke all on function public.film_share(text, text, jsonb), public.film_open(text), public.film_watched(text, int), public.film_viewers(text), public.film_unshare(text) from public, anon;
grant execute on function public.film_share(text, text, jsonb), public.film_open(text), public.film_watched(text, int), public.film_viewers(text), public.film_unshare(text) to authenticated;

-- ---------- Team announcements: coaches post, signed-in followers read (one way; no replies or direct messages) ----------
create table if not exists public.team_posts (
  id uuid primary key default gen_random_uuid(),
  team_id text not null references public.teams_cloud(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  author uuid,
  author_name text,
  pinned boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists team_posts_team on public.team_posts (team_id, created_at desc);
alter table public.team_posts enable row level security; -- through the functions below only
create table if not exists public.team_post_reads (
  post_id uuid not null references public.team_posts(id) on delete cascade,
  user_id uuid not null,
  read_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.team_post_reads enable row level security;
alter table public.push_sent drop constraint if exists push_sent_kind_check;
alter table public.push_sent add constraint push_sent_kind_check check (kind in ('start', 'final', 'post', 'set', 'note', 'duty'));
-- version 46: a live score that updates on the lock screen after every set (one notification, replaced each time)
alter table public.push_subs add column if not exists sets boolean not null default false;

create or replace function public.post_send(t text, b text, pin boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.team_posts; nm text;
begin
  if auth.uid() is null or not can_edit(t) then raise exception 'Only the team''s coaches can post announcements'; end if;
  if char_length(btrim(coalesce(b, ''))) = 0 then raise exception 'Write a message first'; end if;
  if (select count(*) from team_posts where team_id = t and created_at > now() - interval '1 day') >= 30 then raise exception 'That''s a lot of announcements for one day. Try again tomorrow.'; end if;
  select coalesce(nullif(raw_user_meta_data->>'name', ''), 'Coach') into nm from auth.users where id = auth.uid();
  insert into team_posts (team_id, body, author, author_name, pinned) values (t, left(btrim(b), 2000), auth.uid(), left(nm, 60), coalesce(pin, false)) returning * into r;
  return jsonb_build_object('id', r.id, 'body', r.body, 'by', r.author_name, 'pinned', r.pinned, 'at', r.created_at, 'reads', 0);
end $$;

create or replace function public.post_update(pid uuid, pin boolean default null, del boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  select team_id into t from team_posts where id = pid;
  if t is null or auth.uid() is null or not can_edit(t) then raise exception 'Only the team''s coaches can change announcements'; end if;
  if del then delete from team_posts where id = pid; elsif pin is not null then update team_posts set pinned = pin where id = pid; end if;
end $$;

-- the coach app: this team's announcements with how many followers have read each
create or replace function public.posts_for_team(t text) returns jsonb
language sql security definer set search_path = public stable as $$
  select case when auth.uid() is not null and is_member(t) then coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'body', p.body, 'by', p.author_name, 'pinned', p.pinned, 'at', p.created_at,
      'reads', (select count(*) from team_post_reads r where r.post_id = p.id)) order by p.pinned desc, p.created_at desc)
    from (select * from team_posts where team_id = t order by created_at desc limit 50) p), '[]'::jsonb) end
$$;

-- FloorCall Live: a signed-in follower reads the team's announcements by its team page code (and they count as read)
create or replace function public.posts_by_code(c text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t text; out jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to read team announcements'; end if;
  select team_id into t from season_shares where code = upper(c);
  if t is null then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'body', p.body, 'by', p.author_name, 'pinned', p.pinned, 'at', p.created_at,
    'new', not exists (select 1 from team_post_reads r where r.post_id = p.id and r.user_id = auth.uid())) order by p.pinned desc, p.created_at desc), '[]'::jsonb)
    into out from (select * from team_posts where team_id = t order by created_at desc limit 30) p;
  insert into team_post_reads (post_id, user_id) select p.id, auth.uid() from team_posts p where p.team_id = t on conflict do nothing;
  return out;
end $$;
revoke all on function public.post_send(text, text, boolean), public.post_update(uuid, boolean, boolean), public.posts_for_team(text), public.posts_by_code(text) from public, anon;
grant execute on function public.post_send(text, text, boolean), public.post_update(uuid, boolean, boolean), public.posts_for_team(text), public.posts_by_code(text) to authenticated;

-- ---------- Availability: followers tell the coaches whether they can make each scheduled match ----------
-- Names are for the team's coaches only; everyone else sees counts and their own answer.
create table if not exists public.team_rsvps (
  team_id text not null references public.teams_cloud(id) on delete cascade,
  item_id text not null check (char_length(item_id) between 1 and 60),
  user_id uuid not null,
  name text not null,
  status text not null check (status in ('yes', 'no', 'maybe')),
  updated_at timestamptz not null default now(),
  primary key (team_id, item_id, user_id)
);
alter table public.team_rsvps enable row level security; -- through the functions below only

create or replace function public.rsvp_set(c text, item text, s text) returns void
language plpgsql security definer set search_path = public as $$
declare t text; nm text;
begin
  if auth.uid() is null then raise exception 'Sign in to answer'; end if;
  select team_id into t from season_shares where code = upper(c);
  if t is null then raise exception 'That team page isn''t shared anymore'; end if;
  if coalesce(s, '') = '' then delete from team_rsvps where team_id = t and item_id = item and user_id = auth.uid(); return; end if;
  if s not in ('yes', 'no', 'maybe') then raise exception 'Choose going, can''t go or maybe'; end if;
  if (select count(*) from team_rsvps where team_id = t and user_id = auth.uid()) >= 300 then raise exception 'Too many answers on this team'; end if;
  select coalesce(nullif(raw_user_meta_data->>'name', ''), 'A follower') into nm from auth.users where id = auth.uid();
  insert into team_rsvps (team_id, item_id, user_id, name, status) values (t, left(item, 60), auth.uid(), left(nm, 60), s)
    on conflict (team_id, item_id, user_id) do update set status = excluded.status, name = excluded.name, updated_at = now();
end $$;

-- FloorCall Live: counts for each scheduled match and the signed-in person's own answer (no names)
create or replace function public.rsvps_by_code(c text) returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare t text;
begin
  if auth.uid() is null then raise exception 'Sign in to answer'; end if;
  select team_id into t from season_shares where code = upper(c);
  if t is null then return null; end if;
  return coalesce((select jsonb_object_agg(item_id, jsonb_build_object('yes', y, 'no', n, 'maybe', mb, 'mine', mine)) from (
    select item_id, count(*) filter (where status = 'yes') y, count(*) filter (where status = 'no') n, count(*) filter (where status = 'maybe') mb,
      max(status) filter (where user_id = auth.uid()) mine from team_rsvps where team_id = t group by item_id) x), '{}'::jsonb);
end $$;

-- the coach app: who answered what, for the team's coaches and staff
create or replace function public.rsvps_for_team(t text) returns jsonb
language sql security definer set search_path = public stable as $$
  select case when auth.uid() is not null and is_member(t) then coalesce((
    select jsonb_agg(jsonb_build_object('item', item_id, 'name', name, 'status', status, 'at', updated_at) order by item_id, status desc, name)
    from team_rsvps where team_id = t), '[]'::jsonb) end
$$;
revoke all on function public.rsvp_set(text, text, text), public.rsvps_by_code(text), public.rsvps_for_team(text) from public, anon;
grant execute on function public.rsvp_set(text, text, text), public.rsvps_by_code(text), public.rsvps_for_team(text) to authenticated;

-- ---------- College interest: approved college staff write to a listed player's coaches (never to the player) ----------
create table if not exists public.college_interest (
  id uuid primary key default gen_random_uuid(),
  team_id text not null references public.teams_cloud(id) on delete cascade,
  code text not null,
  player text,
  from_user uuid not null,
  from_name text, school text, title text, email text,
  body text not null check (char_length(body) between 1 and 1500),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists college_interest_team on public.college_interest (team_id, created_at desc);
alter table public.college_interest enable row level security; -- through the functions below only

create or replace function public.college_contact(c text, b text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.college_staff; r public.recruit_shares;
begin
  select * into s from college_staff where user_id = auth.uid() and status = 'approved';
  if s.user_id is null then raise exception 'College staff only'; end if;
  if char_length(btrim(coalesce(b, ''))) = 0 then raise exception 'Write a message first'; end if;
  select * into r from recruit_shares where code = upper(c) and listed;
  if r.code is null then raise exception 'That player isn''t listed anymore'; end if;
  if exists (select 1 from college_interest where from_user = auth.uid() and code = r.code and created_at > now() - interval '7 days') then raise exception 'You wrote to this player''s coaches this week. They have your message.'; end if;
  if (select count(*) from college_interest where from_user = auth.uid() and created_at > now() - interval '1 day') >= 25 then raise exception 'That''s a lot of messages for one day. Try again tomorrow.'; end if;
  insert into college_interest (team_id, code, player, from_user, from_name, school, title, email, body)
    values (r.team_id, r.code, left(btrim(coalesce(r.data->'player'->>'first', '') || ' ' || coalesce(r.data->'player'->>'last', '')), 80), auth.uid(), s.name, s.school, s.title, s.email, left(btrim(b), 1500));
end $$;

-- the coach app: messages from college staff about this team's players, for the team's coaches
create or replace function public.college_inbox(t text) returns jsonb
language sql security definer set search_path = public stable as $$
  select case when auth.uid() is not null and can_edit(t) then coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'player', player, 'code', code, 'name', from_name, 'school', school, 'title', title, 'email', email, 'body', body, 'at', created_at, 'new', read_at is null) order by created_at desc)
    from (select * from college_interest where team_id = t order by created_at desc limit 100) x), '[]'::jsonb) end
$$;
create or replace function public.college_inbox_read(t text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not can_edit(t) then return; end if;
  update college_interest set read_at = now() where team_id = t and read_at is null;
end $$;
revoke all on function public.college_contact(text, text), public.college_inbox(text), public.college_inbox_read(text) from public, anon;
grant execute on function public.college_contact(text, text), public.college_inbox(text), public.college_inbox_read(text) to authenticated;

-- ---------- FloorCall Beach: a beach match shared live by a link (anyone with the link can watch; only its owner can update it) ----------
create table if not exists public.beach_shares (
  code text primary key,
  owner uuid not null,
  data text not null check (char_length(data) between 1 and 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists beach_shares_owner on public.beach_shares (owner);
alter table public.beach_shares enable row level security; -- through the functions below only

create or replace function public.beach_publish(c text, d text) returns text
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if auth.uid() is null then raise exception 'Sign in to share a match live'; end if;
  if char_length(coalesce(d, '')) = 0 or char_length(d) > 20000 then raise exception 'That match can''t be shared'; end if;
  if coalesce(c, '') <> '' then
    update beach_shares set data = d, updated_at = now() where code = upper(c) and owner = auth.uid() returning code into k;
    if k is null then raise exception 'That link isn''t yours to update'; end if;
    return k;
  end if;
  if (select count(*) from beach_shares where owner = auth.uid()) >= 300 then raise exception 'You have a lot of shared matches. Stop sharing some old ones first.'; end if;
  k := upper(substr(md5(random()::text || clock_timestamp()::text || auth.uid()::text), 1, 7));
  insert into beach_shares (code, owner, data) values (k, auth.uid(), d);
  return k;
end $$;
create or replace function public.beach_view(c text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare out jsonb;
begin
  perform code_gate();
  select jsonb_build_object('data', data, 'updated', updated_at) into out from beach_shares where code = upper(trim(c));
  if out is null then perform code_miss(c); end if;
  return out;
end $$;
create or replace function public.beach_unshare(c text) returns void
language sql security definer set search_path = public as $$
  delete from beach_shares where code = upper(c) and owner = auth.uid()
$$;
revoke all on function public.beach_publish(text, text), public.beach_unshare(text) from public, anon;
grant execute on function public.beach_publish(text, text), public.beach_unshare(text) to authenticated;
grant execute on function public.beach_view(text) to anon, authenticated;

-- ---------- Team playbook: plays the coaches chose to share; signed-in followers study them on FloorCall Live ----------
create table if not exists public.team_plays (
  team_id text primary key references public.teams_cloud(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.team_plays enable row level security; -- through the functions below only

create or replace function public.plays_publish(t text, d jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not can_edit(t) then raise exception 'Only the team''s coaches can share plays'; end if;
  if jsonb_typeof(d) <> 'array' or length(d::text) > 100000 then raise exception 'Those plays can''t be shared'; end if;
  if jsonb_array_length(d) = 0 then delete from team_plays where team_id = t; return; end if;
  insert into team_plays (team_id, data) values (t, d) on conflict (team_id) do update set data = excluded.data, updated_at = now();
end $$;
create or replace function public.plays_by_code(c text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t text;
begin
  if auth.uid() is null then raise exception 'Sign in to see the team''s plays'; end if;
  select team_id into t from season_shares where code = upper(c);
  if t is null then return null; end if;
  return coalesce((select data from team_plays where team_id = t), '[]'::jsonb);
end $$;
revoke all on function public.plays_publish(text, jsonb), public.plays_by_code(text) from public, anon;
grant execute on function public.plays_publish(text, jsonb), public.plays_by_code(text) to authenticated;

-- v47: drawing boards and formations the coaches chose to share, read on FloorCall Live next to the plays.
-- One row per team: {"boards": {"def": [strokes], ...}, "form": {"receive": [...], "serve": [...], "base": [...], "toks": [...]}}
create table if not exists public.team_boards (
  team_id text primary key references public.teams_cloud(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.team_boards enable row level security; -- through the functions below only

create or replace function public.boards_publish(t text, d jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not can_edit(t) then raise exception 'Only the team''s coaches can share boards'; end if;
  if jsonb_typeof(d) <> 'object' or length(d::text) > 200000 then raise exception 'Those boards can''t be shared'; end if;
  if d = '{}'::jsonb then delete from team_boards where team_id = t; return; end if;
  insert into team_boards (team_id, data) values (t, d) on conflict (team_id) do update set data = excluded.data, updated_at = now();
end $$;
create or replace function public.boards_by_code(c text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t text;
begin
  if auth.uid() is null then raise exception 'Sign in to see the team''s boards'; end if;
  select team_id into t from season_shares where code = upper(c);
  if t is null then return null; end if;
  return coalesce((select data from team_boards where team_id = t), '{}'::jsonb);
end $$;
revoke all on function public.boards_publish(text, jsonb), public.boards_by_code(text) from public, anon;
grant execute on function public.boards_publish(text, jsonb), public.boards_by_code(text) to authenticated;

-- v47: requests from players and families to the coaches ("walk us through this play", "a drill for passing").
-- Fixed choices only, no free text and no replies: messages between coaches and players stay one way.
create table if not exists public.team_requests (
  id bigint generated always as identity primary key,
  team_id text not null references public.teams_cloud(id) on delete cascade,
  user_id uuid not null,
  name text not null,
  kind text not null check (kind in ('walk', 'rep', 'drill', 'board', 'form')),
  ref text not null default '' check (char_length(ref) <= 80),
  created_at timestamptz not null default now()
);
create unique index if not exists team_requests_one on public.team_requests (team_id, user_id, kind, ref);
alter table public.team_requests enable row level security; -- through the functions below only

create or replace function public.request_send(c text, kind text, ref text default '', take boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare t text; nm text;
begin
  if auth.uid() is null then raise exception 'Sign in to ask the coaches'; end if;
  select team_id into t from season_shares where code = upper(c);
  if t is null then raise exception 'That team page isn''t shared anymore'; end if;
  if kind not in ('walk', 'rep', 'drill', 'board', 'form') then raise exception 'That isn''t something you can ask for'; end if;
  if not take then delete from team_requests r where r.team_id = t and r.user_id = auth.uid() and r.kind = request_send.kind and r.ref = left(coalesce(request_send.ref, ''), 80); return; end if;
  if (select count(*) from team_requests r where r.team_id = t and r.user_id = auth.uid()) >= 12 then raise exception 'You''ve asked for a lot already. The coaches will get to them.'; end if;
  select coalesce(nullif(raw_user_meta_data->>'name', ''), 'Someone on the team') into nm from auth.users where id = auth.uid();
  insert into team_requests (team_id, user_id, name, kind, ref) values (t, auth.uid(), left(nm, 60), kind, left(coalesce(ref, ''), 80)) on conflict do nothing;
end $$;
-- FloorCall Live: what you've already asked for (so the button reads "Asked")
create or replace function public.requests_mine(c text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t text;
begin
  if auth.uid() is null then raise exception 'Sign in to ask the coaches'; end if;
  select team_id into t from season_shares where code = upper(c);
  if t is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(kind || '/' || ref) from team_requests where team_id = t and user_id = auth.uid()), '[]'::jsonb);
end $$;
-- the coach app: what players and families asked for, grouped (how many asked, and who)
create or replace function public.requests_for_team(t text) returns jsonb
language sql security definer set search_path = public stable as $$
  select case when auth.uid() is not null and can_edit(t) then coalesce((
    select jsonb_agg(jsonb_build_object('kind', kind, 'ref', ref, 'n', n, 'names', names, 'at', at) order by at desc) from (
      select kind, ref, count(*) n, jsonb_agg(name order by created_at) names, max(created_at) at from team_requests where team_id = t group by kind, ref) x), '[]'::jsonb) end
$$;
create or replace function public.request_done(t text, kind text, ref text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not can_edit(t) then raise exception 'Only the team''s coaches can clear requests'; end if;
  delete from team_requests r where r.team_id = t and r.kind = request_done.kind and r.ref = coalesce(request_done.ref, '');
end $$;
revoke all on function public.request_send(text, text, text, boolean), public.requests_mine(text), public.requests_for_team(text), public.request_done(text, text, text) from public, anon;
grant execute on function public.request_send(text, text, text, boolean), public.requests_mine(text), public.requests_for_team(text), public.request_done(text, text, text) to authenticated;

-- ---------- Volunteer jobs: the coach lists jobs for a match (line judge, scorebook, snacks); families sign up on Live ----------
-- The jobs themselves travel with the published schedule; this keeps who signed up. Names are for the team's coaches.
create table if not exists public.team_signups (
  team_id text not null references public.teams_cloud(id) on delete cascade,
  item_id text not null check (char_length(item_id) between 1 and 60),
  job_id text not null check (char_length(job_id) between 1 and 40),
  user_id uuid not null,
  name text not null,
  created_at timestamptz not null default now(),
  primary key (team_id, item_id, job_id, user_id)
);
alter table public.team_signups enable row level security; -- through the functions below only

create or replace function public.job_take(c text, item text, job text, take boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare t text; nm text;
begin
  if auth.uid() is null then raise exception 'Sign in to volunteer'; end if;
  select team_id into t from season_shares where code = upper(c);
  if t is null then raise exception 'That team page isn''t shared anymore'; end if;
  if not take then delete from team_signups where team_id = t and item_id = item and job_id = job and user_id = auth.uid(); return; end if;
  if (select count(*) from team_signups where team_id = t and item_id = item and job_id = job) >= 10 then raise exception 'That job is full'; end if;
  if (select count(*) from team_signups where team_id = t and user_id = auth.uid()) >= 200 then raise exception 'Too many sign-ups on this team'; end if;
  select coalesce(nullif(raw_user_meta_data->>'name', ''), 'A volunteer') into nm from auth.users where id = auth.uid();
  insert into team_signups (team_id, item_id, job_id, user_id, name) values (t, left(item, 60), left(job, 40), auth.uid(), left(nm, 60)) on conflict do nothing;
end $$;

-- FloorCall Live: how many signed up for each job, and whether you did (no names)
create or replace function public.jobs_by_code(c text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t text;
begin
  if auth.uid() is null then raise exception 'Sign in to volunteer'; end if;
  select team_id into t from season_shares where code = upper(c);
  if t is null then return null; end if;
  return coalesce((select jsonb_object_agg(item_id || '/' || job_id, jsonb_build_object('n', n, 'mine', mine)) from (
    select item_id, job_id, count(*) n, bool_or(user_id = auth.uid()) mine from team_signups where team_id = t group by item_id, job_id) x), '{}'::jsonb);
end $$;

-- the coach app: who signed up for what
create or replace function public.jobs_for_team(t text) returns jsonb
language sql security definer set search_path = public stable as $$
  select case when auth.uid() is not null and is_member(t) then coalesce((
    select jsonb_agg(jsonb_build_object('item', item_id, 'job', job_id, 'name', name, 'at', created_at) order by item_id, job_id, created_at)
    from team_signups where team_id = t), '[]'::jsonb) end
$$;
revoke all on function public.job_take(text, text, text, boolean), public.jobs_by_code(text), public.jobs_for_team(text) from public, anon;
grant execute on function public.job_take(text, text, text, boolean), public.jobs_by_code(text), public.jobs_for_team(text) to authenticated;

-- availability answers can say which player they are for, so coaches know who is out
alter table public.team_rsvps add column if not exists player_id text check (player_id is null or char_length(player_id) <= 60);
drop function if exists public.rsvp_set(text, text, text);
create or replace function public.rsvp_set(c text, item text, s text, p text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t text; nm text;
begin
  if auth.uid() is null then raise exception 'Sign in to answer'; end if;
  select team_id into t from season_shares where code = upper(c);
  if t is null then raise exception 'That team page isn''t shared anymore'; end if;
  if coalesce(s, '') = '' then delete from team_rsvps where team_id = t and item_id = item and user_id = auth.uid(); return; end if;
  if s not in ('yes', 'no', 'maybe') then raise exception 'Choose going, can''t go or maybe'; end if;
  if (select count(*) from team_rsvps where team_id = t and user_id = auth.uid()) >= 300 then raise exception 'Too many answers on this team'; end if;
  select coalesce(nullif(raw_user_meta_data->>'name', ''), 'A follower') into nm from auth.users where id = auth.uid();
  insert into team_rsvps (team_id, item_id, user_id, name, status, player_id) values (t, left(item, 60), auth.uid(), left(nm, 60), s, nullif(left(coalesce(p, ''), 60), ''))
    on conflict (team_id, item_id, user_id) do update set status = excluded.status, name = excluded.name, player_id = excluded.player_id, updated_at = now();
end $$;
create or replace function public.rsvps_for_team(t text) returns jsonb
language sql security definer set search_path = public stable as $$
  select case when auth.uid() is not null and is_member(t) then coalesce((
    select jsonb_agg(jsonb_build_object('item', item_id, 'name', name, 'status', status, 'player', player_id, 'at', updated_at) order by item_id, status desc, name)
    from team_rsvps where team_id = t), '[]'::jsonb) end
$$;
revoke all on function public.rsvp_set(text, text, text, text) from public, anon;
grant execute on function public.rsvp_set(text, text, text, text) to authenticated;

-- ---------- Tryouts shared with evaluators: the head coach shares a code; each evaluator rates on their own phone ----------
-- Evaluators see the players and their own ratings; only the head coach sees everyone's.
create table if not exists public.tryouts_cloud (
  code text primary key,
  owner uuid not null,
  data jsonb not null check (length(data::text) <= 200000),
  updated_at timestamptz not null default now()
);
create table if not exists public.tryout_ratings (
  code text not null references public.tryouts_cloud(code) on delete cascade,
  evaluator uuid not null,
  name text not null,
  ratings jsonb not null check (length(ratings::text) <= 200000),
  updated_at timestamptz not null default now(),
  primary key (code, evaluator)
);
alter table public.tryouts_cloud enable row level security; -- through the functions below only
alter table public.tryout_ratings enable row level security;

create or replace function public.tryout_publish(c text, d jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if auth.uid() is null then raise exception 'Sign in to share a tryout'; end if;
  if jsonb_typeof(d) <> 'object' or length(d::text) > 200000 then raise exception 'That tryout can''t be shared'; end if;
  if coalesce(c, '') <> '' then
    update tryouts_cloud set data = d, updated_at = now() where code = upper(c) and owner = auth.uid() returning code into k;
    if k is null then raise exception 'That tryout isn''t yours to update'; end if;
    return k;
  end if;
  if (select count(*) from tryouts_cloud where owner = auth.uid()) >= 50 then raise exception 'You have a lot of shared tryouts. Stop sharing an old one first.'; end if;
  k := upper(substr(md5(random()::text || clock_timestamp()::text || auth.uid()::text), 1, 6));
  insert into tryouts_cloud (code, owner, data) values (k, auth.uid(), d);
  return k;
end $$;
-- an evaluator opens the tryout: the players and skills, plus their own ratings
create or replace function public.tryout_open(c text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t tryouts_cloud;
begin
  if auth.uid() is null then raise exception 'Sign in to rate at this tryout'; end if;
  perform code_gate();
  select * into t from tryouts_cloud where code = upper(c);
  if t.code is null then perform code_miss(c); return null; end if;
  return jsonb_build_object('code', t.code, 'data', t.data, 'mine', (select ratings from tryout_ratings where code = t.code and evaluator = auth.uid()), 'owner', t.owner = auth.uid());
end $$;
create or replace function public.tryout_rate(c text, nm text, r jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in to rate at this tryout'; end if;
  if not exists (select 1 from tryouts_cloud where code = upper(c)) then raise exception 'That tryout isn''t shared anymore'; end if;
  if jsonb_typeof(r) <> 'object' then raise exception 'Bad ratings'; end if;
  insert into tryout_ratings (code, evaluator, name, ratings) values (upper(c), auth.uid(), left(coalesce(nullif(btrim(nm), ''), 'Evaluator'), 40), r)
    on conflict (code, evaluator) do update set ratings = excluded.ratings, name = excluded.name, updated_at = now();
end $$;
-- the head coach: everyone's ratings
create or replace function public.tryout_all(c text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from tryouts_cloud where code = upper(c) and owner = auth.uid()) then coalesce((
    select jsonb_agg(jsonb_build_object('name', name, 'ratings', ratings, 'at', updated_at) order by name) from tryout_ratings where code = upper(c)), '[]'::jsonb) end
$$;
create or replace function public.tryout_unshare(c text) returns void
language sql security definer set search_path = public as $$ delete from tryouts_cloud where code = upper(c) and owner = auth.uid() $$;
revoke all on function public.tryout_publish(text, jsonb), public.tryout_open(text), public.tryout_rate(text, text, jsonb), public.tryout_all(text), public.tryout_unshare(text) from public, anon;
grant execute on function public.tryout_publish(text, jsonb), public.tryout_open(text), public.tryout_rate(text, text, jsonb), public.tryout_all(text), public.tryout_unshare(text) to authenticated;

-- 25: the team page also lists upcoming practices (see season_view). 26: tryouts shared with evaluators. 27: a practice plan the coach chose to show.
create or replace function public.schema_version() returns int language sql immutable as $$ select 47 $$;
grant execute on function public.schema_version() to anon, authenticated;

-- ---------- server clock: devices correct their clocks so plays from several phones merge in order ----------
create or replace function public.server_time() returns bigint language sql stable as $$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;
grant execute on function public.server_time() to anon, authenticated;

-- ---------- delete my account: removes the account, every cloud team it owns (with all their data), and its memberships ----------
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first'; end if;
  delete from public.teams_cloud where owner = me;   -- cascades to members, records, invites and share links
  delete from public.members where user_id = me;
  delete from public.ai_usage where user_id = me;
  -- everything else kept with the account: answers, sign-ups, ratings, shares, subscriptions, messages sent
  delete from public.team_rsvps where user_id = me;
  delete from public.team_signups where user_id = me;
  delete from public.team_post_reads where user_id = me;
  delete from public.film_views where user_id = me;
  delete from public.push_subs where user_id = me;
  delete from public.tryout_ratings where evaluator = me;
  delete from public.tryouts_cloud where owner = me;
  delete from public.beach_shares where owner = me;
  delete from public.college_interest where from_user = me;
  -- the team keeps its announcements and invite codes; they just stop pointing at this account
  update public.team_posts set author = null where author = me;
  update public.invites set created_by = null where created_by = me;
  update public.app_errors set uid = null where uid = me;
  delete from auth.users where id = me;
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------- player fees (version 29) ----------
-- A team's fee ledger is for its owner and coaches only. View-only members get every other team record, so fees
-- travel in their own table instead of inside the team record.
create table if not exists public.team_fees (
  team_id text primary key references public.teams_cloud(id) on delete cascade,
  data jsonb,
  u bigint not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
alter table public.team_fees enable row level security;
drop policy if exists "fees: coaches" on public.team_fees;
create policy "fees: coaches" on public.team_fees for all to authenticated using (public.can_edit(team_id)) with check (public.can_edit(team_id));
grant select, insert, update, delete on public.team_fees to authenticated;
-- fees never belong in the shared team record
update public.records set data = data - 'fees' where store = 'teams' and data ? 'fees';

-- ---------- verified coaches and team approval (version 30) ----------
-- Who may do what:
--   FloorCall admins (the admins table) verify team admins: the coaches who may put a team in the cloud.
--   A team's owner (its team admin) approves every coach who joins with a coach code; until then they see nothing.
--   View-only members (players and families) see stats, never the coaches' scouting, drills, practice plans or boards.
alter table public.members add column if not exists status text not null default 'active';
do $do$ begin
  if not exists (select 1 from pg_constraint where conname = 'members_status_check') then
    alter table public.members add constraint members_status_check check (status in ('active', 'pending'));
  end if;
end $do$;

create table if not exists public.coach_verify (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '', name text not null default '', org text not null default '', title text, phone text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  requested_at timestamptz not null default now(), decided_at timestamptz
);
alter table public.coach_verify enable row level security;
drop policy if exists "coach verify own row" on public.coach_verify;
create policy "coach verify own row" on public.coach_verify for select using (user_id = auth.uid());
-- coaches who already own a team keep working
insert into public.coach_verify (user_id, email, title, status, decided_at)
  select distinct on (m.user_id) m.user_id, coalesce(m.email, ''), 'Team owner', 'approved', now() from public.members m where m.role = 'owner'
  on conflict (user_id) do nothing;

create or replace function public.coach_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or exists (select 1 from coach_verify where user_id = auth.uid() and status = 'approved')
$$;
create or replace function public.is_member(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where team_id = t and user_id = auth.uid() and status = 'active');
$$;
create or replace function public.can_edit(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where team_id = t and user_id = auth.uid() and status = 'active' and role in ('owner', 'coach'));
$$;

drop policy if exists "teams create" on public.teams_cloud;
create policy "teams create" on public.teams_cloud for insert with check (owner = auth.uid() and public.coach_ok());
drop policy if exists "members read" on public.members;
-- coaches see who's on the team; players and families see only their own membership (no one else's email)
create policy "members read" on public.members for select using (can_edit(team_id) or user_id = auth.uid());
drop policy if exists "records read" on public.records;
create policy "records read" on public.records for select using (
  is_member(team_id) and (can_edit(team_id) or store not in ('opponents', 'drills', 'plans', 'boards')));

-- A coach code puts the coach on the team as pending until the team's owner approves them. View-only codes work at once.
create or replace function public.join_team(invite text) returns text
language plpgsql security definer set search_path = public as $$
declare t text; r text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  perform code_gate();
  select team_id, role into t, r from invites where code = upper(trim(invite));
  if t is null then perform code_miss(invite); return null; end if;  -- the app says the code doesn't match
  insert into members (team_id, user_id, role, email, status)
  values (t, auth.uid(), r, (select email from auth.users where id = auth.uid()), case when r = 'viewer' then 'active' else 'pending' end)
  on conflict (team_id, user_id) do nothing;
  return t;
end $$;
grant execute on function public.join_team(text) to authenticated;

-- The team's owner approves or turns down a coach waiting to join.
create or replace function public.team_decide_member(t text, uid uuid, approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from members where team_id = t and user_id = auth.uid() and role = 'owner' and status = 'active') then
    raise exception 'Only the team''s owner can approve coaches'; end if;
  if approve then update members set status = 'active' where team_id = t and user_id = uid and status = 'pending';
  else delete from members where team_id = t and user_id = uid and status = 'pending'; end if;
end $$;
grant execute on function public.team_decide_member(text, uuid, boolean) to authenticated;

-- A coach asks to be verified as a team admin.
create or replace function public.coach_request(name text, org text, title text default null, phone text default null) returns text
language plpgsql security definer set search_path = public, auth as $$
declare em text;
begin
  select email into em from auth.users where id = auth.uid();
  if em is null then raise exception 'Sign in first.'; end if;
  if length(trim(coalesce(name, ''))) < 2 or length(trim(coalesce(org, ''))) < 2 then raise exception 'Add your name and your school or club.'; end if;
  insert into coach_verify (user_id, email, name, org, title, phone) values (auth.uid(), em, left(trim(name), 80), left(trim(org), 120), left(trim(coalesce(title, '')), 80), left(trim(coalesce(phone, '')), 30))
    on conflict (user_id) do update set name = excluded.name, org = excluded.org, title = excluded.title, phone = excluded.phone, requested_at = now(),
      status = case when coach_verify.status = 'denied' then 'pending' else coach_verify.status end
    where coach_verify.status <> 'approved';
  return (select status from coach_verify where user_id = auth.uid());
end $$;
grant execute on function public.coach_request(text, text, text, text) to authenticated;

create or replace function public.coach_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when is_admin() then '{"status":"approved","admin":true}'::jsonb else
    coalesce((select jsonb_build_object('status', status, 'name', name, 'org', org) from coach_verify where user_id = auth.uid()), '{"status":"none"}'::jsonb) end
$$;
grant execute on function public.coach_status() to authenticated;

create or replace function public.admin_coach_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', user_id, 'email', email, 'name', name, 'org', org, 'title', title, 'phone', phone, 'status', status, 'at', requested_at)
    order by (status = 'pending') desc, requested_at desc) from coach_verify), '[]'::jsonb);
end $$;
grant execute on function public.admin_coach_requests() to authenticated;
create or replace function public.admin_decide_coach(uid uuid, approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update coach_verify set status = case when approve then 'approved' else 'denied' end, decided_at = now() where user_id = uid;
end $$;
grant execute on function public.admin_decide_coach(uuid, boolean) to authenticated;

-- ---------- FloorCall Lessons (version 31): private lessons, small groups and clinics ----------
-- A trainer's athletes come from anywhere, so lessons aren't team records. Trainers (verified coaches) keep their
-- athletes and sessions here; each athlete or parent joins with a personal code and sees only their own athlete's
-- sessions, shared notes and numbers. Everything goes through the functions below; nobody reads these tables directly.
create table if not exists public.lesson_athletes (
  id text primary key, trainer uuid not null references auth.users(id) on delete cascade,
  name text not null, grad text, position text, club text, contact text, notes text,
  code text unique, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists lesson_athletes_trainer on public.lesson_athletes (trainer);
create table if not exists public.lesson_access (
  athlete_id text not null references public.lesson_athletes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'athlete' check (role in ('athlete', 'parent')),
  joined_at timestamptz not null default now(), primary key (athlete_id, user_id)
);
create table if not exists public.lesson_sessions (
  id text primary key, trainer uuid not null references auth.users(id) on delete cascade,
  starts timestamptz not null, minutes int not null default 60 check (minutes between 5 and 600),
  kind text not null default 'private' check (kind in ('private', 'group', 'clinic')),
  title text, place text, capacity int check (capacity between 1 and 500), focus text[] not null default '{}',
  athletes text[] not null default '{}', open boolean not null default false, public boolean not null default false,
  code text unique, price text, notes text, shared_note text,
  status text not null default 'scheduled' check (status in ('scheduled', 'done', 'canceled')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists lesson_sessions_trainer on public.lesson_sessions (trainer, starts);
-- who came, what they did (reps per skill) and whether it's paid
create table if not exists public.lesson_roster (
  session_id text not null references public.lesson_sessions(id) on delete cascade,
  athlete_id text not null references public.lesson_athletes(id) on delete cascade,
  reps jsonb not null default '{}', attended boolean, paid boolean not null default false,
  updated_at timestamptz not null default now(), primary key (session_id, athlete_id)
);
-- sign-ups from a clinic's public page, for the trainer to accept
create table if not exists public.lesson_requests (
  id uuid primary key default gen_random_uuid(),
  session_id text not null references public.lesson_sessions(id) on delete cascade,
  name text not null, contact text, note text, status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now()
);
alter table public.lesson_athletes enable row level security;
alter table public.lesson_access enable row level security;
alter table public.lesson_sessions enable row level security;
alter table public.lesson_roster enable row level security;
alter table public.lesson_requests enable row level security;
revoke all on public.lesson_athletes, public.lesson_access, public.lesson_sessions, public.lesson_roster, public.lesson_requests from anon, authenticated;

create or replace function public.lesson_code() returns text language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 6)
$$;

-- The trainer's whole book: athletes (with who has joined), sessions, roster rows and clinic sign-ups.
create or replace function public.lesson_trainer_data() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first.'; end if;
  return jsonb_build_object(
    'athletes', coalesce((select jsonb_agg(to_jsonb(a) || jsonb_build_object('joined', (select coalesce(jsonb_agg(jsonb_build_object('role', x.role, 'email', u.email)), '[]') from lesson_access x join auth.users u on u.id = x.user_id where x.athlete_id = a.id)) order by a.name) from lesson_athletes a where a.trainer = me), '[]'),
    'sessions', coalesce((select jsonb_agg(to_jsonb(s) order by s.starts) from lesson_sessions s where s.trainer = me), '[]'),
    'roster', coalesce((select jsonb_agg(to_jsonb(r)) from lesson_roster r join lesson_sessions s on s.id = r.session_id where s.trainer = me), '[]'),
    'requests', coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at) from lesson_requests q join lesson_sessions s on s.id = q.session_id where s.trainer = me and q.status = 'pending'), '[]'),
    'verified', coach_ok());
end $$;

create or replace function public.lesson_save_athlete(a jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); owner uuid;
begin
  if not coach_ok() then raise exception 'Verify your coach account first: FloorCall checks every trainer before they add athletes.'; end if;
  if length(trim(coalesce(a->>'name', ''))) < 1 then raise exception 'Add the athlete''s name.'; end if;
  select trainer into owner from lesson_athletes where id = a->>'id';
  if owner is not null and owner <> me then raise exception 'Not your athlete.'; end if;
  insert into lesson_athletes (id, trainer, name, grad, position, club, contact, notes)
  values (a->>'id', me, left(trim(a->>'name'), 80), left(a->>'grad', 10), left(a->>'position', 20), left(a->>'club', 80), left(a->>'contact', 120), left(a->>'notes', 2000))
  on conflict (id) do update set name = excluded.name, grad = excluded.grad, position = excluded.position, club = excluded.club,
    contact = excluded.contact, notes = excluded.notes, updated_at = now();
end $$;

create or replace function public.lesson_delete_athlete(aid text) returns void
language sql security definer set search_path = public as $$
  update lesson_sessions set athletes = array_remove(athletes, aid), updated_at = now() where trainer = auth.uid() and aid = any(athletes);
  delete from lesson_athletes where id = aid and trainer = auth.uid();
$$;

-- A personal code for an athlete (or their parent) to join with. Made once; "new code" replaces it.
create or replace function public.lesson_invite(aid text, fresh boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  select code into c from lesson_athletes where id = aid and trainer = auth.uid();
  if not found then raise exception 'Not your athlete.'; end if;
  if c is null or fresh then
    loop c := lesson_code(); exit when not exists (select 1 from lesson_athletes where code = c); end loop;
    update lesson_athletes set code = c, updated_at = now() where id = aid;
  end if;
  return c;
end $$;

create or replace function public.lesson_save_session(x jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); owner uuid; ids text[]; c text;
begin
  if not coach_ok() then raise exception 'Verify your coach account first.'; end if;
  select trainer, code into owner, c from lesson_sessions where id = x->>'id';
  if owner is not null and owner <> me then raise exception 'Not your session.'; end if;
  -- only the trainer's own athletes
  select coalesce(array_agg(a.id), '{}') into ids from lesson_athletes a where a.trainer = me and a.id in (select jsonb_array_elements_text(coalesce(x->'athletes', '[]')));
  if coalesce((x->>'public')::boolean, false) and c is null then
    loop c := lesson_code(); exit when not exists (select 1 from lesson_sessions where code = c); end loop;
  end if;
  insert into lesson_sessions (id, trainer, starts, minutes, kind, title, place, capacity, focus, athletes, open, public, code, price, notes, shared_note, status)
  values (x->>'id', me, (x->>'starts')::timestamptz, coalesce((x->>'minutes')::int, 60), coalesce(x->>'kind', 'private'), left(x->>'title', 100), left(x->>'place', 120),
    nullif(x->>'capacity', '')::int, coalesce((select array_agg(v) from jsonb_array_elements_text(coalesce(x->'focus', '[]')) v), '{}'), ids,
    coalesce((x->>'open')::boolean, false), coalesce((x->>'public')::boolean, false), c, left(x->>'price', 40), left(x->>'notes', 4000), left(x->>'shared_note', 2000), coalesce(x->>'status', 'scheduled'))
  on conflict (id) do update set starts = excluded.starts, minutes = excluded.minutes, kind = excluded.kind, title = excluded.title, place = excluded.place,
    capacity = excluded.capacity, focus = excluded.focus, athletes = excluded.athletes, open = excluded.open, public = excluded.public,
    code = coalesce(lesson_sessions.code, excluded.code), price = excluded.price, notes = excluded.notes, shared_note = excluded.shared_note, status = excluded.status, updated_at = now();
end $$;

create or replace function public.lesson_delete_session(sid text) returns void
language sql security definer set search_path = public as $$ delete from lesson_sessions where id = sid and trainer = auth.uid(); $$;

create or replace function public.lesson_save_roster(sid text, aid text, reps jsonb, attended boolean, paid boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from lesson_sessions where id = sid and trainer = auth.uid()) or not exists (select 1 from lesson_athletes where id = aid and trainer = auth.uid()) then
    raise exception 'Not your session.'; end if;
  insert into lesson_roster (session_id, athlete_id, reps, attended, paid) values (sid, aid, coalesce(reps, '{}'), attended, coalesce(paid, false))
  on conflict (session_id, athlete_id) do update set reps = excluded.reps, attended = excluded.attended, paid = excluded.paid, updated_at = now();
end $$;

-- An athlete or parent joins with their personal code.
create or replace function public.lesson_join(invite text, as_role text default 'athlete') returns text
language plpgsql security definer set search_path = public as $$
declare aid text; nm text;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  perform code_gate();
  select id, name into aid, nm from lesson_athletes where code = upper(trim(invite));
  if aid is null then perform code_miss(invite); raise exception 'That code doesn''t match. Check it with your trainer.'; end if;
  insert into lesson_access (athlete_id, user_id, role) values (aid, auth.uid(), case when as_role = 'parent' then 'parent' else 'athlete' end)
  on conflict (athlete_id, user_id) do update set role = excluded.role;
  return nm;
end $$;

-- What an athlete or parent sees: their athletes, those athletes' sessions (no other athletes' names, no private
-- notes), their numbers, and open sessions from the same trainers they can book.
create or replace function public.my_lessons() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first.'; end if;
  return jsonb_build_object(
    'athletes', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'role', x.role, 'trainer', coalesce(u.raw_user_meta_data->>'name', 'Your trainer'))) from lesson_access x join lesson_athletes a on a.id = x.athlete_id join auth.users u on u.id = a.trainer where x.user_id = me), '[]'),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'starts', s.starts, 'minutes', s.minutes, 'kind', s.kind, 'title', s.title, 'place', s.place, 'focus', s.focus,
        'shared_note', s.shared_note, 'status', s.status, 'price', s.price, 'mine', (select coalesce(jsonb_agg(m), '[]') from unnest(s.athletes) m where m in (select athlete_id from lesson_access where user_id = me)),
        'spots', case when s.capacity is null then null else greatest(s.capacity - cardinality(s.athletes), 0) end, 'open', s.open) order by s.starts)
      from lesson_sessions s where s.status <> 'canceled' and (s.athletes && (select coalesce(array_agg(athlete_id), '{}') from lesson_access where user_id = me)
        or (s.open and s.starts > now() and s.trainer in (select a.trainer from lesson_access x join lesson_athletes a on a.id = x.athlete_id where x.user_id = me)))), '[]'),
    'roster', coalesce((select jsonb_agg(jsonb_build_object('session_id', r.session_id, 'athlete_id', r.athlete_id, 'reps', r.reps, 'attended', r.attended, 'paid', r.paid))
      from lesson_roster r where r.athlete_id in (select athlete_id from lesson_access where user_id = me)), '[]'));
end $$;

-- Book (or leave) an open session for one of your athletes.
create or replace function public.lesson_book(sid text, aid text, join_it boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare s lesson_sessions;
begin
  if not exists (select 1 from lesson_access where athlete_id = aid and user_id = auth.uid()) then raise exception 'Not your athlete.'; end if;
  select * into s from lesson_sessions where id = sid for update;
  if s.id is null or s.trainer <> (select trainer from lesson_athletes where id = aid) then raise exception 'That session isn''t available.'; end if;
  if join_it then
    if not s.open or s.status <> 'scheduled' or s.starts < now() then raise exception 'That session isn''t open for booking.'; end if;
    if s.capacity is not null and cardinality(s.athletes) >= s.capacity and not aid = any(s.athletes) then raise exception 'That session is full.'; end if;
    update lesson_sessions set athletes = array_append(array_remove(athletes, aid), aid), updated_at = now() where id = sid;
  else
    if s.starts < now() then raise exception 'That session has already started.'; end if;
    update lesson_sessions set athletes = array_remove(athletes, aid), updated_at = now() where id = sid;
  end if;
end $$;

-- A clinic's public page: anyone with the link sees what, when, where and how many spots are left, and can sign up.
create or replace function public.lesson_public(c text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('title', s.title, 'starts', s.starts, 'minutes', s.minutes, 'place', s.place, 'focus', s.focus, 'price', s.price, 'shared_note', s.shared_note,
    'spots', case when s.capacity is null then null else greatest(s.capacity - cardinality(s.athletes) - (select count(*) from lesson_requests q where q.session_id = s.id and q.status = 'pending'), 0) end,
    'trainer', coalesce((select raw_user_meta_data->>'name' from auth.users where id = s.trainer), 'FloorCall trainer'), 'status', s.status)
  from lesson_sessions s where s.code = upper(trim(c)) and s.public
$$;
create or replace function public.lesson_signup(c text, who text, contact text, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare sid text; cap int; n int;
begin
  select id, capacity, cardinality(athletes) into sid, cap, n from lesson_sessions where code = upper(trim(c)) and public and status = 'scheduled' and starts > now();
  if sid is null then raise exception 'Sign-ups for this clinic are closed.'; end if;
  if length(trim(coalesce(who, ''))) < 2 or length(trim(coalesce(contact, ''))) < 5 then raise exception 'Add the player''s name and a parent''s email or phone.'; end if;
  if (select count(*) from lesson_requests where session_id = sid) >= 300 then raise exception 'Sign-ups for this clinic are closed.'; end if;
  if cap is not null and n + (select count(*) from lesson_requests where session_id = sid and status = 'pending') >= cap then raise exception 'This clinic is full.'; end if;
  insert into lesson_requests (session_id, name, contact, note) values (sid, left(trim(who), 80), left(trim(contact), 120), left(note, 500));
end $$;
-- The trainer takes a sign-up: it becomes one of their athletes, booked into the clinic.
create or replace function public.lesson_request_decide(rid uuid, accept boolean) returns text
language plpgsql security definer set search_path = public as $$
declare q lesson_requests; aid text;
begin
  select q2.* into q from lesson_requests q2 join lesson_sessions s on s.id = q2.session_id where q2.id = rid and s.trainer = auth.uid();
  if q.id is null then raise exception 'Not your clinic.'; end if;
  update lesson_requests set status = case when accept then 'accepted' else 'declined' end where id = rid;
  if not accept then return null; end if;
  aid := 'la_' || replace(gen_random_uuid()::text, '-', '');
  insert into lesson_athletes (id, trainer, name, contact) values (aid, auth.uid(), q.name, q.contact);
  update lesson_sessions set athletes = array_append(athletes, aid), updated_at = now() where id = q.session_id;
  return aid;
end $$;

-- ---------- version 32: contact form, and one place to redeem any code from a coach or trainer ----------
-- Messages from the Contact page (getfloorcall.com/contact.html) and the Help links in each site. Anyone can send
-- one, signed in or not; only admins read them (Admin console → Messages).
create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  name text, email text not null, topic text not null default 'question', message text not null, site text,
  status text not null default 'open' check (status in ('open', 'done'))
);
create index if not exists support_messages_open on public.support_messages (status, created_at desc);
alter table public.support_messages enable row level security;
revoke all on public.support_messages from anon, authenticated;

create or replace function public.support_send(who text, email text, topic text, msg text, site text default null, trap text default null) returns void
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(coalesce(email, '')));
begin
  if coalesce(trap, '') <> '' then return; end if;  -- a field people never see; bots fill it in
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Add an email address we can reply to.'; end if;
  if length(trim(coalesce(msg, ''))) < 5 then raise exception 'Add a message.'; end if;
  if (select count(*) from support_messages where support_messages.email = e and created_at > now() - interval '1 hour') >= 5
     or (select count(*) from support_messages where created_at > now() - interval '1 hour') >= 300 then
    raise exception 'Too many messages just now. Try again in an hour, or email support@getfloorcall.com.'; end if;
  insert into support_messages (user_id, name, email, topic, message, site)
  values (auth.uid(), left(trim(who), 80), left(e, 160),
    case when topic in ('question', 'bug', 'billing', 'club', 'privacy', 'idea') then topic else 'question' end,
    left(trim(msg), 4000), left(site, 40));
end $$;

create or replace function public.admin_support() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(to_jsonb(m) order by (m.status = 'open') desc, m.created_at desc) from (select * from support_messages order by created_at desc limit 300) m), '[]'::jsonb);
end $$;
create or replace function public.admin_support_done(mid uuid, done boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update support_messages set status = case when done then 'done' else 'open' end where id = mid;
end $$;

-- A player or parent types whatever code their coach or trainer gave them: a team's code (joins the team, so the
-- team's plan covers them) or a FloorCall Lessons code (joins that athlete's lessons). One box, either kind.
create or replace function public.redeem_code(invite text, as_role text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c text := upper(trim(coalesce(invite, ''))); t text; r text; aid text; nm text;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  perform code_gate();
  select team_id, role into t, r from invites where code = c;
  if t is not null then
    insert into members (team_id, user_id, role, email, status)
    values (t, auth.uid(), r, (select email from auth.users where id = auth.uid()), case when r = 'viewer' then 'active' else 'pending' end)
    on conflict (team_id, user_id) do nothing;
    return jsonb_build_object('kind', 'team', 'id', t, 'name', (select name from teams_cloud where id = t), 'role', r);
  end if;
  select id, name into aid, nm from lesson_athletes where code = c;
  if aid is not null then
    insert into lesson_access (athlete_id, user_id, role)
    values (aid, auth.uid(), case when coalesce(as_role, (select raw_user_meta_data->>'kind' from auth.users where id = auth.uid())) = 'parent' then 'parent' else 'athlete' end)
    on conflict (athlete_id, user_id) do nothing;
    return jsonb_build_object('kind', 'lessons', 'id', aid, 'name', nm);
  end if;
  perform code_miss(invite);
  raise exception 'That code doesn''t match. Check it with your coach or trainer.';
end $$;

-- What a signed-in person is part of through someone else: teams they've joined and trainers whose lessons they're in.
-- Once billing is on, a team's plan (or a trainer's) covers its players and families; this is how a site knows.
create or replace function public.my_coverage() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', m.team_id, 'name', tc.name, 'role', m.role) order by tc.name) from members m join teams_cloud tc on tc.id = m.team_id where m.user_id = auth.uid() and m.status = 'active'), '[]'::jsonb),
    'lessons', coalesce((select jsonb_agg(jsonb_build_object('athlete', a.name, 'trainer', coalesce(u.raw_user_meta_data->>'name', 'Your trainer'))) from lesson_access x join lesson_athletes a on a.id = x.athlete_id join auth.users u on u.id = a.trainer where x.user_id = auth.uid()), '[]'::jsonb))
$$;

-- ---------- version 33: verified badges for a team's staff, and the drills a coach picks for their players ----------
-- Each coach on a team, with how they were checked: verified by FloorCall (coach_verify approved), an admin, or an
-- assistant the head coach approved. Only people on the team can ask.
create or replace function public.team_badges(t text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not exists (select 1 from members where team_id = t and user_id = auth.uid() and status = 'active') then '[]'::jsonb else
    coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role,
      'badge', case when exists (select 1 from admins a where a.user_id = m.user_id) then 'admin'
                    when exists (select 1 from coach_verify v where v.user_id = m.user_id and v.status = 'approved') then 'verified'
                    when m.role = 'coach' and m.status = 'active' then 'assistant'
                    when m.role = 'owner' then 'not' else null end))
      from members m where m.team_id = t and m.role <> 'viewer'), '[]'::jsonb) end
$$;

-- Academy drills a team's coaches pick for their players ("from your coach"). Once billing is on, a player whose
-- team has a plan sees these; a player with their own Player plan sees every drill.
create table if not exists public.team_drill_picks (
  team_id text not null references public.teams_cloud(id) on delete cascade,
  drill_id text not null, note text, picked_by uuid references auth.users(id) on delete set null,
  at timestamptz not null default now(), primary key (team_id, drill_id)
);
alter table public.team_drill_picks enable row level security;
revoke all on public.team_drill_picks from anon, authenticated;
create or replace function public.team_pick_drill(t text, drill text, pick boolean, note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from members where team_id = t and user_id = auth.uid() and role in ('owner', 'coach') and status = 'active') then raise exception 'Only the team''s coaches pick drills.'; end if;
  if length(coalesce(drill, '')) not between 1 and 80 then raise exception 'Unknown drill.'; end if;
  if pick then
    if (select count(*) from team_drill_picks where team_id = t) >= 300 then raise exception 'That''s a lot of drills: unpick some first.'; end if;
    insert into team_drill_picks (team_id, drill_id, note, picked_by) values (t, drill, left(note, 300), auth.uid())
    on conflict (team_id, drill_id) do update set note = excluded.note, picked_by = excluded.picked_by, at = now();
  else delete from team_drill_picks where team_id = t and drill_id = drill; end if;
end $$;
create or replace function public.team_drill_list(t text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not exists (select 1 from members where team_id = t and user_id = auth.uid() and status = 'active') then '[]'::jsonb else
    coalesce((select jsonb_agg(jsonb_build_object('drill', drill_id, 'note', note, 'at', at) order by at desc) from team_drill_picks where team_id = t), '[]'::jsonb) end
$$;
-- Everything picked for the signed-in player across their teams (Academy's "From your coach").
create or replace function public.my_drill_picks() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_agg(jsonb_build_object('team', tc.name, 'drill', p.drill_id, 'note', p.note, 'at', p.at) order by p.at desc)
    from team_drill_picks p join members m on m.team_id = p.team_id and m.user_id = auth.uid() and m.status = 'active' join teams_cloud tc on tc.id = p.team_id), '[]'::jsonb)
$$;

-- ---------- notes from coaches (version 34) ----------
-- One way only: a team's coaches write notes (about a game, a practice, film or anything) to the whole team, to
-- chosen players (a position group), or to one player. Players and parents read them; nobody replies here, and
-- nothing goes between players. A note for a player reaches the accounts the coaches linked to that player (the
-- player and her parents), so a coach decides who is who; viewers can't claim a player themselves.
create table if not exists public.member_players (
  team_id text not null references public.teams_cloud(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  player_id text not null,
  primary key (team_id, user_id, player_id)
);
alter table public.member_players enable row level security;
revoke all on public.member_players from anon, authenticated;
create table if not exists public.team_notes (
  id uuid primary key default gen_random_uuid(),
  team_id text not null references public.teams_cloud(id) on delete cascade,
  author uuid references auth.users(id) on delete set null, author_name text,
  kind text not null default 'general' check (kind in ('game', 'practice', 'film', 'general')),
  about text, match_id text, title text, body text not null,
  audience text not null default 'team' check (audience in ('team', 'players')),
  players text[] not null default '{}', group_name text,
  created_at timestamptz not null default now(), edited_at timestamptz
);
create index if not exists team_notes_team on public.team_notes (team_id, created_at desc);
alter table public.team_notes enable row level security;
revoke all on public.team_notes from anon, authenticated;
create table if not exists public.team_note_reads (
  note_id uuid not null references public.team_notes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(), primary key (note_id, user_id)
);
alter table public.team_note_reads enable row level security;
revoke all on public.team_note_reads from anon, authenticated;

create or replace function public.team_staff(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where team_id = t and user_id = auth.uid() and role in ('owner', 'coach') and status = 'active')
$$;
-- Can the signed-in account read this note? Staff read all of their team's; others read team-wide notes and notes
-- for a player the coaches linked them to.
create or replace function public.note_visible(n public.team_notes) returns boolean
language sql stable security definer set search_path = public as $$
  select public.team_staff(n.team_id) or (exists (select 1 from members where team_id = n.team_id and user_id = auth.uid() and status = 'active')
    and (n.audience = 'team' or exists (select 1 from member_players mp where mp.team_id = n.team_id and mp.user_id = auth.uid() and mp.player_id = any (n.players))))
$$;

-- Coaches: who each player/parent account is (several players for a parent with two kids on the team).
create or replace function public.team_link_member(t text, u uuid, ps text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.team_staff(t) then raise exception 'Only the team''s coaches link players.'; end if;
  if not exists (select 1 from members where team_id = t and user_id = u) then raise exception 'That account isn''t on this team.'; end if;
  if coalesce(array_length(ps, 1), 0) > 6 then raise exception 'Link at most 6 players to one account.'; end if;
  delete from member_players where team_id = t and user_id = u;
  insert into member_players (team_id, user_id, player_id) select t, u, x from unnest(coalesce(ps, '{}')) x where length(x) between 1 and 80 on conflict do nothing;
end $$;
create or replace function public.team_member_links(t text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.team_staff(t) then '[]'::jsonb else
    coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', m.email, 'role', m.role,
      'players', coalesce((select jsonb_agg(mp.player_id) from member_players mp where mp.team_id = t and mp.user_id = m.user_id), '[]'::jsonb)) order by m.email)
      from members m where m.team_id = t and m.role = 'viewer' and m.status = 'active'), '[]'::jsonb) end
$$;

create or replace function public.team_note_save(t text, nid uuid, k text, ab text, mid text, ti text, bo text, aud text, ps text[], grp text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare r uuid; nm text;
begin
  if not public.team_staff(t) then raise exception 'Only the team''s coaches write notes.'; end if;
  if length(coalesce(trim(bo), '')) = 0 then raise exception 'Write the note first.'; end if;
  if length(bo) > 4000 or length(coalesce(ti, '')) > 120 or length(coalesce(ab, '')) > 120 then raise exception 'That note is too long.'; end if;
  if aud = 'players' and coalesce(array_length(ps, 1), 0) = 0 then raise exception 'Pick at least one player.'; end if;
  if coalesce(array_length(ps, 1), 0) > 40 then raise exception 'Pick at most 40 players.'; end if;
  if nid is null and (select count(*) from team_notes where team_id = t and created_at > now() - interval '1 day') >= 100 then raise exception 'That''s a lot of notes today. Try again tomorrow.'; end if;
  select coalesce(nullif(trim(u.raw_user_meta_data->>'name'), ''), split_part(u.email, '@', 1)) into nm from auth.users u where u.id = auth.uid();
  if nid is null then
    insert into team_notes (team_id, author, author_name, kind, about, match_id, title, body, audience, players, group_name)
    values (t, auth.uid(), nm, coalesce(k, 'general'), nullif(trim(ab), ''), nullif(mid, ''), nullif(trim(ti), ''), trim(bo), coalesce(aud, 'team'),
      case when aud = 'players' then ps else '{}' end, case when aud = 'players' then nullif(trim(grp), '') end) returning id into r;
  else
    update team_notes set kind = coalesce(k, kind), about = nullif(trim(ab), ''), match_id = nullif(mid, ''), title = nullif(trim(ti), ''), body = trim(bo),
      audience = coalesce(aud, audience), players = case when aud = 'players' then ps else '{}' end, group_name = case when aud = 'players' then nullif(trim(grp), '') end, edited_at = now()
      where id = nid and team_id = t returning id into r;
    if r is null then raise exception 'That note is gone.'; end if;
    delete from team_note_reads where note_id = r; -- changed: show it as new again
  end if;
  return r;
end $$;
create or replace function public.team_note_delete(t text, nid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.team_staff(t) then raise exception 'Only the team''s coaches delete notes.'; end if;
  delete from team_notes where id = nid and team_id = t;
end $$;
-- A team's notes the signed-in account may read, newest first; staff also see how many have read each one.
create or replace function public.team_notes_list(t text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'about', n.about, 'match_id', n.match_id, 'title', n.title, 'body', n.body,
      'audience', n.audience, 'players', case when public.team_staff(t) then to_jsonb(n.players) else (select coalesce(jsonb_agg(x), '[]'::jsonb) from unnest(n.players) x
        where exists (select 1 from member_players mp where mp.team_id = t and mp.user_id = auth.uid() and mp.player_id = x)) end,
      'group', n.group_name, 'by', n.author_name, 'at', n.created_at, 'edited', n.edited_at,
      'read', exists (select 1 from team_note_reads r where r.note_id = n.id and r.user_id = auth.uid()),
      'reads', case when public.team_staff(t) then (select count(*) from team_note_reads r where r.note_id = n.id) end) order by n.created_at desc)
    from team_notes n where n.team_id = t and public.note_visible(n)), '[]'::jsonb)
$$;
-- Every note for the signed-in player or parent, across their teams.
create or replace function public.my_notes() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'team', tc.name, 'team_id', n.team_id, 'kind', n.kind, 'about', n.about, 'title', n.title, 'body', n.body,
      'audience', n.audience, 'group', n.group_name, 'by', n.author_name, 'at', n.created_at,
      'read', exists (select 1 from team_note_reads r where r.note_id = n.id and r.user_id = auth.uid())) order by n.created_at desc)
    from team_notes n join members m on m.team_id = n.team_id and m.user_id = auth.uid() and m.status = 'active' join teams_cloud tc on tc.id = n.team_id
    where public.note_visible(n) and n.created_at > now() - interval '400 days'), '[]'::jsonb)
$$;
create or replace function public.note_read(nid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from team_notes n where n.id = nid and public.note_visible(n)) then return; end if;
  insert into team_note_reads (note_id, user_id) values (nid, auth.uid()) on conflict do nothing;
end $$;

-- ---------- AI limits per account, and error alerts (version 35) ----------
-- Every coach gets the daily number of AI requests set by AI_DAILY_LIMIT in the ai function. An admin can give one
-- account a different limit (more, for a coach who asked, or a future plan) or let it use its own Anthropic key.
create table if not exists public.ai_grants (
  user_id uuid primary key references auth.users(id) on delete cascade,
  daily_limit int check (daily_limit is null or daily_limit between 0 and 10000),
  own_key boolean not null default false, note text, granted_at timestamptz not null default now()
);
alter table public.ai_grants enable row level security;
revoke all on public.ai_grants from anon, authenticated;
-- The signed-in account's AI: requests used today, its own limit if an admin set one, and whether it may use its own key.
create or replace function public.my_ai() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('used', coalesce((select n from ai_usage where user_id = auth.uid() and day = current_date), 0),
    'limit', (select daily_limit from ai_grants where user_id = auth.uid()),
    'own_key', coalesce((select own_key from ai_grants where user_id = auth.uid()), false) or public.is_admin())
$$;
-- For the ai function only (service role): this account's limit, or -1 for the default.
create or replace function public.ai_limit_for(uid uuid) returns int
language sql stable security definer set search_path = public as $$ select coalesce((select daily_limit from ai_grants where user_id = uid), -1) $$;
revoke execute on function public.ai_limit_for(uuid) from public, anon, authenticated;
create or replace function public.admin_ai_grant(em text, lim int, own boolean, why text default null) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare u uuid;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  select id into u from auth.users where lower(email) = lower(trim(em));
  if u is null then raise exception 'No account with that email.'; end if;
  if lim is null and not coalesce(own, false) then delete from ai_grants where user_id = u;
  else insert into ai_grants (user_id, daily_limit, own_key, note) values (u, lim, coalesce(own, false), left(why, 300))
    on conflict (user_id) do update set daily_limit = excluded.daily_limit, own_key = excluded.own_key, note = excluded.note, granted_at = now(); end if;
  return public.admin_ai_list();
end $$;
create or replace function public.admin_ai_list() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('email', u.email, 'limit', g.daily_limit, 'own_key', g.own_key, 'note', g.note, 'at', g.granted_at,
    'today', coalesce((select n from ai_usage a where a.user_id = g.user_id and a.day = current_date), 0)) order by g.granted_at desc)
    from ai_grants g join auth.users u on u.id = g.user_id), '[]'::jsonb);
end $$;
-- For the alerts function only (service role): crash reports in the last hour, grouped by message.
create or replace function public.error_digest(mins int default 60) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('total', (select count(*) from app_errors where at > now() - make_interval(mins => mins)),
    'people', (select count(distinct coalesce(uid::text, agent)) from app_errors where at > now() - make_interval(mins => mins)),
    'top', coalesce((select jsonb_agg(x) from (select message, count(*) n, max(version) version, max(page) page from app_errors
      where at > now() - make_interval(mins => mins) group by message order by count(*) desc limit 5) x), '[]'::jsonb))
$$;
revoke execute on function public.error_digest(int) from public, anon, authenticated;
-- When the alerts function last emailed, so a long outage sends one email every few hours, not one every 15 minutes.
create table if not exists public.app_alerts (id bigserial primary key, at timestamptz not null default now(), kind text not null, total int);
alter table public.app_alerts enable row level security;
revoke all on public.app_alerts from anon, authenticated;
-- For the alerts function's daily email: open Contact messages and coaches waiting for verification.
create or replace function public.ops_digest() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('messages', (select count(*) from support_messages where status = 'open'),
    'verify', (select count(*) from coach_verify where status = 'pending'),
    'new_accounts', (select count(*) from auth.users where created_at > now() - interval '1 day'))
$$;
revoke execute on function public.ops_digest() from public, anon, authenticated;
-- Housekeeping the Privacy Policy promises, run by the daily alerts call: crash reports and AI counts after 90 days,
-- answered Contact messages after 2 years.
create or replace function public.ops_cleanup() returns jsonb
language plpgsql security definer set search_path = public as $$
declare a int; b int; c int; d int; e int := 0;
begin
  delete from app_errors where at < now() - interval '90 days'; get diagnostics a = row_count;
  delete from app_alerts where at < now() - interval '90 days'; get diagnostics b = row_count;
  delete from ai_usage where day < current_date - 90; get diagnostics c = row_count;
  delete from support_messages where status = 'done' and created_at < now() - interval '2 years'; get diagnostics d = row_count;
  -- livestreams: who was watching is only for counting minutes while it's live; the record of a stream lasts 90 days
  if to_regclass('public.stream_sessions') is not null then
    delete from stream_beats b using stream_sessions s where b.session_id = s.id and (s.ended_at is not null or s.alive_at < now() - interval '1 day');
    delete from stream_sessions where started_at < now() - interval '90 days'; get diagnostics e = row_count;
  end if;
  -- tournament schedule alerts end a week after the tournament
  if to_regclass('public.tourney_watch') is not null then delete from tourney_watch where until < current_date - 7; end if;
  return jsonb_build_object('errors', a, 'alerts', b, 'ai_usage', c, 'messages', d, 'streams', e);
end $$;
revoke execute on function public.ops_cleanup() from public, anon, authenticated;

-- ---------- support tools (version 36) ----------
-- Hand a team to another coach: the new owner must already have an account; the old owner stays on as a coach.
create or replace function public.transfer_team_to(t text, u uuid) returns void
language plpgsql security definer set search_path = public as $$
declare old uuid;
begin
  select owner into old from teams_cloud where id = t;
  if old is null then raise exception 'No such team.'; end if;
  if old = u then return; end if;
  update teams_cloud set owner = u where id = t;
  update members set role = 'coach' where team_id = t and user_id = old;
  insert into members (team_id, user_id, role, email, status) values (t, u, 'owner', (select email from auth.users where id = u), 'active')
    on conflict (team_id, user_id) do update set role = 'owner', status = 'active';
end $$;
revoke execute on function public.transfer_team_to(text, uuid) from public, anon, authenticated;
-- A team's owner hands it to one of the team's coaches (for example, a head coach who's leaving).
create or replace function public.team_transfer(t text, u uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from teams_cloud where id = t and owner = auth.uid()) then raise exception 'Only the team''s owner can hand it over.'; end if;
  if not exists (select 1 from members where team_id = t and user_id = u and role = 'coach' and status = 'active') then raise exception 'Pick a coach who is already on this team.'; end if;
  perform public.transfer_team_to(t, u);
end $$;
-- Admin: everything support needs about one account, by email.
create or replace function public.admin_account(em text) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare u record; j jsonb;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  select * into u from auth.users where lower(email) = lower(trim(em));
  if u.id is null then return null; end if;
  j := to_jsonb(u);
  return jsonb_build_object('id', u.id, 'email', u.email, 'created', j->>'created_at', 'confirmed', j->>'email_confirmed_at', 'last_sign_in', j->>'last_sign_in_at',
    'name', j->'raw_user_meta_data'->>'name', 'kind', j->'raw_user_meta_data'->>'kind', 'terms', j->'raw_user_meta_data'->>'terms_version',
    'admin', exists (select 1 from admins a where a.user_id = u.id),
    'verify', (select status from coach_verify v where v.user_id = u.id),
    'age', (select band from account_age x where x.user_id = u.id), 'blocked', exists (select 1 from blocked b where b.user_id = u.id),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', tc.id, 'name', tc.name, 'role', m.role, 'status', m.status, 'owner', (select email from auth.users o where o.id = tc.owner),
        'members', (select count(*) from members x where x.team_id = tc.id)) order by tc.name)
      from members m join teams_cloud tc on tc.id = m.team_id where m.user_id = u.id), '[]'::jsonb),
    'lessons', (select count(*) from lesson_athletes la where la.trainer = u.id),
    'ai', (select jsonb_build_object('limit', daily_limit, 'own_key', own_key) from ai_grants g where g.user_id = u.id),
    'ai_today', coalesce((select n from ai_usage a where a.user_id = u.id and a.day = current_date), 0));
end $$;
create or replace function public.admin_transfer_team(t text, em text) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare u uuid;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  select id into u from auth.users where lower(email) = lower(trim(em));
  if u is null then raise exception 'No account with that email. They need to sign up first.'; end if;
  perform public.transfer_team_to(t, u);
  return jsonb_build_object('team', t, 'owner', em);
end $$;

-- ---------- coaches' own Academy drills (version 37) ----------
-- A coach (or player) can add their own drills to any Academy section. They're private to the account, except that a
-- coach can send one to their team like any library drill (team_drill_picks stores it as 'c:<id>').
create table if not exists public.academy_custom (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  area text not null, data jsonb not null, updated_at timestamptz not null default now()
);
create index if not exists academy_custom_owner on public.academy_custom (owner);
alter table public.academy_custom enable row level security;
revoke all on public.academy_custom from anon, authenticated;
create or replace function public.custom_drill_save(did uuid, ar text, dat jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare r uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to save drills.'; end if;
  if length(coalesce(trim(dat->>'name'), '')) = 0 then raise exception 'Give the drill a name.'; end if;
  if length(dat::text) > 8000 or length(coalesce(ar, '')) not between 1 and 30 then raise exception 'That drill is too long.'; end if;
  if did is null then
    if (select count(*) from academy_custom where owner = auth.uid()) >= 300 then raise exception 'You''ve saved 300 drills: delete some first.'; end if;
    insert into academy_custom (owner, area, data) values (auth.uid(), ar, dat) returning id into r;
  else
    update academy_custom set area = ar, data = dat, updated_at = now() where id = did and owner = auth.uid() returning id into r;
    if r is null then raise exception 'That drill is gone.'; end if;
  end if;
  return r;
end $$;
create or replace function public.custom_drill_delete(did uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from team_drill_picks where drill_id = 'c:' || did::text and exists (select 1 from academy_custom c where c.id = did and c.owner = auth.uid());
  delete from academy_custom where id = did and owner = auth.uid();
end $$;
create or replace function public.my_custom_drills() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_agg(jsonb_build_object('id', id, 'area', area, 'data', data) order by updated_at desc) from academy_custom where owner = auth.uid()), '[]'::jsonb)
$$;
-- Custom drills a coach sent to a team the signed-in account is on (so players can open them).
create or replace function public.picked_custom_drills() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_agg(distinct jsonb_build_object('id', c.id, 'area', c.area, 'data', c.data))
    from team_drill_picks p join members m on m.team_id = p.team_id and m.user_id = auth.uid() and m.status = 'active'
    join academy_custom c on p.drill_id = 'c:' || c.id::text
    where exists (select 1 from members s where s.team_id = p.team_id and s.user_id = c.owner and s.role in ('owner', 'coach'))), '[]'::jsonb)
$$;

-- ---------- stats helpers (version 38; all-day links in 39): a parent tracks from a link, no account ----------
-- The coach makes a link for one match, or for every match they start that day. Whoever has it can add plays to
-- those matches only: who won each point, or the basic box score. They see what FloorCall Live shows and nothing else.
create table if not exists public.helper_links (
  code text primary key,
  team_id text not null references public.teams_cloud(id) on delete cascade,
  match_id text not null,                                                    -- the match it was made from
  mode text not null default 'points' check (mode in ('points', 'basic', 'stats')),  -- stats = box score only, the coach keeps score
  name text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '36 hours',
  last_at timestamptz
);
alter table public.helper_links add column if not exists day boolean not null default false;  -- follows every match the coach starts
create index if not exists helper_links_match on public.helper_links (team_id, match_id);
alter table public.helper_links enable row level security;
revoke all on public.helper_links from anon, authenticated;

-- Which match a link is on right now: its own match, or for an all-day link the team's newest live match since it was made.
create or replace function public.helper_match(h public.helper_links) returns text
language sql stable security definer set search_path = public as $$
  select case when not h.day then h.match_id else coalesce(
    (select id from records where store = 'matches' and team_id = h.team_id and not deleted and data->>'status' = 'live'
       and (id = h.match_id or updated_at >= h.created_at) order by updated_at desc limit 1),
    (select id from records where store = 'matches' and team_id = h.team_id and not deleted and (id = h.match_id or updated_at >= h.created_at)
       order by updated_at desc limit 1), h.match_id) end
$$;
revoke all on function public.helper_match(public.helper_links) from public, anon, authenticated;

drop function if exists public.helper_create(text, text, text, text);
create or replace function public.helper_create(t text, m text, md text, who text, all_day boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c text; abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if not can_edit(t) then raise exception 'Only the team''s coaches can send a helper link.'; end if;
  if md not in ('points', 'basic', 'stats') then raise exception 'Pick what the helper tracks.'; end if;
  if not exists (select 1 from records where store = 'matches' and id = m and team_id = t and not deleted) then
    raise exception 'Sync the match first, then send the link.';
  end if;
  -- one helper link per match (and one all-day link per team), so points aren't kept twice by accident
  delete from helper_links where team_id = t and (match_id = m or day or coalesce(all_day, false));
  c := 'H' || (select string_agg(substr(abc, 1 + floor(random() * length(abc))::int, 1), '') from generate_series(1, 9));
  insert into helper_links (code, team_id, match_id, mode, name, day) values (c, t, m, md, left(trim(coalesce(who, '')), 40), coalesce(all_day, false));
  perform bump('helper_link');
  return jsonb_build_object('code', c, 'mode', md, 'name', left(trim(coalesce(who, '')), 40), 'day', coalesce(all_day, false), 'expires_at', now() + interval '36 hours');
end $$;

create or replace function public.helper_status(t text, m text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not can_edit(t) then return null; end if;
  return (select jsonb_build_object('code', code, 'mode', mode, 'name', name, 'day', day, 'expires_at', expires_at, 'last_at', last_at)
    from helper_links where team_id = t and (match_id = m or day) and expires_at > now() order by day limit 1);
end $$;

create or replace function public.helper_stop(t text, m text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_edit(t) then raise exception 'Only the team''s coaches can stop a helper link.'; end if;
  delete from helper_links where team_id = t and (match_id = m or day);
end $$;

-- The helper's screen: the match it's on now, the roster as Live shows it, and every device's plays so the score is right.
create or replace function public.helper_open(c text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare h helper_links; mid text;
begin
  perform code_gate();
  select * into h from helper_links where code = upper(trim(c));
  if h.code is null then perform code_miss(c); return null; end if;
  if h.expires_at < now() then return jsonb_build_object('ended', 'expired'); end if;
  mid := helper_match(h);
  return jsonb_build_object(
    'mode', h.mode, 'name', h.name, 'day', h.day,
    'team', (select jsonb_build_object('name', data->>'name', 'color', data->>'color', 'logo', public_url(data->>'logo')) from records where store = 'teams' and id = h.team_id and not deleted),
    'match', (select jsonb_build_object('id', data->>'id', 'opp', data->>'opp', 'date', data->>'date', 'status', data->>'status', 'kind', data->>'kind',
                                        'bestOf', data->'bestOf', 'setTo', data->'setTo', 'cap', data->'cap')
              from records where store = 'matches' and id = mid and not deleted),
    'logs', coalesce((select jsonb_agg(jsonb_build_object('device', data->>'device', 'events', public_events(data->'events'))) from records
                      where store = 'logs' and team_id = h.team_id and data->>'matchId' = mid and not deleted), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(public_player(data) order by data->>'num') from records
                         where store = 'players' and team_id = h.team_id and not deleted and coalesce((data->>'active')::boolean, true)), '[]'::jsonb),
    'at', now());
end $$;

-- Save the helper's plays for one match: their own log for it (whole list each time), checked play by play.
drop function if exists public.helper_push(text, text, jsonb);
create or replace function public.helper_push(c text, dev text, ev jsonb, m text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare h helper_links; mid text; st text; ok_t text[]; ids text[]; clean jsonb; bad int; ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  perform code_gate();
  select * into h from helper_links where code = upper(trim(c));
  if h.code is null then perform code_miss(c); raise exception 'This helper link isn''t active. Ask the coach for a new one.'; end if;
  if h.expires_at < now() then raise exception 'This helper link has expired. Ask the coach for a new one.'; end if;
  mid := coalesce(m, h.match_id);
  -- a one-match link only adds to its match; an all-day link to the team's matches since it was made
  if mid <> h.match_id and not (h.day and exists (select 1 from records where store = 'matches' and id = mid and team_id = h.team_id and updated_at >= h.created_at)) then
    raise exception 'This helper link is for a different match. Reload the page.';
  end if;
  select data->>'status' into st from records where store = 'matches' and id = mid and team_id = h.team_id and not deleted;
  if st is null then raise exception 'The coach deleted this match.'; end if;
  if st = 'done' then raise exception 'The coach ended this match, so it''s saved. Thanks for tracking!'; end if;
  if dev !~ '^[A-Za-z0-9_-]{6,40}$' then raise exception 'Bad device.'; end if;
  if jsonb_typeof(ev) <> 'array' or jsonb_array_length(ev) > 3000 or length(ev::text) > 400000 then raise exception 'Too many plays for one match.'; end if;
  ok_t := case h.mode
    when 'points' then array['NS', 'UP', 'TP']
    when 'basic' then array['NS', 'UP', 'TP', 'OE', 'OK', 'OA', 'K', 'TA', 'AE', 'SA', 'SE', 'AST', 'BS', 'BA', 'D']
    else array['K', 'TA', 'AE', 'SA', 'SE', 'AST', 'BS', 'BA', 'D'] end;
  ids := array(select id from records where store = 'players' and team_id = h.team_id and not deleted);
  select count(*) into bad from jsonb_array_elements(ev) e
    where jsonb_typeof(e) <> 'object' or not (e->>'t' = any(ok_t)) or coalesce(e->>'id', '') !~ '^[A-Za-z0-9_.:-]{1,40}$'
       or coalesce(e->>'ts', '') !~ '^[0-9]{1,15}$' or (e ? 'p' and not (e->>'p' = any(ids)))
       or (e->>'t' = 'NS' and coalesce(e->>'serve', '') not in ('us', 'them'));
  if bad > 0 then raise exception 'Some plays couldn''t be saved. Reload the page and try again.'; end if;
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', e->>'id', 'ts', (e->>'ts')::bigint, 't', e->>'t', 'p', e->>'p',
           'op', left(e->>'op', 4), 'serve', e->>'serve', 'ns', case when h.mode = 'stats' then true end))), '[]'::jsonb) into clean
    from jsonb_array_elements(ev) e;
  insert into records (store, id, team_id, data, u) values ('logs', mid || '|helper-' || dev, h.team_id,
    jsonb_build_object('id', mid || '|helper-' || dev, 'matchId', mid, 'device', 'helper-' || dev, 'events', clean,
      'by', coalesce(nullif(h.name, ''), 'Stats helper') || ' (helper)', 'job', case h.mode when 'stats' then 'stats' else 'all' end, 'seen', ms), ms)
  on conflict (store, id) do update set data = excluded.data, u = excluded.u, deleted = false where records.team_id = excluded.team_id;
  update helper_links set last_at = now() where code = h.code;
  return jsonb_build_object('saved', jsonb_array_length(clean), 'at', now());
end $$;

-- ---------- growth numbers (version 41): weekly active teams and retention, for the admin page ----------
-- A small daily counter for things that don't leave a lasting row (helper links get replaced and deleted).
create table if not exists public.usage_counts (day date not null, kind text not null, n int not null default 0, primary key (day, kind));
alter table public.usage_counts enable row level security;
revoke all on public.usage_counts from anon, authenticated;
create or replace function public.bump(k text) returns void
language sql security definer set search_path = public as $$
  insert into usage_counts (day, kind, n) values (current_date, k, 1) on conflict (day, kind) do update set n = usage_counts.n + 1
$$;
revoke all on function public.bump(text) from public, anon, authenticated;

-- Week by week: teams that tracked a match (with plays) or held a practice, how many of last week's came back,
-- new teams and accounts, matches tracked, Live followers, announcements and helper links. Admins only.
create or replace function public.admin_growth(weeks int default 12) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare w0 date := date_trunc('week', now())::date - (greatest(4, least(coalesce(weeks, 12), 52)) - 1) * 7;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return (with
    dated as (
      select r.team_id, r.id, r.store, r.data, case when r.data->>'date' ~ '^\d{4}-\d{2}-\d{2}$' then (r.data->>'date')::date end d
      from records r where not r.deleted and r.store in ('matches', 'plans')),
    tracked as (
      select x.team_id, x.d from dated x where x.store = 'matches' and x.d is not null and x.d >= w0 - 7 and x.d <= current_date
        and exists (select 1 from records l where l.store = 'logs' and not l.deleted and l.team_id = x.team_id and l.data->>'matchId' = x.id
                    and jsonb_typeof(l.data->'events') = 'array' and jsonb_array_length(l.data->'events') > 0)),
    practiced as (
      select x.team_id, x.d from dated x where x.store = 'plans' and x.d is not null and x.d >= w0 - 7 and x.d <= current_date
        and (x.data->>'status' = 'done' or (jsonb_typeof(x.data->'attendance') = 'object' and x.data->'attendance' <> '{}'::jsonb))),
    act as (select distinct team_id, date_trunc('week', d)::date wk from (select * from tracked union all select * from practiced) a),
    wks as (select generate_series(w0, date_trunc('week', now())::date, interval '7 days')::date wk)
    select jsonb_build_object('weeks', coalesce(jsonb_agg(jsonb_build_object(
      'week', w.wk,
      'active', (select count(*) from act a where a.wk = w.wk),
      'prev', (select count(*) from act a where a.wk = w.wk - 7),
      'kept', (select count(*) from act a where a.wk = w.wk and exists (select 1 from act b where b.team_id = a.team_id and b.wk = w.wk - 7)),
      'matches', (select count(*) from tracked t where date_trunc('week', t.d)::date = w.wk),
      'newTeams', (select count(*) from teams_cloud t where t.created_at >= w.wk and t.created_at < w.wk + 7),
      'newUsers', (select count(*) from auth.users u where u.created_at >= w.wk and u.created_at < w.wk + 7),
      'followers', (select count(*) from push_subs s where s.created_at >= w.wk and s.created_at < w.wk + 7),
      'posts', (select count(*) from team_posts p where p.created_at >= w.wk and p.created_at < w.wk + 7),
      'helperLinks', coalesce((select sum(n) from usage_counts c where c.kind = 'helper_link' and c.day >= w.wk and c.day < w.wk + 7), 0)
    ) order by w.wk), '[]'::jsonb), 'followersTotal', (select count(*) from push_subs), 'teamsTotal', (select count(*) from teams_cloud), 'at', now()) from wks w);
end $$;
grant execute on function public.admin_growth(int) to authenticated;

-- ---------- version 42: coach roles are for adults; blocking an account ----------
-- The age band a person gave at sign-up, kept where they can't change it (their own account details are theirs to edit).
create table if not exists public.account_age (user_id uuid primary key references auth.users(id) on delete cascade, band text not null, at timestamptz not null default now());
alter table public.account_age enable row level security;
create or replace function public.account_age_keep() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.raw_user_meta_data->>'age' in ('13-17', '18+') then
    insert into account_age (user_id, band) values (new.id, new.raw_user_meta_data->>'age') on conflict (user_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists account_age_keep on auth.users;
create trigger account_age_keep after insert on auth.users for each row execute function public.account_age_keep();
insert into public.account_age (user_id, band)
  select id, raw_user_meta_data->>'age' from auth.users where raw_user_meta_data->>'age' in ('13-17', '18+') on conflict (user_id) do nothing;
create or replace function public.is_minor(uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from account_age where user_id = uid and band = '13-17')
$$;

-- Blocked accounts (testers whose access ended, anyone misusing FloorCall): no team in the cloud opens for them.
create table if not exists public.blocked (user_id uuid primary key references auth.users(id) on delete cascade, why text, at timestamptz not null default now());
alter table public.blocked enable row level security;
create or replace function public.is_blocked(uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocked where user_id = uid)
$$;
create or replace function public.coach_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select not is_blocked(auth.uid()) and not is_minor(auth.uid())
    and (is_admin() or exists (select 1 from coach_verify where user_id = auth.uid() and status = 'approved'))
$$;
create or replace function public.is_member(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select not is_blocked(auth.uid()) and exists (select 1 from members where team_id = t and user_id = auth.uid() and status = 'active');
$$;
create or replace function public.can_edit(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select not is_blocked(auth.uid()) and not is_minor(auth.uid())
    and exists (select 1 from members where team_id = t and user_id = auth.uid() and status = 'active' and role in ('owner', 'coach'));
$$;

-- Coach codes and verification: adults only. Players and families join with a view-only code.
create or replace function public.join_team(invite text) returns text
language plpgsql security definer set search_path = public as $$
declare t text; r text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if is_blocked(auth.uid()) then raise exception 'This account can''t join teams. Contact FloorCall if you think that''s a mistake.'; end if;
  perform code_gate();
  select team_id, role into t, r from invites where code = upper(trim(invite));
  if t is null then perform code_miss(invite); return null; end if;  -- the app says the code doesn't match
  if r <> 'viewer' and is_minor(auth.uid()) then
    raise exception 'Coach accounts are for adults. Ask your coach for the team''s view-only code (players and families).'; end if;
  insert into members (team_id, user_id, role, email, status)
  values (t, auth.uid(), r, (select email from auth.users where id = auth.uid()), case when r = 'viewer' then 'active' else 'pending' end)
  on conflict (team_id, user_id) do nothing;
  return t;
end $$;
create or replace function public.team_decide_member(t text, uid uuid, approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from members where team_id = t and user_id = auth.uid() and role = 'owner' and status = 'active') then
    raise exception 'Only the team''s owner can approve coaches'; end if;
  if approve and is_minor(uid) then raise exception 'That account was opened by someone under 18, so it can''t coach. Give them the view-only code instead.'; end if;
  if approve then update members set status = 'active' where team_id = t and user_id = uid and status = 'pending';
  else delete from members where team_id = t and user_id = uid and status = 'pending'; end if;
end $$;
create or replace function public.coach_request(name text, org text, title text default null, phone text default null) returns text
language plpgsql security definer set search_path = public, auth as $$
declare em text;
begin
  select email into em from auth.users where id = auth.uid();
  if em is null then raise exception 'Sign in first.'; end if;
  if is_minor(auth.uid()) then raise exception 'Coach accounts are for adults. Players and families follow their team with the view-only code from their coach.'; end if;
  if is_blocked(auth.uid()) then raise exception 'This account can''t be verified. Contact FloorCall if you think that''s a mistake.'; end if;
  if length(trim(coalesce(name, ''))) < 2 or length(trim(coalesce(org, ''))) < 2 then raise exception 'Add your name and your school or club.'; end if;
  insert into coach_verify (user_id, email, name, org, title, phone) values (auth.uid(), em, left(trim(name), 80), left(trim(org), 120), left(trim(coalesce(title, '')), 80), left(trim(coalesce(phone, '')), 30))
    on conflict (user_id) do update set name = excluded.name, org = excluded.org, title = excluded.title, phone = excluded.phone, requested_at = now(),
      status = case when coach_verify.status = 'denied' then 'pending' else coach_verify.status end
    where coach_verify.status <> 'approved';
  return (select status from coach_verify where user_id = auth.uid());
end $$;
-- the review list shows how old the account is and the age band it was opened with
create or replace function public.admin_coach_requests() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', v.user_id, 'email', v.email, 'name', v.name, 'org', v.org, 'title', v.title, 'phone', v.phone, 'status', v.status, 'at', v.requested_at,
      'age', (select band from account_age a where a.user_id = v.user_id), 'joined', (select created_at from auth.users u where u.id = v.user_id), 'blocked', is_blocked(v.user_id))
    order by (v.status = 'pending') desc, v.requested_at desc) from coach_verify v), '[]'::jsonb);
end $$;

-- Admins: block or unblock an account by email. Blocking also takes back coach verification; the account and what's on
-- its own devices stay, and unblocking gives back team access (verification has to be granted again).
create or replace function public.admin_block(em text, why text default null, block boolean default true) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid;
begin
  if not is_admin() then raise exception 'Admins only.'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(em));
  if uid is null then raise exception 'No account with that email.'; end if;
  if uid = auth.uid() then raise exception 'You can''t block your own account.'; end if;
  if block then
    insert into blocked (user_id, why) values (uid, left(coalesce(why, ''), 200)) on conflict (user_id) do update set why = excluded.why, at = now();
    update coach_verify set status = 'denied', decided_at = now() where user_id = uid;
  else delete from blocked where user_id = uid; end if;
  return jsonb_build_object('blocked', is_blocked(uid));
end $$;
-- Admins: an account opened as 13-17 that's now an adult (checked by the admin) can coach.
create or replace function public.admin_set_adult(em text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid;
begin
  if not is_admin() then raise exception 'Admins only.'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(em));
  if uid is null then raise exception 'No account with that email.'; end if;
  insert into account_age (user_id, band) values (uid, '18+') on conflict (user_id) do update set band = '18+', at = now();
end $$;

-- ---------- version 43: parent livestreams on FloorCall Live ----------
-- A parent (an adult account opened as a parent) or a guardian the coaches approved can go live from their phone during
-- a match; signed-in followers of the team watch it under the scoreboard. Video goes through Cloudflare Stream (WebRTC,
-- nothing recorded); the "stream" edge function opens and closes the stream there. Every team has a monthly cap on
-- minutes watched (FloorCall pays for them), counted a minute at a time by each viewer.
create table if not exists public.stream_settings (team_id text primary key references public.teams_cloud(id) on delete cascade,
  enabled boolean not null default true, cap int not null default 3000);
create table if not exists public.stream_sessions (id uuid primary key default gen_random_uuid(), team_id text not null references public.teams_cloud(id) on delete cascade,
  match_id text not null, user_id uuid not null references auth.users(id) on delete cascade, input_uid text not null, whep text not null,
  started_at timestamptz not null default now(), alive_at timestamptz not null default now(), ended_at timestamptz);
create index if not exists stream_sessions_live on public.stream_sessions (team_id, match_id) where ended_at is null;
create table if not exists public.stream_usage (team_id text not null references public.teams_cloud(id) on delete cascade, month date not null, minutes int not null default 0, primary key (team_id, month));
create table if not exists public.stream_beats (session_id uuid not null references public.stream_sessions(id) on delete cascade, user_id uuid not null, at timestamptz not null default now(), primary key (session_id, user_id));
create table if not exists public.stream_guardians (team_id text not null references public.teams_cloud(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved')), asked_at timestamptz not null default now(), primary key (team_id, user_id));
alter table public.stream_settings enable row level security; alter table public.stream_sessions enable row level security;
alter table public.stream_usage enable row level security; alter table public.stream_beats enable row level security; alter table public.stream_guardians enable row level security;

create or replace function public.stream_team(code text) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select team_id from live_shares where live_shares.code = upper(trim(stream_team.code))), (select team_id from season_shares where season_shares.code = upper(trim(stream_team.code))))
$$;
create or replace function public.stream_used(t text) returns int language sql stable security definer set search_path = public as $$
  select coalesce((select minutes from stream_usage where team_id = t and month = date_trunc('month', now())::date), 0)
$$;
-- a stream counts as live while its phone checks in (every 30 s); a phone that died or lost signal drops off after 90 s
create or replace function public.stream_live(t text, mid text) returns public.stream_sessions language sql stable security definer set search_path = public as $$
  select * from stream_sessions where team_id = t and match_id = mid and ended_at is null and alive_at > now() - interval '90 seconds' order by started_at desc limit 1
$$;
/** Who may stream for this team: an adult, not blocked, who is a parent, an approved guardian, or one of the team's coaches. */
create or replace function public.stream_who(t text) returns text language plpgsql stable security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then return 'sign-in'; end if;
  if is_blocked(auth.uid()) then return 'blocked'; end if;
  if is_minor(auth.uid()) then return 'adult'; end if;
  if exists (select 1 from members where team_id = t and user_id = auth.uid() and status = 'active' and role in ('owner', 'coach')) then return 'ok'; end if;
  if exists (select 1 from stream_guardians where team_id = t and user_id = auth.uid() and status = 'approved') then return 'ok'; end if;
  if (select raw_user_meta_data->>'kind' from auth.users where id = auth.uid()) = 'parent' and exists (select 1 from account_age where user_id = auth.uid() and band = '18+') then return 'ok'; end if;
  return 'guardian';
end $$;
/** What a Live page needs: is there a stream for this match, may this person watch it (and the address to watch), may they go live. */
create or replace function public.stream_check(code text, mid text) returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
declare t text := stream_team(code); st stream_settings; s stream_sessions; used int; who text;
begin
  if t is null then return jsonb_build_object('ok', false); end if;
  select * into st from stream_settings where team_id = t;
  if st.team_id is null then st.enabled := true; st.cap := 3000; end if;
  used := stream_used(t); s := stream_live(t, mid); who := stream_who(t);
  return jsonb_build_object('ok', true, 'enabled', st.enabled, 'full', used >= st.cap,
    'live', s.id is not null, 'by', case when s.id is not null then (select coalesce(nullif(raw_user_meta_data->>'name', ''), 'A parent') from auth.users where id = s.user_id) end,
    'mine', s.id is not null and s.user_id = auth.uid(),
    'id', case when s.user_id = auth.uid() or (s.id is not null and auth.uid() is not null and not is_blocked(auth.uid()) and used < st.cap) then s.id end,
    -- the address to watch goes only to signed-in followers (not blocked), and not once the month's minutes are used up
    'whep', case when s.id is not null and auth.uid() is not null and not is_blocked(auth.uid()) and used < st.cap then s.whep end,
    'watch', case when auth.uid() is null then 'sign-in' when is_blocked(auth.uid()) then 'blocked' when used >= st.cap then 'full' else 'ok' end,
    'stream', case when not st.enabled then 'off' when used >= st.cap then 'full' when s.id is not null and s.user_id <> auth.uid() then 'taken' else who end,
    'asked', exists (select 1 from stream_guardians g where g.team_id = t and g.user_id = auth.uid() and g.status = 'pending'),
    'team', case when who = 'ok' then t end);
end $$;
/** A viewer's minute: counted once a minute per viewer per stream (more often is ignored). */
create or replace function public.stream_beat(sid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare s stream_sessions; n int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into s from stream_sessions where id = sid and ended_at is null; if s.id is null then return jsonb_build_object('live', false); end if;
  update stream_beats set at = now() where session_id = sid and user_id = auth.uid() and at < now() - interval '50 seconds';
  get diagnostics n = row_count;
  if n = 0 and not exists (select 1 from stream_beats where session_id = sid and user_id = auth.uid()) then insert into stream_beats (session_id, user_id) values (sid, auth.uid()); n := 1; end if;
  if n > 0 then insert into stream_usage (team_id, month, minutes) values (s.team_id, date_trunc('month', now())::date, 1)
    on conflict (team_id, month) do update set minutes = stream_usage.minutes + 1; end if;
  return jsonb_build_object('live', true, 'full', stream_used(s.team_id) >= coalesce((select cap from stream_settings where team_id = s.team_id), 3000));
end $$;
/** The streaming phone checks in; returns whether to keep going (the coach can stop it, the cap can run out). */
create or replace function public.stream_alive(sid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare s stream_sessions;
begin
  select * into s from stream_sessions where id = sid and user_id = auth.uid();
  if s.id is null or s.ended_at is not null then return jsonb_build_object('go', false, 'why', 'stopped'); end if;
  if stream_used(s.team_id) >= coalesce((select cap from stream_settings where team_id = s.team_id), 3000) then return jsonb_build_object('go', false, 'why', 'full'); end if;
  if not coalesce((select enabled from stream_settings where team_id = s.team_id), true) then return jsonb_build_object('go', false, 'why', 'off'); end if;
  update stream_sessions set alive_at = now() where id = sid;
  return jsonb_build_object('go', true);
end $$;
/** Someone who isn't a parent account (a grandparent, a guardian) asks the coaches to let them stream. */
create or replace function public.stream_guardian_ask(code text) returns text language plpgsql security definer set search_path = public as $$
declare t text := stream_team(code);
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if t is null then raise exception 'That team code doesn''t match a team.'; end if;
  if is_minor(auth.uid()) then raise exception 'Streaming is for adults.'; end if;
  insert into stream_guardians (team_id, user_id) values (t, auth.uid()) on conflict (team_id, user_id) do nothing;
  return (select status from stream_guardians where team_id = t and user_id = auth.uid());
end $$;
/** The coaches' view: on or off, this month's minutes against the cap, who asked to stream, and any stream that's live. */
create or replace function public.stream_admin(t text) returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not can_edit(t) then raise exception 'Coaches only'; end if;
  return jsonb_build_object('enabled', coalesce((select enabled from stream_settings where team_id = t), true), 'cap', coalesce((select cap from stream_settings where team_id = t), 3000),
    'used', stream_used(t),
    'guardians', coalesce((select jsonb_agg(jsonb_build_object('user_id', g.user_id, 'status', g.status, 'email', u.email, 'name', u.raw_user_meta_data->>'name', 'at', g.asked_at) order by g.status, g.asked_at desc)
      from stream_guardians g join auth.users u on u.id = g.user_id where g.team_id = t), '[]'::jsonb),
    'live', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'match_id', s.match_id, 'by', coalesce(nullif(u.raw_user_meta_data->>'name', ''), u.email), 'since', s.started_at))
      from stream_sessions s join auth.users u on u.id = s.user_id where s.team_id = t and s.ended_at is null and s.alive_at > now() - interval '90 seconds'), '[]'::jsonb));
end $$;
create or replace function public.stream_set(t text, on_ boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not can_edit(t) then raise exception 'Coaches only'; end if;
  insert into stream_settings (team_id, enabled) values (t, on_) on conflict (team_id) do update set enabled = excluded.enabled;
  -- turning it off stops what's live (the phones are told on their next check-in)
  if not on_ then update stream_sessions set ended_at = now() where team_id = t and ended_at is null; end if;
end $$;
create or replace function public.stream_guardian_decide(t text, uid uuid, approve boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not can_edit(t) then raise exception 'Coaches only'; end if;
  if approve then update stream_guardians set status = 'approved' where team_id = t and user_id = uid;
  else delete from stream_guardians where team_id = t and user_id = uid; end if;
end $$;
/** A coach stops a stream (the edge function also closes it at Cloudflare when it runs next). */
create or replace function public.stream_stop(sid uuid) returns void language plpgsql security definer set search_path = public as $$
declare s stream_sessions;
begin
  select * into s from stream_sessions where id = sid;
  if s.id is null then return; end if;
  if s.user_id <> auth.uid() and not can_edit(s.team_id) then raise exception 'Only the person streaming or the team''s coaches can stop it.'; end if;
  update stream_sessions set ended_at = now() where id = sid and ended_at is null;
  delete from stream_beats where session_id = sid; -- who watched isn't kept once it's over
end $$;
create or replace function public.admin_stream_cap(t text, cap_ int) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only.'; end if;
  insert into stream_settings (team_id, cap) values (t, greatest(0, cap_)) on conflict (team_id) do update set cap = excluded.cap;
end $$;

-- ---------- version 45: plans and billing (built; off until the app's BILLING flag is turned on) ----------
-- Stripe is the record of who paid. The `billing` edge function opens Stripe Checkout and the Stripe customer portal;
-- the `billing-webhook` function hears from Stripe and calls billing_apply, the only thing that writes a plan.
-- Nobody can give themselves a plan from the app: these tables have row security on and no policies, the writers
-- are server-only, and the app reads plans through my_billing().
create table if not exists public.billing_customers (user_id uuid primary key references auth.users(id) on delete cascade, customer text not null unique, created_at timestamptz not null default now());
create table if not exists public.subscriptions (id text primary key, user_id uuid references auth.users(id) on delete set null, customer text,
  plan text not null check (plan in ('team', 'club', 'player', 'trainer')), period text check (period in ('month', 'year')), status text not null,
  quantity int not null default 1, teams text[] not null default '{}', period_end timestamptz, cancel_at_end boolean not null default false, updated_at timestamptz not null default now());
create table if not exists public.team_plans (team_id text primary key references public.teams_cloud(id) on delete cascade,
  plan text not null check (plan in ('team', 'club')), paid_until date not null, sub_id text not null, updated_at timestamptz not null default now());
create table if not exists public.user_plans (user_id uuid not null references auth.users(id) on delete cascade, plan text not null check (plan in ('player', 'trainer')),
  paid_until date not null, sub_id text not null, updated_at timestamptz not null default now(), primary key (user_id, plan));
create table if not exists public.billing_events (id text primary key, at timestamptz not null default now()); -- Stripe events already handled (Stripe can send one twice)
alter table public.billing_customers enable row level security; alter table public.subscriptions enable row level security;
alter table public.team_plans enable row level security; alter table public.user_plans enable row level security; alter table public.billing_events enable row level security;

/** Server only: the Stripe customer for an account, or null. */
create or replace function public.billing_customer(uid uuid) returns text language sql stable security definer set search_path = public as $$
  select customer from billing_customers where user_id = uid
$$;
create or replace function public.billing_customer_set(uid uuid, cust text) returns void language sql security definer set search_path = public as $$
  insert into billing_customers (user_id, customer) values (uid, cust) on conflict (user_id) do nothing
$$;
/** Server only: once per Stripe event. True the first time, false after. */
create or replace function public.billing_event_once(eid text) returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into billing_events (id) values (eid);
  return true;
exception when unique_violation then return false;
end $$;

/** Server only: a subscription as Stripe says it is now. Paying (active, trialing, or past due while Stripe retries,
 * with a week's grace) covers its teams or its person through the end of the period; anything else ends the cover it
 * gave. A team covered by two subscriptions keeps the later date. */
create or replace function public.billing_apply(sub jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  sid text := sub->>'id'; pl text := sub->>'plan'; st text := coalesce(sub->>'status', 'incomplete');
  u uuid := nullif(sub->>'user_id', '')::uuid; ends timestamptz := (sub->>'period_end')::timestamptz;
  ts text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(sub->'teams', '[]')) x), '{}');
  paying boolean; until date; n int := 0;
begin
  if sid is null or pl not in ('team', 'club', 'player', 'trainer') then raise exception 'Not a FloorCall subscription.'; end if;
  insert into subscriptions (id, user_id, customer, plan, period, status, quantity, teams, period_end, cancel_at_end, updated_at)
    values (sid, u, sub->>'customer', pl, sub->>'period', st, greatest(1, coalesce((sub->>'quantity')::int, 1)), ts, ends, coalesce((sub->>'cancel_at_end')::boolean, false), now())
    on conflict (id) do update set user_id = coalesce(excluded.user_id, subscriptions.user_id), customer = coalesce(excluded.customer, subscriptions.customer),
      plan = excluded.plan, period = excluded.period, status = excluded.status, quantity = excluded.quantity,
      teams = case when cardinality(excluded.teams) > 0 then excluded.teams else subscriptions.teams end,
      period_end = excluded.period_end, cancel_at_end = excluded.cancel_at_end, updated_at = now();
  select teams, user_id into ts, u from subscriptions where id = sid;
  paying := st in ('active', 'trialing', 'past_due') and ends is not null;
  until := ((case when st = 'past_due' then ends + interval '7 days' else ends end) at time zone 'UTC')::date; -- Stripe's dates are UTC
  -- what this subscription covered before and no longer does
  delete from team_plans where sub_id = sid and (not paying or team_id <> all(ts));
  delete from user_plans where sub_id = sid and not paying;
  if paying then
    if pl in ('team', 'club') then
      insert into team_plans (team_id, plan, paid_until, sub_id)
        select t, pl, until, sid from unnest(ts) t where exists (select 1 from teams_cloud where id = t)
        on conflict (team_id) do update set plan = excluded.plan, paid_until = excluded.paid_until, sub_id = excluded.sub_id, updated_at = now()
        where team_plans.sub_id = excluded.sub_id or team_plans.paid_until <= excluded.paid_until;
      get diagnostics n = row_count;
    elsif u is not null then
      insert into user_plans (user_id, plan, paid_until, sub_id) values (u, pl, until, sid)
        on conflict (user_id, plan) do update set paid_until = excluded.paid_until, sub_id = excluded.sub_id, updated_at = now()
        where user_plans.sub_id = excluded.sub_id or user_plans.paid_until <= excluded.paid_until;
      get diagnostics n = row_count;
    end if;
  end if;
  return jsonb_build_object('paying', paying, 'until', until, 'covered', n);
end $$;

/** Whether the person calling may buy a plan for these teams: a verified adult coach of each one. Club plans are for
 * 4 teams or more. Used by the billing function, as the person calling. */
create or replace function public.billing_can_buy(pl text, ts text[]) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'why', 'sign-in'); end if;
  if is_blocked(auth.uid()) then return jsonb_build_object('ok', false, 'why', 'blocked'); end if;
  if is_minor(auth.uid()) then return jsonb_build_object('ok', false, 'why', 'adult'); end if;
  if pl in ('team', 'club') then
    if cardinality(ts) = 0 or (pl = 'team' and cardinality(ts) <> 1) or (pl = 'club' and cardinality(ts) < 4) then return jsonb_build_object('ok', false, 'why', 'teams'); end if;
    if exists (select 1 from unnest(ts) t where not can_edit(t)) then return jsonb_build_object('ok', false, 'why', 'coach'); end if;
    if exists (select 1 from team_plans where team_id = any(ts) and paid_until >= current_date) then return jsonb_build_object('ok', false, 'why', 'covered'); end if;
  elsif pl in ('player', 'trainer') then
    if exists (select 1 from user_plans where user_id = auth.uid() and plan = pl and paid_until >= current_date) then return jsonb_build_object('ok', false, 'why', 'covered'); end if;
  else return jsonb_build_object('ok', false, 'why', 'plan');
  end if;
  return jsonb_build_object('ok', true, 'uid', auth.uid(), 'email', (select email from auth.users where id = auth.uid()));
end $$;

/** What the person calling has: plans on their teams (any member sees them, so players and families are covered),
 * their own Player or Trainer plan, and the subscriptions they pay for. */
create or replace function public.my_billing() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'teams', coalesce((select jsonb_agg(jsonb_build_object('team', p.team_id, 'plan', p.plan, 'until', p.paid_until)) from team_plans p where is_member(p.team_id)), '[]'),
    'me', coalesce((select jsonb_agg(jsonb_build_object('plan', p.plan, 'until', p.paid_until)) from user_plans p where p.user_id = auth.uid()), '[]'),
    'subs', coalesce((select jsonb_agg(jsonb_build_object('plan', s.plan, 'period', s.period, 'status', s.status, 'until', s.period_end, 'cancel', s.cancel_at_end, 'quantity', s.quantity, 'teams', s.teams) order by s.updated_at desc) from subscriptions s where s.user_id = auth.uid()), '[]'),
    'customer', exists (select 1 from billing_customers where user_id = auth.uid()))
$$;

/** Admins: the plans in force, for the admin page. */
create or replace function public.admin_billing() returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not is_admin() then raise exception 'Admins only.'; end if;
  return jsonb_build_object(
    'teams', (select count(*) from team_plans where paid_until >= current_date),
    'people', (select count(*) from user_plans where paid_until >= current_date),
    'subs', coalesce((select jsonb_agg(jsonb_build_object('plan', s.plan, 'period', s.period, 'status', s.status, 'until', s.period_end, 'teams', cardinality(s.teams), 'email', u.email) order by s.updated_at desc)
      from (select * from subscriptions order by updated_at desc limit 200) s left join auth.users u on u.id = s.user_id), '[]'));
end $$;

-- ---------- hardening (version 28): least privilege, re-applied every time this file runs ----------
-- Postgres lets everyone run every function, and Supabase hands anon and authenticated every table, by default.
-- Row security already guards the tables; this takes the defaults away as well and gives back exactly what each role uses.
-- Anyone (no account): the public pages only.
revoke execute on all functions in schema public from public, anon;
grant execute on function public.watch(text), public.season_view(text), public.recruit_view(text), public.recruit_seen(text),
  public.recruit_board(text), public.beach_view(text), public.schema_version(), public.server_time(),
  public.lesson_public(text), public.lesson_signup(text, text, text, text), public.support_send(text, text, text, text, text, text),
  public.helper_open(text), public.helper_push(text, text, jsonb, text), public.stream_check(text, text) to anon;
-- ---------- benchmarks: teams that opt in share season totals (team rates only, no names, no players) ----------
-- Nobody reads another team's row: bench_get returns percentiles for a level group, and only once 15+ teams share.
create table if not exists public.bench_totals (
  team_id text primary key references public.teams_cloud(id) on delete cascade,
  bucket text not null check (bucket ~ '^(club1[2-8]|hs-v|hs-jv|hs-fr|ms|college)-[gbc]$'),
  season text not null check (length(season) <= 40),
  sets int not null check (sets between 0 and 2000),
  m jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.bench_totals enable row level security; -- no policies on purpose
create index if not exists bench_totals_bucket on public.bench_totals (bucket, updated_at);

create or replace function public.bench_submit(t text, b text, ss text, n int, m jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare k text; v jsonb; clean jsonb := '{}'::jsonb;
begin
  if not public.can_edit(t) then raise exception 'Only the team''s coaches can share its totals.'; end if;
  if b !~ '^(club1[2-8]|hs-v|hs-jv|hs-fr|ms|college)-[gbc]$' then raise exception 'Unknown level.'; end if;
  if n is null or n < 0 or n > 2000 then raise exception 'Bad set count.'; end if;
  -- only known numbers, in sane ranges
  for k, v in select * from jsonb_each(coalesce(m, '{}'::jsonb)) loop
    if jsonb_typeof(v) <> 'number' then continue; end if;
    if k in ('hitting') and (v::numeric between -1 and 1) then clean := clean || jsonb_build_object(k, v);
    elsif k in ('killPct','sideOut','earnedSO','pointScoring','serveIn','digSuccess') and (v::numeric between 0 and 1) then clean := clean || jsonb_build_object(k, v);
    elsif k = 'passAvg' and (v::numeric between 0 and 3) then clean := clean || jsonb_build_object(k, v);
    elsif k in ('aceErr','kps','aps','bps','dps','eps') and (v::numeric between 0 and 40) then clean := clean || jsonb_build_object(k, v);
    end if;
  end loop;
  insert into bench_totals (team_id, bucket, season, sets, m, updated_at) values (t, b, left(coalesce(ss, ''), 40), n, clean, now())
  on conflict (team_id) do update set bucket = excluded.bucket, season = excluded.season, sets = excluded.sets, m = excluded.m, updated_at = now();
end $$;

create or replace function public.bench_stop(t text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit(t) then raise exception 'Only the team''s coaches can change this.'; end if;
  delete from bench_totals where team_id = t;
end $$;

-- percentiles per number for one level group; nothing until 15 teams with 12+ sets this year have shared
create or replace function public.bench_get(b text)
returns jsonb language sql stable security definer set search_path = public as $$
  with g as (select m from bench_totals where bucket = b and sets >= 12 and updated_at > now() - interval '400 days'),
  n as (select count(*) c from g),
  k as (select key, (value)::numeric v from g, jsonb_each(g.m) where jsonb_typeof(value) = 'number')
  select case when (select c from n) < 15 then jsonb_build_object('n', (select c from n)) else jsonb_build_object('n', (select c from n), 'm', coalesce((
    select jsonb_object_agg(key, jsonb_build_object('n', cnt, 'p10', p[1], 'p25', p[2], 'p50', p[3], 'p75', p[4], 'p90', p[5]))
    from (select key, count(*) cnt, percentile_cont(array[0.1, 0.25, 0.5, 0.75, 0.9]) within group (order by v) p from k group by key having count(*) >= 15) x), '{}'::jsonb)) end
$$;

-- ---------- tournament schedules from AES or SportWrench: what the "tourney" edge function last read, for alerts when it changes ----------
-- Only the function (service role) reads or writes it: coaches turn alerts on through the function, which checks can_edit.
create table if not exists public.tourney_watch (
  team_id text not null references public.teams_cloud(id) on delete cascade,
  tournament_id text not null,
  src text not null default 'aes' check (src in ('aes', 'sw')), -- AES or SportWrench (OTTO EVENT)
  key text not null check (key ~ '^[A-Za-z0-9_=-]{4,200}$'),
  division text not null check (division ~ '^-?[0-9]{1,12}$'),
  aes_team text not null check (aes_team ~ '^-?[0-9]{1,12}$'),
  start date not null,
  until date not null,
  base text not null default '',
  snapshot jsonb,
  changes jsonb not null default '[]'::jsonb,
  created_by uuid,
  checked_at timestamptz,
  changed_at timestamptz,
  primary key (team_id, tournament_id)
);
-- added after version 46 first went out: safe to run again
alter table public.tourney_watch add column if not exists src text not null default 'aes' check (src in ('aes', 'sw'));
alter table public.tourney_watch enable row level security; -- no policies on purpose
create index if not exists tourney_watch_days on public.tourney_watch (start, until);

revoke all on function public.bench_submit(text, text, text, int, jsonb), public.bench_stop(text), public.bench_get(text) from public, anon;
-- Signed in: every function (each checks who is calling), except the server-only AI counter.
grant execute on all functions in schema public to authenticated;
revoke execute on function public.ai_bump(uuid), public.code_key(), public.code_gate(), public.code_miss(text), public.ai_limit_for(uuid), public.error_digest(int), public.ops_digest(), public.ops_cleanup(), public.transfer_team_to(text, uuid),
  public.billing_customer(uuid), public.billing_customer_set(uuid, text), public.billing_event_once(text), public.billing_apply(jsonb) from authenticated;
-- the edge functions' server role keeps what they need (Supabase grants this by default; said out loud so it can't be lost)
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ai_bump(uuid), public.ai_limit_for(uuid), public.is_blocked(uuid),
      public.billing_customer(uuid), public.billing_customer_set(uuid, text), public.billing_event_once(text), public.billing_apply(jsonb) to service_role;
    grant usage on schema public to service_role;
    grant select, insert, update on public.stream_sessions to service_role;
    grant select, insert, update, delete on public.tourney_watch to service_role;
    grant select, insert, update, delete on public.bench_totals to service_role;
  end if;
end $$;
-- Functions added later start closed to anyone without an account.
alter default privileges in schema public revoke execute on functions from public, anon;
-- Tables: no account needed only to send a crash report; everything else goes through the functions above.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant insert on public.app_errors to anon;
grant usage on sequence public.app_errors_id_seq to anon;
-- Uploaded pictures and film: anyone can open a file by its link (they're on public pages), but listing a bucket's
-- contents is for the team's own staff. Uploads need read access to replace a file, so staff keep it.
do $do$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    drop policy if exists "media read" on storage.objects;
    create policy "media read" on storage.objects for select to authenticated using (bucket_id = 'media' and public.is_member((storage.foldername(name))[1]));
    drop policy if exists "film read" on storage.objects;
    create policy "film read" on storage.objects for select to authenticated using (bucket_id = 'film' and public.is_member((storage.foldername(name))[1]));
  end if;
end $do$;
