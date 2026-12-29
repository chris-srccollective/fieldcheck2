-- Brushline security hardening (audit Batch A: items 1, 2, and the SQL part
-- of item 3). Safe to re-run: functions use CREATE OR REPLACE and triggers
-- are dropped/recreated. Additive for the current app; no schema changes.
--
-- Fixes:
--   1a. The group owner cannot be removed or demoted by anyone (admins
--       included, and not by the owner either) until an owner-transfer flow
--       exists. Ownership also cannot be granted by a membership update or
--       by rewriting groups.owner_id, and a membership row cannot be moved
--       to another group/user by updating its key columns.
--   1b. Removed (banned) members cannot unban themselves: non-admins cannot
--       update a 'removed' membership at all (previously they could flip it
--       to 'left' and rejoin by invite), cannot delete their own 'removed'
--       row and rejoin fresh, and cannot delete their profile to cascade
--       the ban away. Admins can still reinstate or purge a removed row.
--   1c. Entry review fields are server-owned: reviewed_by/reviewed_at are
--       cleared on insert, and changing an entry's division on update now
--       validates that the division belongs to the entry's group (insert
--       already did). Admins cannot forge review fields without a status
--       change.
--   2.  Signup display names are trimmed, whitespace-only falls through to
--       the next name source (finally 'Hunter'), and the result is truncated
--       to the 40-char profile limit instead of failing user creation.
--   3.  Group owner/admins can read the profiles of pending applicants in
--       their own groups (so the approval queue can show real names instead
--       of 'Hunter'). shares_group is only used by the profiles SELECT
--       policy, so widening it here exposes profiles only, nothing else.
--
-- Also fixes a pre-existing break found while preserving legitimate flows:
-- redeem_invite reactivating a 'left' membership was rejected by
-- memberships_before_update (a non-admin may only move to 'left'), so
-- rejoining after leaving never worked. redeem_invite now sets a
-- transaction-local flag the trigger recognizes; clients cannot set it
-- through PostgREST, only the security-definer RPC can.

-- ---------------------------------------------------------------------------
-- Item 3: pending applicants' profiles visible to their group's admins.
-- ---------------------------------------------------------------------------

create or replace function public.shares_group(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_user_id = auth.uid()
    or exists (
      select 1
      from public.memberships mine
      join public.memberships theirs on theirs.group_id = mine.group_id
      where mine.user_id = auth.uid() and mine.status = 'active'
        and theirs.user_id = p_user_id and theirs.status = 'active'
    )
    or exists (
      -- Narrow widening: an active owner/admin may read the profile of a
      -- pending applicant in their own group. Regular members cannot, and
      -- 'removed'/'left' profiles stay hidden.
      select 1
      from public.memberships mine
      join public.memberships theirs on theirs.group_id = mine.group_id
      where mine.user_id = auth.uid() and mine.status = 'active'
        and mine.role in ('owner', 'admin')
        and theirs.user_id = p_user_id and theirs.status = 'pending'
    );
$$;

-- ---------------------------------------------------------------------------
-- Item 2: handle_new_user trims/truncates the display name.
-- Name-source order is unchanged: display_name, full_name, name, 'Hunter'.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  v_name := coalesce(
    nullif(regexp_replace(coalesce(new.raw_user_meta_data ->> 'display_name', ''),
                          '^\s+|\s+$', '', 'g'), ''),
    nullif(regexp_replace(coalesce(new.raw_user_meta_data ->> 'full_name', ''),
                          '^\s+|\s+$', '', 'g'), ''),
    nullif(regexp_replace(coalesce(new.raw_user_meta_data ->> 'name', ''),
                          '^\s+|\s+$', '', 'g'), ''),
    'Hunter'
  );
  -- Truncate to the profiles.display_name limit (40); re-trim in case the
  -- cut lands after a space. v_name is non-empty and starts non-whitespace,
  -- so this cannot produce an empty string.
  v_name := regexp_replace(left(v_name, 40), '\s+$', '', 'g');
  insert into public.profiles (id, display_name)
  values (new.id, v_name)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Item 1: membership guard.
-- ---------------------------------------------------------------------------

create or replace function public.memberships_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;  -- service role / dashboard
  if new.group_id <> old.group_id or new.user_id <> old.user_id then
    raise exception 'membership group/user cannot change';
  end if;
  -- Owner protection: no demotion, no removal/leave/pending, by anyone.
  -- Owner transfer is not built yet; when it is, it needs its own RPC.
  if old.role = 'owner' and (new.role <> 'owner' or new.status <> 'active') then
    raise exception 'the group owner cannot be removed or demoted';
  end if;
  if new.role = 'owner' and old.role <> 'owner' then
    raise exception 'group ownership cannot be granted by update';
  end if;
  -- redeem_invite reactivating a member who previously left (flag is set
  -- only inside that security-definer RPC, after invite validation).
  if coalesce(current_setting('brushline.redeem_invite', true), '') = '1'
     and old.user_id = auth.uid() and old.status = 'left'
     and new.status in ('active', 'pending') and new.role = 'member' then
    return new;
  end if;
  if public.is_admin(old.group_id) then
    return new;
  end if;
  -- Non-admins cannot touch a removed row at all: flipping it to 'left'
  -- (or anything else) would let them rejoin by invite and shed the ban.
  if old.status = 'removed' then
    raise exception 'removed members cannot update their membership';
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

-- Delete guard (safer than narrowing the memberships_delete policy, which
-- would break an active member deleting their own row): the owner row can
-- never be deleted directly, and a removed member cannot delete their own
-- row to rejoin fresh. Cascade deletes still work: when the parent group
-- or profile row is already gone (group deletion, account/profile
-- deletion), the membership delete is allowed through.
create or replace function public.memberships_before_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return old; end if;  -- service role / dashboard
  if not exists (select 1 from public.groups g where g.id = old.group_id) then
    return old;  -- cascade from group deletion
  end if;
  if not exists (select 1 from public.profiles p where p.id = old.user_id) then
    return old;  -- cascade from profile/account deletion
  end if;
  if old.role = 'owner' then
    raise exception 'the group owner cannot be removed';
  end if;
  if old.status = 'removed' and old.user_id = auth.uid() then
    raise exception 'removed members cannot delete their membership';
  end if;
  return old;
end;
$$;

drop trigger if exists memberships_before_delete on public.memberships;
create trigger memberships_before_delete
  before delete on public.memberships
  for each row execute function public.memberships_before_delete();

-- A removed member also cannot shed the ban by deleting their profile
-- (which cascades memberships, after which redeem_invite recreates the
-- profile and a fresh membership). Service role can still delete profiles
-- (auth.uid() is null), which is the path account deletion will use.
create or replace function public.profiles_before_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return old; end if;
  if exists (select 1 from public.memberships m
             where m.user_id = old.id and m.status = 'removed') then
    raise exception 'profile cannot be deleted while removed from a group';
  end if;
  return old;
end;
$$;

drop trigger if exists profiles_before_delete on public.profiles;
create trigger profiles_before_delete
  before delete on public.profiles
  for each row execute function public.profiles_before_delete();

-- groups.owner_id is the other half of ownership: an admin must not be able
-- to rewrite it to themselves (and then delete the group as "owner").
create or replace function public.groups_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.owner_id <> old.owner_id then
    raise exception 'group ownership cannot be transferred by update';
  end if;
  return new;
end;
$$;

drop trigger if exists groups_before_update on public.groups;
create trigger groups_before_update
  before update on public.groups
  for each row execute function public.groups_before_update();

-- redeem_invite: identical to 0001 except for the transaction-local flag
-- set immediately before the membership insert/reactivation, which
-- memberships_before_update recognizes for the 'left' -> rejoin path.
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

  perform set_config('brushline.redeem_invite', '1', true);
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

grant execute on function public.redeem_invite(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Item 1: entry guards.
-- ---------------------------------------------------------------------------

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
  new.reviewed_by := null;
  new.reviewed_at := null;
  new.submitted_at := coalesce(new.submitted_at, now());
  return new;
end;
$$;

drop trigger if exists entries_before_insert on public.entries;
create trigger entries_before_insert
  before insert on public.entries
  for each row execute function public.entries_before_insert();

create or replace function public.entries_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_approval text;
begin
  -- Division must belong to the entry's group whenever it changes (the
  -- group itself cannot change, checked below). Applies to everyone,
  -- service role included: there is no legitimate cross-group division.
  if new.division_id <> old.division_id
     and not exists (select 1 from public.divisions d
                     where d.id = new.division_id and d.group_id = old.group_id) then
    raise exception 'division does not belong to group';
  end if;
  if auth.uid() is null then return new; end if;
  if new.group_id <> old.group_id or new.user_id <> old.user_id then
    raise exception 'entry group/owner cannot change';
  end if;
  if public.is_admin(old.group_id) then
    if new.status <> old.status then
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
    else
      new.reviewed_by := old.reviewed_by;
      new.reviewed_at := old.reviewed_at;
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
