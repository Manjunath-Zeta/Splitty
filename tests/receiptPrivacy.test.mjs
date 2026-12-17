import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { billObjectPath } from '../lib/billStorage.ts';

const owner = '00000000-0000-0000-0000-000000000001';
const participant = '00000000-0000-0000-0000-000000000002';
const outsider = '00000000-0000-0000-0000-000000000003';
const project = 'https://splitty-test.supabase.co';
const receipt = owner + '/receipt.jpg';
const oldReceipt = owner + '/older.jpg';
const unrelated = outsider + '/private.jpg';
const publicUrl = path => project + '/storage/v1/object/public/bills/' + path;

test('receipt references support bucket paths and legacy URLs from the configured project', () => {
    assert.equal(billObjectPath(receipt, project), receipt);
    assert.equal(billObjectPath(publicUrl(oldReceipt), project), oldReceipt);
    assert.equal(billObjectPath(publicUrl(oldReceipt), 'https://another.supabase.co'), null);
    assert.equal(billObjectPath(owner + '/%2e%2e', project), null);
});

test('receipt permissions follow expense visibility and directory lookups omit private profile data', async t => {
    const db = new PGlite();
    t.after(() => db.close());
    await db.exec(`
        create role anon;
        create role authenticated;
        create schema auth;
        create schema storage;
        grant usage on schema auth, storage to anon, authenticated;
        create function auth.uid() returns uuid language sql as $$
            select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
        $$;
        create function public.lookup_user_by_email(text) returns jsonb language sql as $$ select '{}'::jsonb $$;
        create table profiles(id uuid primary key, full_name text, avatar_url text, phone text, email text);
        create table expenses(created_by uuid, participant uuid, bill_url text);
        create table storage.buckets(id text primary key, public bool);
        create table storage.objects(bucket_id text, name text);
        alter table profiles enable row level security;
        alter table expenses enable row level security;
        alter table storage.objects enable row level security;
        create policy "Public profiles are viewable by everyone." on profiles for select using (true);
        create policy "Public Access" on storage.objects for select using (true);
        create policy "Visible expenses" on expenses for select to authenticated
        using (auth.uid() in (created_by, participant));
        grant select on profiles, expenses, storage.objects to anon, authenticated;
        insert into profiles values
            ('${owner}', 'Owner', null, '+1 202-555-0123', 'owner@example.com'),
            ('${participant}', 'Participant', null, null, null);
        insert into storage.buckets values ('bills', true);
        insert into storage.objects values ('bills', '${receipt}'), ('bills', '${oldReceipt}'), ('bills', '${unrelated}');
        insert into expenses values
            ('${owner}', '${participant}', '${receipt}'),
            ('${owner}', '${participant}', '${publicUrl(oldReceipt)}'),
            ('${owner}', '${participant}', '${unrelated}');
    `);
    await db.exec(readFileSync('supabase/migrations/20261217040439_private_bills_and_authenticated_discoverability.sql', 'utf8'));
    assert.equal((await db.query("select public from storage.buckets where id='bills'")).rows[0].public, false);

    await db.exec('set role anon');
    await assert.rejects(db.query('select * from profiles'), /permission denied/);
    await assert.rejects(db.query("select lookup_user_by_phone('2025550123')"), /permission denied/);
    assert.deepEqual((await db.query('select name from storage.objects')).rows, []);

    await db.exec('set role authenticated');
    const asAccount = id => db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await asAccount(participant);
    assert.deepEqual((await db.query('select id from profiles')).rows, [{ id: participant }]);
    assert.deepEqual((await db.query('select * from get_profile_display($1::uuid[])', [[owner]])).rows,
        [{ id: owner, full_name: 'Owner', avatar_url: null }]);
    assert.deepEqual((await db.query("select lookup_user_by_phone('2025550123') as match")).rows[0].match,
        { id: owner, full_name: 'Owner', avatar_url: null });
    await assert.rejects(db.query("select lookup_user_by_email('owner@example.com')"), /permission denied/);
    assert.deepEqual((await db.query('select name from storage.objects order by name')).rows.map(row => row.name),
        [oldReceipt, receipt]);
    await asAccount(outsider);
    assert.deepEqual((await db.query('select name from storage.objects')).rows, [{ name: unrelated }]);
});
