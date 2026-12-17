import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('self-deletion unlinks contacts and preserves other accounts, expenses, and shared groups', async t => {
    const db = new PGlite();
    t.after(() => db.close());
    const actor = '00000000-0000-0000-0000-000000000001';
    const survivor = '00000000-0000-0000-0000-000000000002';
    const unrelated = '00000000-0000-0000-0000-000000000003';
    const friend = '10000000-0000-0000-0000-000000000001';
    const otherFriend = '10000000-0000-0000-0000-000000000002';
    const privateFriend = '10000000-0000-0000-0000-000000000003';
    const group = '20000000-0000-0000-0000-000000000001';
    const expense = '30000000-0000-0000-0000-000000000001';
    const ownedExpense = '30000000-0000-0000-0000-000000000002';
    await db.exec(`
        create role anon;
        create role authenticated;
        create schema auth;
        create function auth.uid() returns uuid language sql as $$
            select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
        $$;
        create table auth.users(id uuid primary key);
        create table profiles(id uuid primary key references auth.users on delete cascade);
        create table friends(id uuid primary key default gen_random_uuid(), user_id uuid not null references profiles on delete cascade,
            name text not null, created_at timestamptz default now(), linked_user_id uuid references profiles);
        create table groups(id uuid primary key, created_by uuid not null references profiles);
        create table group_members(group_id uuid references groups on delete cascade, user_id uuid references profiles on delete cascade);
        create table expenses(id uuid primary key, created_by uuid not null references profiles, group_id uuid references groups,
            payer_id uuid references profiles, payer_friend_id uuid, split_details jsonb, split_with jsonb);
        create table expense_participants(expense_id uuid references expenses on delete cascade, profile_id uuid references profiles,
            friend_id uuid references friends, amount numeric);
        create table recurring_expenses(user_id uuid not null references profiles on delete cascade, group_id uuid references groups,
            payer_id uuid references profiles, payer_friend_id uuid, split_details jsonb, split_with jsonb);
        insert into auth.users values ('${actor}'), ('${survivor}'), ('${unrelated}');
        insert into profiles select id from auth.users;
        insert into friends(id,user_id,name,linked_user_id) values
            ('${friend}','${survivor}','Saved contact','${actor}'),
            ('${otherFriend}','${survivor}','Other contact','${unrelated}'),
            ('${privateFriend}','${actor}','Private contact','${survivor}');
        insert into groups values ('${group}','${actor}');
        insert into group_members values ('${group}','${actor}'), ('${group}','${survivor}');
        insert into expenses values
            ('${expense}','${survivor}','${group}','${actor}',null,'{"${actor}":6,"${survivor}":4}','["${actor}"]'),
            ('${ownedExpense}','${actor}','${group}','${actor}',null,null,null);
        insert into expense_participants values
            ('${expense}','${actor}',null,6),
            ('${expense}','${survivor}',null,4),
            ('${ownedExpense}',null,'${privateFriend}',3);
        insert into recurring_expenses select '${survivor}',group_id,payer_id,payer_friend_id,split_details,split_with
            from expenses where id='${expense}';
    `);
    await db.exec(readFileSync('supabase/migrations/20261216165626_preserve_contacts_on_account_deletion.sql', 'utf8'));
    assert.equal((await db.query("select has_function_privilege('anon', 'public.delete_user_account()', 'EXECUTE') as allowed")).rows[0].allowed, false);
    await db.exec('set role authenticated');
    await assert.rejects(db.query('select public.delete_user_account()'), /Sign in/);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [actor]);
    await db.query('select public.delete_user_account()');
    await db.exec('reset role');
    assert.deepEqual((await db.query('select id from auth.users order by id')).rows.map(row => row.id), [survivor, unrelated]);
    assert.deepEqual((await db.query('select id, name, linked_user_id from friends order by id')).rows, [
        { id: friend, name: 'Saved contact', linked_user_id: null },
        { id: otherFriend, name: 'Other contact', linked_user_id: unrelated },
    ]);
    assert.equal((await db.query('select created_by from groups')).rows[0].created_by, survivor);
    assert.deepEqual((await db.query('select id, payer_id, payer_friend_id, split_details, split_with from expenses')).rows, [
        { id: expense, payer_id: null, payer_friend_id: friend, split_details: { [friend]: 6, [survivor]: 4 }, split_with: [friend] },
    ]);
    assert.equal((await db.query('select friend_id from expense_participants where profile_id is null')).rows[0].friend_id, friend);
    assert.equal((await db.query('select payer_friend_id from recurring_expenses')).rows[0].payer_friend_id, friend);
});
