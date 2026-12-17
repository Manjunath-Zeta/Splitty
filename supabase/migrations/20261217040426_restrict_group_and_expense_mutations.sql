-- A membership is granted by the group owner, never by the joining account.
drop policy if exists "Users can join groups." on public.group_members;
drop policy if exists "Users can join groups" on public.group_members;

-- Keep the table policy consistent with save_expense, which edits only expenses
-- authored by the caller. Split participants retain their existing read access.
drop policy if exists "Users can update their expenses." on public.expenses;
create policy "Users can update their expenses."
on public.expenses for update to authenticated
using ((select auth.uid()) = created_by)
with check ((select auth.uid()) = created_by);

-- Archive for the current member only, without dropping their membership.
create or replace function public.archive_group(group_key uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    actor uuid := auth.uid();
begin
    if actor is null then
        raise exception 'Sign in before archiving a group' using errcode = '42501';
    end if;

    update public.groups g
    set archived_by = case
        when actor = any(coalesce(g.archived_by, '{}'::uuid[])) then g.archived_by
        else array_append(coalesce(g.archived_by, '{}'::uuid[]), actor)
    end
    where g.id = group_key
      and (g.created_by = actor or exists (
          select 1 from public.group_members m where m.group_id = g.id and m.user_id = actor
      ));

    if not found then
        raise exception 'Group unavailable' using errcode = '42501';
    end if;
    return true;
end;
$$;

revoke execute on function public.archive_group(uuid) from public, anon, authenticated;
grant execute on function public.archive_group(uuid) to authenticated;
