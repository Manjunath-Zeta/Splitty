-- Apply before deploying the client. All writes run under the caller's RLS policies.
alter table public.expenses
    add column if not exists payer_friend_id uuid,
    add column if not exists tags jsonb default '[]',
    add column if not exists bill_url text;
alter table public.recurring_expenses
    add column if not exists payer_friend_id uuid,
    add column if not exists is_personal boolean default false,
    add column if not exists tags jsonb default '[]',
    add column if not exists bill_url text;

-- The two March 21 migrations replace the same function in different orders.
-- Keep local contacts in splits, but only deliver logs to real profiles.
-- Fix Expense Activity Logging for Local Contacts
-- Local contacts have a UUID that does not exist in public.profiles.
-- The log_expense_activity trigger needs to verify profile existence before inserting into activity_logs.

create or replace function public.log_expense_activity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    actor_name text;
    actor_id uuid;
    recipient_id uuid;
    participant_id text;
    target_record record;
    split_with_array jsonb;
    old_split_with_array jsonb;
    group_name text;
    metadata_json jsonb;
    participant_names text[];
    resolved_payer_name text;
    action_type text;
    description_text text;
    notified_ids uuid[] := '{}';
begin
    -- Determine Actor and target record
    actor_id := auth.uid();

    if TG_OP = 'DELETE' then
        target_record := OLD;
        if actor_id is null then actor_id := OLD.created_by; end if;
        action_type := 'deleted';
        description_text := 'deleted expense ''' || OLD.description || '''';
        split_with_array := OLD.split_with;
    else
        target_record := NEW;
        if actor_id is null then actor_id := NEW.created_by; end if;
        if TG_OP = 'INSERT' then
            action_type := 'created';
            description_text := 'added ''' || NEW.description || '''';
        else
            action_type := 'updated';
            description_text := 'updated ''' || NEW.description || '''';
        end if;
        split_with_array := NEW.split_with;
    end if;

    -- Get Actor Name
    select coalesce(full_name, email, 'Someone') into actor_name
    from public.profiles
    where id = actor_id;

    -- Get Group Name
    if target_record.group_id is not null then
        select name into group_name from public.groups where id = target_record.group_id;
    end if;

    -- Resolve Participant Names
    if split_with_array is not null then
       select array_agg(coalesce(full_name, 'Unknown'))
       into participant_names
       from public.profiles
       where id in (
           select value::uuid
           from jsonb_array_elements_text(split_with_array)
           where value ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       );
    end if;

    -- Resolve Payer Name
    if target_record.payer_id is not null then
        select coalesce(full_name, email, 'Someone') into resolved_payer_name
        from public.profiles where id = target_record.payer_id;
    end if;
    if resolved_payer_name is null or resolved_payer_name = 'Someone' then
        resolved_payer_name := target_record.payer_name;
    end if;

    -- Build Metadata (now includes category)
    metadata_json := jsonb_build_object(
        'amount', target_record.amount,
        'currency', 'USD',
        'category', target_record.category,
        'payer_name', resolved_payer_name,
        'group_name', group_name,
        'split_type', target_record.split_type,
        'participants', participant_names
    );

    -- =====================================================
    -- LOG FOR THE ACTOR (always)
    -- =====================================================
    insert into public.activity_logs (user_id, actor_id, entity_type, entity_id, action, description, metadata)
    values (actor_id, actor_id, 'expense', target_record.id, action_type, 'You ' || description_text, metadata_json);
    notified_ids := notified_ids || actor_id;

    -- =====================================================
    -- LOG FOR ALL PARTICIPANTS in split_with (current)
    -- =====================================================
    if split_with_array is not null then
        for participant_id in select * from jsonb_array_elements_text(split_with_array)
        loop
            if participant_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
                recipient_id := participant_id::uuid;
                if not (recipient_id = any(notified_ids)) and exists(select 1 from public.profiles where id = recipient_id) then
                    insert into public.activity_logs (user_id, actor_id, entity_type, entity_id, action, description, metadata)
                    values (recipient_id, actor_id, 'expense', target_record.id, action_type, actor_name || ' ' || description_text, metadata_json);
                    notified_ids := notified_ids || recipient_id;
                end if;
            end if;
        end loop;
    end if;

    -- =====================================================
    -- ON UPDATE: Also notify participants from OLD split_with
    -- (in case participants were removed from the expense)
    -- =====================================================
    if TG_OP = 'UPDATE' then
        old_split_with_array := OLD.split_with;
        if old_split_with_array is not null then
            for participant_id in select * from jsonb_array_elements_text(old_split_with_array)
            loop
                if participant_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
                    recipient_id := participant_id::uuid;
                    if not (recipient_id = any(notified_ids)) and exists(select 1 from public.profiles where id = recipient_id) then
                        insert into public.activity_logs (user_id, actor_id, entity_type, entity_id, action, description, metadata)
                        values (recipient_id, actor_id, 'expense', target_record.id, action_type, actor_name || ' ' || description_text, metadata_json);
                        notified_ids := notified_ids || recipient_id;
                    end if;
                end if;
            end loop;
        end if;
    end if;

    -- =====================================================
    -- LOG FOR CREATOR (if not already notified)
    -- =====================================================
    if target_record.created_by is not null and not (target_record.created_by = any(notified_ids)) and exists(select 1 from public.profiles where id = target_record.created_by) then
        insert into public.activity_logs (user_id, actor_id, entity_type, entity_id, action, description, metadata)
        values (target_record.created_by, actor_id, 'expense', target_record.id, action_type, actor_name || ' ' || description_text, metadata_json);
    end if;

    return null;
end;
$$;

create or replace function public.save_expense(
    payload jsonb, editing boolean, frequency_name text, schedule_id uuid, expected_due timestamptz
) returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
    actor uuid := auth.uid();
    item public.expenses;
    schedule public.recurring_expenses;
    next_due timestamptz;
    anchor_day int;
    month_start timestamp;
    participant_count int;
begin
    if actor is null then raise exception 'Sign in required'; end if;
    item := jsonb_populate_record(null::public.expenses, payload);
    if item.amount is null or item.amount <= 0 or item.amount <> round(item.amount, 2)
       or jsonb_typeof(item.split_details) is distinct from 'object'
       or not (item.split_details ? actor::text)
       or num_nonnulls(item.payer_id,item.payer_friend_id) <> 1
       or not (item.split_details ? coalesce(item.payer_id,item.payer_friend_id)::text)
       or exists (select from jsonb_each_text(item.split_details)
                  where value is null or value::numeric < 0 or value::numeric <> round(value::numeric,2))
       or (select sum(value::numeric) from jsonb_each_text(item.split_details)) is distinct from item.amount
    then raise exception 'Invalid split'; end if;
    if editing and (frequency_name is not null or schedule_id is not null) then
        raise exception 'Cannot schedule an edit';
    end if;

    -- Lock and compare the server cursor so only one device posts this occurrence.
    if schedule_id is not null then
        select * into schedule from public.recurring_expenses
        where id = schedule_id and user_id = actor and active for update;
        if not found or schedule.next_due_date is distinct from expected_due or expected_due > now() then
            return jsonb_build_object('saved', false);
        end if;
        item.date := schedule.next_due_date;
        frequency_name := schedule.frequency;
    end if;

    if editing then
        update public.expenses set description=item.description, amount=item.amount,
            payer_id=item.payer_id, payer_friend_id=item.payer_friend_id, payer_name=item.payer_name,
            group_id=item.group_id, category=item.category, split_type=item.split_type,
            split_details=item.split_details, split_with=item.split_with, is_personal=item.is_personal,
            tags=item.tags, bill_url=item.bill_url
        where id=item.id and created_by=actor;
        if not found then raise exception 'Expense unavailable or edit not permitted'; end if;
        delete from public.expense_participants where expense_id=item.id;
    else
        insert into public.expenses (id,created_by,date,description,amount,payer_id,payer_friend_id,
            payer_name,group_id,category,split_type,split_details,split_with,is_personal,is_settlement,tags,bill_url)
        values (item.id,actor,item.date,item.description,item.amount,item.payer_id,item.payer_friend_id,
            item.payer_name,item.group_id,item.category,item.split_type,item.split_details,item.split_with,
            item.is_personal,item.is_settlement,item.tags,item.bill_url);
    end if;

    insert into public.expense_participants (expense_id, profile_id, friend_id, amount)
    select item.id, case when f.id is null then s.key::uuid end, f.id, s.value::numeric
    from jsonb_each_text(item.split_details) s
    left join public.friends f on f.id=s.key::uuid and f.user_id=actor;
    get diagnostics participant_count = row_count;
    if (select count(*) from public.expense_participants where expense_id=item.id) <> participant_count
        then raise exception 'Could not replace participants'; end if;

    if frequency_name is not null then
        -- Anchor monthly bills to their creation day, including after short months.
        anchor_day := extract(day from coalesce(schedule.created_at,item.date) at time zone 'UTC');
        month_start := date_trunc('month',item.date at time zone 'UTC') + interval '1 month';
        next_due := case frequency_name
            when 'daily' then item.date + interval '24 hours'
            when 'weekly' then item.date + interval '168 hours'
            when 'monthly' then (month_start + (least(anchor_day,
                extract(day from month_start + interval '1 month - 1 day')::int)-1) * interval '1 day'
                + (item.date at time zone 'UTC')::time) at time zone 'UTC'
        end;
        if schedule_id is null then
            insert into public.recurring_expenses (user_id,description,amount,payer_id,payer_friend_id,
                group_id,category,frequency,next_due_date,split_type,split_details,split_with,
                created_at,is_personal,tags,bill_url)
            values (actor,item.description,item.amount,item.payer_id,item.payer_friend_id,item.group_id,
                item.category,frequency_name,next_due,item.split_type,item.split_details,item.split_with,
                item.date,item.is_personal,item.tags,item.bill_url) returning * into schedule;
        else
            update public.recurring_expenses set next_due_date=next_due
            where id=schedule_id and user_id=actor returning * into schedule;
            if not found then raise exception 'Schedule update failed'; end if;
        end if;
    end if;
    return jsonb_build_object('saved',true,'scheduleId',schedule.id,'nextDueDate',next_due);
end;
$$;
revoke execute on function public.save_expense(jsonb,boolean,text,uuid,timestamptz) from public, anon;
grant execute on function public.save_expense(jsonb,boolean,text,uuid,timestamptz) to authenticated;
