import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('group saves are atomic, recover old groups, and retain linked and local contacts', async t => {
    const db = new PGlite();
    t.after(() => db.close());
    const owner = '00000000-0000-0000-0000-000000000001';
    const other = '00000000-0000-0000-0000-000000000002';
    const local = '10000000-0000-0000-0000-000000000001';
    const linked = '10000000-0000-0000-0000-000000000002';
    const old = '20000000-0000-0000-0000-000000000001';
    const fresh = '20000000-0000-0000-0000-000000000002';
    await db.exec(`
        create role anon;
        create role authenticated;
        create schema auth;
        grant usage on schema auth to authenticated;
        create function auth.uid() returns uuid language sql as $$
            select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
        $$;
        create table profiles(id uuid primary key);
        create table groups(id uuid primary key, name text, created_by uuid references profiles);
        alter table groups enable row level security;
        create table group_members(group_id uuid references groups on delete cascade,
            user_id uuid references profiles, primary key (group_id,user_id));
        create table friends(id uuid primary key, user_id uuid references profiles, linked_user_id uuid references profiles);
        alter table friends enable row level security;
        create policy own_friends on friends for select to authenticated using (user_id = auth.uid());
        grant select on friends to authenticated;
        insert into profiles values ('${owner}'), ('${other}');
        insert into groups values ('${old}', 'Old trip', '${owner}');
        insert into friends values ('${local}','${owner}',null), ('${linked}','${owner}','${other}');
    `);
    await db.exec(readFileSync('supabase/migrations/20261216171704_atomic_group_membership.sql', 'utf8'));
    assert.deepEqual((await db.query('select * from group_members')).rows, [{ group_id: old, user_id: owner }]);
    assert.equal((await db.query("select has_function_privilege('anon','public.save_group(uuid,text,uuid[],boolean)','execute') as allowed")).rows[0].allowed, false);
    await db.exec('set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    const save = async (ids, editing = false) => (await db.query('select public.save_group($1,$2,$3,$4) as result',
        [fresh, 'New trip', ids, editing])).rows[0].result;
    await assert.rejects(save([other]), /unavailable/);
    await db.exec('reset role');
    assert.equal((await db.query('select count(*)::int as count from groups')).rows[0].count, 1);
    await db.exec('set role authenticated');
    await save([local]);
    const result = await save([local, linked, linked], true);
    assert.deepEqual(result.registered.sort(), [owner, other]);
    assert.deepEqual(result.local_contacts, [local]);
    assert.deepEqual(await save([local, linked]), result);
    assert.equal((await db.query('select count(*)::int as count from group_local_members')).rows[0].count, 1);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
    assert.equal((await db.query('select count(*)::int as count from group_local_members')).rows[0].count, 0);
    await assert.rejects(save([], true), /Only the group owner/);
});
