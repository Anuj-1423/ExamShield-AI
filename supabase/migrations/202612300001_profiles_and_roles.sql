-- Supabase Auth users receive a profile and a protected application role.
create extension if not exists pgcrypto with schema extensions;
create type public.app_role as enum ('admin', 'examiner', 'student');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  role public.app_role not null default 'student',
  created_at timestamptz not null default now()
);

create table public.role_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  role public.app_role not null check (role in ('admin', 'examiner')),
  code_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.role_invites enable row level security;
revoke all on public.profiles from anon;
revoke all on public.role_invites from anon, authenticated;
grant select on public.profiles to authenticated;

create policy "Users can read their own role"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_role public.app_role := coalesce(new.raw_user_meta_data ->> 'role', 'student')::public.app_role;
  invitation_id uuid;
  invitation_code text := new.raw_user_meta_data ->> 'invite_code';
begin
  if requested_role in ('admin', 'examiner') then
    select id into invitation_id
    from public.role_invites
    where lower(email) = lower(new.email)
      and role = requested_role
      and used_at is null
      and expires_at > now()
      and code_hash = encode(extensions.digest(coalesce(invitation_code, ''), 'sha256'), 'hex')
    for update;

    if invitation_id is null then
      raise exception 'A valid, unused role invitation is required.';
    end if;
  end if;

  insert into public.profiles (id, full_name, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), requested_role)
  on conflict (id) do nothing;

  if invitation_id is not null then
    update public.role_invites set used_at = now() where id = invitation_id;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Accounts that existed before this migration do not fire the Auth trigger.
-- Give those accounts the normal student role so they can sign in.
insert into public.profiles (id, full_name, role)
select id,
       coalesce(raw_user_meta_data ->> 'full_name', ''),
       'student'::public.app_role
from auth.users
on conflict (id) do nothing;

-- Bootstrap the first administrator after their Student registration:
-- update public.profiles set role = 'admin' where id = '<auth.users.id>';
