import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('only approved accounts may join, archive their own view, or edit authored expenses', async t => {
    const db = new PGlite();
    t.after(() => db.close());
    const owner = '00000000-0000-0000-0000-000000000001';
    const member = '00000000-0000-0000-0000-000000000002';
    const outsider = '00000000-0000-0000-0000-000000000003';
    const group = '10000000-0000-0000-0000-000000000001';
    await db.exec(`
        create role anon;
        create role authenticated;
        create schema auth;
        grant usage on schema auth to authenticated;
        create function auth.uid() returns uuid language sql as $$
            select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
        $$;
        create table groups(id uuid primary key, created_by uuid not null, archived_by uuid[]);
        create table group_members(group_id uuid references groups, user_id uuid, primary key(group_id,user_id));
        create table expenses(id int primary key, created_by uuid not null, description text);
        alter table group_members enable row level security;
        alter table expenses enable row level security;
        create policy "Users can join groups." on group_members for insert with check (auth.uid()=user_id);
        create policy "Users can update their expenses." on expenses for update using (true);
        create policy "Expenses visible to test accounts" on expenses for select using (true);
        grant insert on group_members to authenticated;
        grant select, update on expenses to authenticated;
        insert into groups values ('${group}','${owner}',null);
        insert into group_members values ('${group}','${owner}'), ('${group}','${member}');
        insert into expenses values (1,'${owner}','Original');
    `);
    await db.exec(readFileSync('supabase/migrations/20261217040426_restrict_group_and_expense_mutations.sql', 'utf8'));
    assert.equal((await db.query("select has_function_privilege('anon','public.archive_group(uuid)','execute') as allowed")).rows[0].allowed, false);
    const asAccount = id => db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec('set role authenticated');
    await asAccount(outsider);
    await assert.rejects(db.query('insert into group_members values ($1,$2)', [group, outsider]), /row-level security/);
    await assert.rejects(db.query('select public.archive_group($1)', [group]), /Group unavailable/);
    await asAccount(member);
    await db.query("update expenses set description='Unauthorized' where id=1");
    assert.equal((await db.query('select description from expenses')).rows[0].description, 'Original');
    await db.query('select public.archive_group($1)', [group]);
    await db.query('select public.archive_group($1)', [group]);
    await asAccount(owner);
    await assert.rejects(db.query('update expenses set created_by=$1 where id=1', [member]), /row-level security/);
    await db.query("update expenses set description='Authorized' where id=1");
    assert.equal((await db.query('select description from expenses')).rows[0].description, 'Authorized');
    await db.exec('reset role');
    assert.deepEqual((await db.query('select archived_by from groups')).rows[0].archived_by, [member]);
    assert.equal((await db.query('select count(*)::int as n from group_members')).rows[0].n, 2);
});
