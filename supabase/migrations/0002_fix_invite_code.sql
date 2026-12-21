-- Fix: generate_invite_code() declared a variable named `code`, which collides
-- with invites.code inside the uniqueness check, so Postgres raised
-- 'column reference "code" is ambiguous' and create_group always failed.
-- Run this once in the Supabase SQL Editor. Safe to re-run.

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

revoke execute on function public.generate_invite_code() from public, anon, authenticated;
