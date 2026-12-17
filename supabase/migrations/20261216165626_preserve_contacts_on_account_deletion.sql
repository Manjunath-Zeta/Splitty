-- Account deletion is self-service. Preserve the surviving users' contacts and data.
create or replace function public.delete_user_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    actor uuid := auth.uid();
    actor_key text;
    owner_id uuid;
    local_friend uuid;
    local_key text;
begin
    if actor is null then
        raise exception 'Sign in before deleting your account' using errcode = '42501';
    end if;

    perform 1 from auth.users where id = actor for update;
    if not found then return; end if;
    actor_key := actor::text;

    -- Repoint surviving users' references through their existing contact. If they
    -- shared an expense without saving the person, use an anonymous local contact.
    for owner_id in
        select e.created_by from public.expenses e
        where e.created_by <> actor and (e.payer_id = actor or e.split_details ? actor_key
              or e.split_with ? actor_key or exists (
                  select 1 from public.expense_participants p where p.expense_id = e.id and p.profile_id = actor
              ))
        union
        select r.user_id from public.recurring_expenses r
        where r.user_id <> actor and (r.payer_id = actor or r.split_details ? actor_key or r.split_with ? actor_key)
    loop
        select f.id into local_friend from public.friends f
        where f.user_id = owner_id and f.linked_user_id = actor
        order by f.created_at, f.id limit 1;

        if local_friend is null then
            insert into public.friends (user_id, name) values (owner_id, 'Deleted account')
            returning id into local_friend;
        end if;
        local_key := local_friend::text;

        update public.expense_participants p set profile_id = null, friend_id = local_friend
        from public.expenses e
        where p.expense_id = e.id and e.created_by = owner_id and p.profile_id = actor;

        update public.expenses e set
            payer_friend_id = case when e.payer_id = actor then local_friend else e.payer_friend_id end,
            payer_id = case when e.payer_id = actor then null else e.payer_id end,
            split_details = case when e.split_details ? actor_key then
                (e.split_details - actor_key) || jsonb_build_object(local_key,
                    (e.split_details ->> actor_key)::numeric + coalesce((e.split_details ->> local_key)::numeric, 0))
                else e.split_details end,
            split_with = case when e.split_with ? actor_key then
                case when e.split_with ? local_key then e.split_with - actor_key
                     else (e.split_with - actor_key) || jsonb_build_array(local_key) end
                else e.split_with end
        where e.created_by = owner_id and (e.payer_id = actor or e.split_details ? actor_key or e.split_with ? actor_key);

        update public.recurring_expenses r set
            payer_friend_id = case when r.payer_id = actor then local_friend else r.payer_friend_id end,
            payer_id = case when r.payer_id = actor then null else r.payer_id end,
            split_details = case when r.split_details ? actor_key then
                (r.split_details - actor_key) || jsonb_build_object(local_key,
                    (r.split_details ->> actor_key)::numeric + coalesce((r.split_details ->> local_key)::numeric, 0))
                else r.split_details end,
            split_with = case when r.split_with ? actor_key then
                case when r.split_with ? local_key then r.split_with - actor_key
                     else (r.split_with - actor_key) || jsonb_build_array(local_key) end
                else r.split_with end
        where r.user_id = owner_id and (r.payer_id = actor or r.split_details ? actor_key or r.split_with ? actor_key);
    end loop;

    -- Hand off active groups. For empty groups, detach any surviving historical rows.
    update public.groups g set created_by = (
        select m.user_id from public.group_members m
        where m.group_id = g.id and m.user_id <> actor order by m.user_id limit 1
    )
    where g.created_by = actor and exists (
        select 1 from public.group_members m where m.group_id = g.id and m.user_id <> actor
    );

    delete from public.recurring_expenses where user_id = actor;
    delete from public.expenses where created_by = actor;
    update public.recurring_expenses set group_id = null
    where group_id in (select id from public.groups where created_by = actor);
    update public.expenses set group_id = null
    where group_id in (select id from public.groups where created_by = actor);
    delete from public.groups where created_by = actor;

    -- Remove only references to the departing account and its private contacts.
    delete from public.expense_participants p
    where p.profile_id = actor or p.friend_id in (select f.id from public.friends f where f.user_id = actor);
    update public.friends set linked_user_id = null where linked_user_id = actor and user_id <> actor;

    delete from auth.users where id = actor;
end;
$$;

revoke execute on function public.delete_user_account() from public, anon, authenticated;
grant execute on function public.delete_user_account() to authenticated;
