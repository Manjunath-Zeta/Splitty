drop policy if exists "Public profiles are viewable by everyone." on public.profiles;
drop policy if exists "Public profiles are viewable by authenticated users." on public.profiles;
create policy "Users may view their own profile"
on public.profiles for select to authenticated
using ((select auth.uid()) = id);
revoke select on public.profiles from public, anon;

create or replace function public.lookup_user_by_phone(search_phone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url)
    from public.profiles p
    where auth.uid() is not null
      and length(regexp_replace(search_phone, '[^0-9]', '', 'g')) >= 10
      and right(regexp_replace(p.phone, '[^0-9]', '', 'g'), 10)
          = right(regexp_replace(search_phone, '[^0-9]', '', 'g'), 10)
    order by p.id
    limit 1;
$$;
revoke execute on function public.lookup_user_by_phone(text) from public, anon, authenticated;
grant execute on function public.lookup_user_by_phone(text) to authenticated;

-- The app only uses phone discovery. Disable the legacy email directory endpoint.
do $$
begin
    if to_regprocedure('public.lookup_user_by_email(text)') is not null then
        revoke execute on function public.lookup_user_by_email(text) from public, anon, authenticated;
    end if;
end;
$$;

create function public.get_profile_display(profile_ids uuid[])
returns table (id uuid, full_name text, avatar_url text)
language sql
stable
security definer
set search_path = ''
as $$
    select p.id, p.full_name, p.avatar_url
    from public.profiles p
    where auth.uid() is not null and p.id = any(profile_ids);
$$;
revoke execute on function public.get_profile_display(uuid[]) from public, anon, authenticated;
grant execute on function public.get_profile_display(uuid[]) to authenticated;

-- Existing bill_url values remain usable after switching the bucket to private.
-- The Storage SELECT policy checks the referenced expense under the caller's RLS.
update storage.buckets set public = false where id = 'bills';
drop policy if exists "Public Access" on storage.objects;
drop policy if exists "Authenticated users can upload bills" on storage.objects;
drop policy if exists "Users can delete own bills" on storage.objects;

create policy "Upload bills to your own folder"
on storage.objects for insert to authenticated
with check (bucket_id = 'bills' and split_part(name, '/', 1) = (select auth.uid())::text);

create policy "Read own bills and bills attached to visible expenses"
on storage.objects for select to authenticated
using (
    bucket_id = 'bills' and (
        split_part(name, '/', 1) = (select auth.uid())::text
        or exists (
            select 1 from public.expenses e
            where e.created_by::text = split_part(storage.objects.name, '/', 1)
              and (
                  e.bill_url = storage.objects.name
                  or e.bill_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/bills/'
                     and regexp_replace(e.bill_url,
                         '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/bills/', '')
                         = storage.objects.name
              )
        )
    )
);

create policy "Delete bills from your own folder"
on storage.objects for delete to authenticated
using (bucket_id = 'bills' and split_part(name, '/', 1) = (select auth.uid())::text);
