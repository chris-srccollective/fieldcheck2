-- Brushline Groups Phase 1: buddy groups + tournaments on one system.
-- Design: docs/GROUPS.md. Private groups only; no public/county board; NO lat/lon anywhere.
-- Run once in the Supabase SQL editor (or `supabase db push`). Safe to re-run:
-- tables use IF NOT EXISTS and policies/functions are dropped/recreated.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default 'Hunter' check (char_length(display_name) between 1 and 40),
  avatar_url text,
  home_county text,
  legacy_phone_id text,           -- carries over Pro entitlement / usage allowance
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id),
  name text not null check (char_length(name) between 1 and 60),
  description text check (char_length(description) <= 500),
  kind text not null default 'casual' check (kind in ('casual', 'tournament')),
  join_policy text not null default 'invite'
    check (join_policy in ('invite', 'invite_approval', 'open_approval')),
  entry_approval text not null default 'auto' check (entry_approval in ('auto', 'organizer')),
  starts_at timestamptz,
  ends_at timestamptz,
  season_label text,
  scoring text not null default 'brushline'
    check (scoring in ('brushline', 'points', 'spread', 'weight', 'mixed')),
  require_measured boolean not null default false,
  scoreboard_per_user boolean not null default true,
  max_members int check (max_members is null or max_members > 0),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create table if not exists public.memberships (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  status text not null default 'active' check (status in ('active', 'pending', 'removed', 'left')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  code text not null unique,      -- stored normalized: 8 chars, no hyphen (XXXX-XXXX shown in UI)
  created_by uuid not null references public.profiles (id),
  expires_at timestamptz,
  max_uses int check (max_uses is null or max_uses > 0),
  uses int not null default 0,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.divisions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  deer_class text not null default 'any' check (deer_class in ('buck', 'doe', 'any')),
  weapon text,
  age_class text not null default 'any' check (age_class in ('adult', 'youth', 'any')),
  score_type text not null default 'brushline_photo'
    check (score_type in ('brushline_photo', 'brushline_measured', 'points', 'spread_in', 'weight_lb')),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.entries (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  division_id uuid not null references public.divisions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('harvest', 'trailcam', 'sighting')),
  photo_path text,                -- storage key in entry-photos bucket, never a public URL
  thumb_path text,
  species text,
  deer_class text check (deer_class in ('buck', 'doe', 'unknown')),
  points_left int check (points_left is null or points_left between 0 and 30),
  points_right int check (points_right is null or points_right between 0 and 30),
  spread_in numeric check (spread_in is null or spread_in between 0 and 60),
  spread_source text check (spread_source in ('photo', 'tape', 'dots')),
  weight_lb numeric check (weight_lb is null or weight_lb between 0 and 600),
  weight_source text check (weight_source in ('scale', 'girth', 'photo')),
  brushline_score numeric check (brushline_score is null or brushline_score between 0 and 100),
  score_confidence text check (score_confidence in ('high', 'medium', 'low')),
  score_version int not null default 1,
  county_name text,               -- opt-in, county only, never lat/lon
  taken_at timestamptz,           -- EXIF capture time (GPS stripped client/server-side)
  submitted_at timestamptz not null default now(),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'removed')),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  client_entry_id text,           -- local SQLite id, dedupe on re-share
  unique (group_id, user_id, client_entry_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  entry_id uuid references public.entries (id) on delete set null,
  reported_user_id uuid references public.profiles (id) on delete set null,
  reason text not null check (char_length(reason) between 1 and 200),
  detail text check (char_length(detail) <= 2000),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (entry_id is not null or reported_user_id is not null)
);

create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create index if not exists memberships_user_idx on public.memberships (user_id, status);
create index if not exists entries_group_status_idx on public.entries (group_id, status, brushline_score desc);
create index if not exists entries_user_idx on public.entries (user_id);
create index if not exists invites_group_idx on public.invites (group_id);
create index if not exists divisions_group_idx on public.divisions (group_id, sort_order);
create index if not exists reports_status_idx on public.reports (status, created_at);

-- ---------------------------------------------------------------------------
-- Helper functions (security definer so RLS policies can use them without
-- recursion; they only ever answer about auth.uid()).
-- ---------------------------------------------------------------------------

create or replace function public.is_member(p_group_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships
    where group_id = p_group_id and user_id = auth.uid() and status = 'active'
  );
$$;

create or replace function public.is_admin(p_group_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships
    where group_id = p_group_id and user_id = auth.uid()
      and status = 'active' and role in ('owner', 'admin')
  );
$$;

-- True when the caller and p_user share at least one active group.
create or replace function public.shares_group(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_user_id = auth.uid() or exists (
    select 1
    from public.memberships mine
    join public.memberships theirs on theirs.group_id = mine.group_id
    where mine.user_id = auth.uid() and mine.status = 'active'
      and theirs.user_id = p_user_id and theirs.status = 'active'
  );
$$;

create or replace function public.safe_uuid(p text)
returns uuid language plpgsql immutable as $$
begin
  return p::uuid;
exception when others then
  return null;
end;
$$;

-- Unambiguous alphabet (no 0/O/1/I/L): 8 chars, shown as XXXX-XXXX.
create or replace function public.generate_invite_code()
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text;
begin
  loop
    v_code := '';
    for i in 1..8 loop
      v_code := v_code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.invites where invites.code = v_code);
  end loop;
  return v_code;
end;
$$;

create or replace function public.normalize_invite_code(p_code text)
returns text language sql immutable as $$
  select upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- Creates a group + owner membership + default division + first invite.
-- Tournament = same system with rules on: organizer entry approval and
-- invite+approval joining by default; casual = invite is in, entries auto-approve.
create or replace function public.create_group(
  p_name text,
  p_kind text default 'casual',
  p_description text default null,
  p_starts_at timestamptz default null,
  p_ends_at timestamptz default null,
  p_season_label text default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_group public.groups;
  v_division_id uuid;
  v_code text;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if p_kind not in ('casual', 'tournament') then raise exception 'invalid group kind'; end if;
  if char_length(trim(coalesce(p_name, ''))) = 0 then raise exception 'group name required'; end if;

  insert into public.profiles (id) values (v_uid) on conflict (id) do nothing;

  insert into public.groups (owner_id, name, description, kind, join_policy, entry_approval,
                             starts_at, ends_at, season_label)
  values (v_uid, trim(p_name), p_description, p_kind,
          case when p_kind = 'tournament' then 'invite_approval' else 'invite' end,
          case when p_kind = 'tournament' then 'organizer' else 'auto' end,
          p_starts_at, p_ends_at, p_season_label)
  returning * into v_group;

  insert into public.memberships (group_id, user_id, role, status)
  values (v_group.id, v_uid, 'owner', 'active');

  insert into public.divisions (group_id, name, deer_class, score_type)
  values (v_group.id,
          case when p_kind = 'tournament' then 'Open Buck' else 'All deer' end,
          case when p_kind = 'tournament' then 'buck' else 'any' end,
          'brushline_photo')
  returning id into v_division_id;

  v_code := public.generate_invite_code();
  insert into public.invites (group_id, code, created_by) values (v_group.id, v_code, v_uid);

  return jsonb_build_object(
    'group_id', v_group.id, 'name', v_group.name, 'kind', v_group.kind,
    'division_id', v_division_id, 'invite_code', v_code
  );
end;
$$;

-- Preview for an invite code (landing page / join screen): name + size only.
create or replace function public.preview_invite(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_invite public.invites;
  v_group public.groups;
begin
  select * into v_invite from public.invites
  where code = public.normalize_invite_code(p_code);
  if not found or v_invite.revoked_at is not null
     or (v_invite.expires_at is not null and v_invite.expires_at < now())
     or (v_invite.max_uses is not null and v_invite.uses >= v_invite.max_uses) then
    return null;
  end if;
  select * into v_group from public.groups where id = v_invite.group_id;
  if not found or v_group.archived_at is not null then return null; end if;
  return jsonb_build_object(
    'group_id', v_group.id, 'name', v_group.name, 'kind', v_group.kind,
    'member_count', (select count(*) from public.memberships
                     where group_id = v_group.id and status = 'active')
  );
end;
$$;

-- Redeems an invite code: validates expiry/uses/revocation, creates (or
-- reactivates) the membership. Status is 'pending' when the group requires
-- organizer approval to join, otherwise 'active'.
create or replace function public.redeem_invite(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.invites;
  v_group public.groups;
  v_existing public.memberships;
  v_status text;
  v_members int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;

  select * into v_invite from public.invites
  where code = public.normalize_invite_code(p_code)
  for update;
  if not found then raise exception 'invite code not found'; end if;
  if v_invite.revoked_at is not null then raise exception 'invite code revoked'; end if;
  if v_invite.expires_at is not null and v_invite.expires_at < now() then
    raise exception 'invite code expired';
  end if;
  if v_invite.max_uses is not null and v_invite.uses >= v_invite.max_uses then
    raise exception 'invite code has no uses left';
  end if;

  select * into v_group from public.groups where id = v_invite.group_id;
  if not found or v_group.archived_at is not null then raise exception 'group not available'; end if;

  insert into public.profiles (id) values (v_uid) on conflict (id) do nothing;

  select * into v_existing from public.memberships
  where group_id = v_group.id and user_id = v_uid;
  if found then
    if v_existing.status = 'removed' then raise exception 'you were removed from this group'; end if;
    if v_existing.status in ('active', 'pending') then
      return jsonb_build_object('group_id', v_group.id, 'name', v_group.name,
                                'kind', v_group.kind, 'status', v_existing.status,
                                'already_member', true);
    end if;
    -- status = 'left': fall through and reactivate below.
  end if;

  if v_group.max_members is not null then
    select count(*) into v_members from public.memberships
    where group_id = v_group.id and status = 'active';
    if v_members >= v_group.max_members then raise exception 'group is full'; end if;
  end if;

  v_status := case when v_group.join_policy = 'invite' then 'active' else 'pending' end;

  insert into public.memberships (group_id, user_id, role, status)
  values (v_group.id, v_uid, 'member', v_status)
  on conflict (group_id, user_id)
  do update set status = excluded.status, role = 'member', joined_at = now();

  update public.invites set uses = uses + 1 where id = v_invite.id;

  return jsonb_build_object('group_id', v_group.id, 'name', v_group.name,
                            'kind', v_group.kind, 'status', v_status,
                            'already_member', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Auto-create a profile on signup.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id,
          coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''),
                   nullif(new.raw_user_meta_data ->> 'full_name', ''),
                   nullif(new.raw_user_meta_data ->> 'name', ''),
                   'Hunter'))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Entries: division must belong to the group; status is decided server-side
-- (auto-approve in casual groups, pending where the organizer approves).
create or replace function public.entries_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_approval text;
begin
  if not exists (select 1 from public.divisions
                 where id = new.division_id and group_id = new.group_id) then
    raise exception 'division does not belong to group';
  end if;
  select entry_approval into v_approval from public.groups where id = new.group_id;
  new.status := case when v_approval = 'auto' then 'approved' else 'pending' end;
  new.submitted_at := coalesce(new.submitted_at, now());
  return new;
end;
$$;

drop trigger if exists entries_before_insert on public.entries;
create trigger entries_before_insert
  before insert on public.entries
  for each row execute function public.entries_before_insert();

-- Membership guard: non-admins can only leave (status -> 'left') or rejoin
-- flows handled by redeem_invite; they can never change roles. Admins cannot
-- demote/remove the owner.
create or replace function public.memberships_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;  -- service role / RPC internals
  if public.is_admin(old.group_id) then
    if old.role = 'owner' and new.role <> 'owner' then
      raise exception 'the group owner cannot be demoted';
    end if;
    return new;
  end if;
  if old.user_id = auth.uid() then
    if new.role <> old.role then raise exception 'members cannot change roles'; end if;
    if new.status not in ('left', old.status) then
      raise exception 'members can only leave a group';
    end if;
    return new;
  end if;
  raise exception 'not allowed';
end;
$$;

drop trigger if exists memberships_before_update on public.memberships;
create trigger memberships_before_update
  before update on public.memberships
  for each row execute function public.memberships_before_update();

-- Entry guard: only group admins change status/review fields; the entry owner
-- can edit content but an approved entry edited by its owner in an
-- organizer-approval group goes back to pending for re-review.
create or replace function public.entries_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_approval text;
begin
  if auth.uid() is null then return new; end if;
  if new.group_id <> old.group_id or new.user_id <> old.user_id then
    raise exception 'entry group/owner cannot change';
  end if;
  if public.is_admin(old.group_id) then
    if new.status <> old.status then
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
    end if;
    return new;
  end if;
  if old.user_id = auth.uid() then
    if new.status <> old.status and new.status <> 'removed' then
      raise exception 'only group admins can change entry status';
    end if;
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
    if old.status = 'approved' and new.status = 'approved' then
      select entry_approval into v_approval from public.groups where id = old.group_id;
      if v_approval = 'organizer' then new.status := 'pending'; end if;
    end if;
    return new;
  end if;
  raise exception 'not allowed';
end;
$$;

drop trigger if exists entries_before_update on public.entries;
create trigger entries_before_update
  before update on public.entries
  for each row execute function public.entries_before_update();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles    enable row level security;
alter table public.groups      enable row level security;
alter table public.memberships enable row level security;
alter table public.invites     enable row level security;
alter table public.divisions   enable row level security;
alter table public.entries     enable row level security;
alter table public.reports     enable row level security;
alter table public.blocks      enable row level security;

-- profiles: visible to self + group co-members only; no email/phone in schema.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (public.shares_group(id));
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert to authenticated
  with check (id = auth.uid());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists profiles_delete on public.profiles;
create policy profiles_delete on public.profiles for delete to authenticated
  using (id = auth.uid());

-- groups: members only. Creation goes through create_group(); direct insert
-- is allowed for the owner but the RPC is the supported path (it also adds
-- the owner membership, default division, and invite atomically).
drop policy if exists groups_select on public.groups;
create policy groups_select on public.groups for select to authenticated
  using (public.is_member(id) or owner_id = auth.uid());
drop policy if exists groups_insert on public.groups;
create policy groups_insert on public.groups for insert to authenticated
  with check (owner_id = auth.uid());
drop policy if exists groups_update on public.groups;
create policy groups_update on public.groups for update to authenticated
  using (public.is_admin(id)) with check (public.is_admin(id));
drop policy if exists groups_delete on public.groups;
create policy groups_delete on public.groups for delete to authenticated
  using (owner_id = auth.uid());

-- memberships: roster visible to members (and to a pending applicant about
-- themselves); joins happen only via redeem_invite/create_group (definer),
-- role/status writes are admin-only plus the leave path guarded by trigger.
drop policy if exists memberships_select on public.memberships;
create policy memberships_select on public.memberships for select to authenticated
  using (public.is_member(group_id) or user_id = auth.uid());
drop policy if exists memberships_update on public.memberships;
create policy memberships_update on public.memberships for update to authenticated
  using (public.is_admin(group_id) or user_id = auth.uid())
  with check (public.is_admin(group_id) or user_id = auth.uid());
drop policy if exists memberships_delete on public.memberships;
create policy memberships_delete on public.memberships for delete to authenticated
  using (public.is_admin(group_id) or user_id = auth.uid());
-- (no insert policy: memberships are created only by the security-definer RPCs)

-- invites: members can see their group's codes to share them; admins manage.
drop policy if exists invites_select on public.invites;
create policy invites_select on public.invites for select to authenticated
  using (public.is_member(group_id));
drop policy if exists invites_insert on public.invites;
create policy invites_insert on public.invites for insert to authenticated
  with check (public.is_admin(group_id) and created_by = auth.uid());
drop policy if exists invites_update on public.invites;
create policy invites_update on public.invites for update to authenticated
  using (public.is_admin(group_id)) with check (public.is_admin(group_id));
drop policy if exists invites_delete on public.invites;
create policy invites_delete on public.invites for delete to authenticated
  using (public.is_admin(group_id));

-- divisions: members read, admins write.
drop policy if exists divisions_select on public.divisions;
create policy divisions_select on public.divisions for select to authenticated
  using (public.is_member(group_id));
drop policy if exists divisions_insert on public.divisions;
create policy divisions_insert on public.divisions for insert to authenticated
  with check (public.is_admin(group_id));
drop policy if exists divisions_update on public.divisions;
create policy divisions_update on public.divisions for update to authenticated
  using (public.is_admin(group_id)) with check (public.is_admin(group_id));
drop policy if exists divisions_delete on public.divisions;
create policy divisions_delete on public.divisions for delete to authenticated
  using (public.is_admin(group_id));

-- entries: members read, minus entries from users the reader blocked.
-- Pending entries are visible to their owner and group admins (approval queue).
drop policy if exists entries_select on public.entries;
create policy entries_select on public.entries for select to authenticated
  using (
    public.is_member(group_id)
    and not exists (select 1 from public.blocks
                    where blocker_id = auth.uid() and blocked_id = entries.user_id)
    and (status = 'approved' or user_id = auth.uid() or public.is_admin(group_id))
  );
drop policy if exists entries_insert on public.entries;
create policy entries_insert on public.entries for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(group_id));
drop policy if exists entries_update on public.entries;
create policy entries_update on public.entries for update to authenticated
  using (user_id = auth.uid() or public.is_admin(group_id))
  with check (user_id = auth.uid() or public.is_admin(group_id));
drop policy if exists entries_delete on public.entries;
create policy entries_delete on public.entries for delete to authenticated
  using (user_id = auth.uid() or public.is_admin(group_id));

-- reports: file your own; see your own; group admins see reports on entries
-- in their groups. Resolution happens via dashboard/service role in Phase 1.
drop policy if exists reports_insert on public.reports;
create policy reports_insert on public.reports for insert to authenticated
  with check (reporter_id = auth.uid());
drop policy if exists reports_select on public.reports;
create policy reports_select on public.reports for select to authenticated
  using (
    reporter_id = auth.uid()
    or exists (select 1 from public.entries e
               where e.id = reports.entry_id and public.is_admin(e.group_id))
  );

-- blocks: strictly your own.
drop policy if exists blocks_all on public.blocks;
create policy blocks_all on public.blocks for all to authenticated
  using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Storage: private entry-photos bucket.
-- Path convention: {group_id}/{user_id}/{filename}
-- Members read (app requests short-lived signed URLs); owners upload only
-- into their own folder inside a group they belong to. Blocked users' photos
-- are hidden from the blocker, matching entries RLS.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('entry-photos', 'entry-photos', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists entry_photos_select on storage.objects;
create policy entry_photos_select on storage.objects for select to authenticated
  using (
    bucket_id = 'entry-photos'
    and public.is_member(public.safe_uuid((storage.foldername(name))[1]))
    and not exists (
      select 1 from public.blocks
      where blocker_id = auth.uid()
        and blocked_id = public.safe_uuid((storage.foldername(name))[2])
    )
  );

drop policy if exists entry_photos_insert on storage.objects;
create policy entry_photos_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'entry-photos'
    and public.safe_uuid((storage.foldername(name))[2]) = auth.uid()
    and public.is_member(public.safe_uuid((storage.foldername(name))[1]))
  );

drop policy if exists entry_photos_update on storage.objects;
create policy entry_photos_update on storage.objects for update to authenticated
  using (
    bucket_id = 'entry-photos'
    and (public.safe_uuid((storage.foldername(name))[2]) = auth.uid()
         or public.is_admin(public.safe_uuid((storage.foldername(name))[1])))
  )
  with check (
    bucket_id = 'entry-photos'
    and (public.safe_uuid((storage.foldername(name))[2]) = auth.uid()
         or public.is_admin(public.safe_uuid((storage.foldername(name))[1])))
  );

drop policy if exists entry_photos_delete on storage.objects;
create policy entry_photos_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'entry-photos'
    and (public.safe_uuid((storage.foldername(name))[2]) = auth.uid()
         or public.is_admin(public.safe_uuid((storage.foldername(name))[1])))
  );

-- ---------------------------------------------------------------------------
-- Grants (RLS still filters every row; anon gets nothing)
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon;
grant select, insert, update, delete on
  public.profiles, public.groups, public.memberships, public.invites,
  public.divisions, public.entries, public.reports, public.blocks
  to authenticated;

revoke execute on function public.generate_invite_code() from public, anon, authenticated;
grant execute on function public.create_group(text, text, text, timestamptz, timestamptz, text) to authenticated;
grant execute on function public.redeem_invite(text) to authenticated;
grant execute on function public.preview_invite(text) to authenticated;
