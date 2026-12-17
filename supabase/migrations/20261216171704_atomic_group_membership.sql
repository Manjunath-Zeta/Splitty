-- Recover groups that were saved before their creator membership was written.
insert into public.group_members (group_id, user_id)
select id, created_by from public.groups
on conflict (group_id, user_id) do nothing;

create table public.group_local_members (
    group_id uuid not null references public.groups(id) on delete cascade,
    friend_id uuid not null references public.friends(id) on delete cascade,
    primary key (group_id, friend_id)
);
create index group_local_members_friend_id_idx on public.group_local_members(friend_id);
alter table public.group_local_members enable row level security;
revoke all on public.group_local_members from public, anon, authenticated;
grant select on public.group_local_members to authenticated;
create policy "Group owners can view their local contacts"
on public.group_local_members for select to authenticated
using (exists (select 1 from public.friends f where f.id = friend_id and f.user_id = (select auth.uid())));

create or replace function public.save_group(group_key uuid, group_name text, member_ids uuid[], editing boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    actor uuid := auth.uid();
    owner_id uuid;
    member_key uuid;
    profile_key uuid;
    registered uuid[];
    local_contacts uuid[] := '{}';
    clean_name text := btrim(group_name);
begin
    if actor is null then raise exception 'Sign in before saving a group' using errcode = '42501'; end if;
    if group_key is null or clean_name is null or clean_name = '' then
        raise exception 'Enter a group name' using errcode = '22023';
    end if;
    registered := array[actor];

    if not editing then
        insert into public.groups (id, name, created_by) values (group_key, clean_name, actor)
        on conflict (id) do nothing;
    end if;

    select g.created_by into owner_id from public.groups g where g.id = group_key for update;
    if owner_id is distinct from actor then
        raise exception 'Only the group owner can change this group' using errcode = '42501';
    end if;

    foreach member_key in array coalesce(member_ids, '{}'::uuid[]) loop
        select f.linked_user_id into profile_key from public.friends f
        where f.user_id = actor and f.id = member_key;
        if found then
            if profile_key is null then
                local_contacts := array_append(local_contacts, member_key);
            else
                registered := array_append(registered, profile_key);
            end if;
        elsif member_key = actor or exists (
            select 1 from public.group_members m where m.group_id = group_key and m.user_id = member_key
        ) then
            registered := array_append(registered, member_key);
        else
            raise exception 'A selected group member is unavailable. Reopen the group and select them again.'
                using errcode = '22023';
        end if;
    end loop;

    insert into public.group_members (group_id, user_id)
    select group_key, member from unnest(registered) as member
    on conflict (group_id, user_id) do nothing;

    delete from public.group_members m
    where m.group_id = group_key and not (m.user_id = any(registered));

    insert into public.group_local_members (group_id, friend_id)
    select group_key, contact from unnest(local_contacts) as contact
    on conflict (group_id, friend_id) do nothing;

    delete from public.group_local_members m
    where m.group_id = group_key and not (m.friend_id = any(local_contacts));

    update public.groups set name = clean_name where id = group_key;

    return jsonb_build_object(
        'id', group_key,
        'name', clean_name,
        'registered', (select array_agg(distinct member) from unnest(registered) as member),
        'local_contacts', coalesce((select array_agg(distinct contact) from unnest(local_contacts) as contact), '{}'::uuid[])
    );
end;
$$;

revoke execute on function public.save_group(uuid, text, uuid[], boolean) from public, anon, authenticated;
grant execute on function public.save_group(uuid, text, uuid[], boolean) to authenticated;
