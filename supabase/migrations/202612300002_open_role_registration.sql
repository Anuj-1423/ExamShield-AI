-- Public registration may select any prototype role. Existing Auth users are
-- backfilled as Students if they do not already have a profile.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_role public.app_role := coalesce(new.raw_user_meta_data ->> 'role', 'student')::public.app_role;
begin
  insert into public.profiles (id, full_name, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), requested_role)
  on conflict (id) do nothing;
  return new;
end;
$$;

insert into public.profiles (id, full_name, role)
select id, coalesce(raw_user_meta_data ->> 'full_name', ''), 'student'::public.app_role
from auth.users
on conflict (id) do nothing;
