import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const sql = path => readFileSync('supabase/' + path, 'utf8');
const schema = sql('schema.sql');
const section = (a,b) => schema.slice(schema.indexOf(a),schema.indexOf(b,schema.indexOf(a)));
test('expense and participant transaction, retries and monthly catch-up under RLS', async t => {
    const db = new PGlite();
    t.after(() => db.close());
    const me = randomUUID(), friend = randomUUID(), other = randomUUID();
    await db.exec(`
        create role authenticated;
        create role anon;
        alter default privileges grant execute on functions to anon;
        create schema auth;
        create function auth.uid() returns uuid language sql as $$ select '${me}'::uuid $$;
        create function is_group_member(uuid,uuid) returns boolean language sql as $$ select false $$;
        create table profiles(id uuid primary key, full_name text, email text);
        create table groups(id uuid primary key, name text);
        insert into profiles(id) values ('${me}'), ('${other}');
        ${section('create table expenses (','-- Expense Participants')}
        ${section('-- Policies for Expenses','-- Create Friends Table')}
        ${section('create table friends (','create policy "Users can add their own friends.')}
        insert into friends(id,name,user_id) values ('${friend}','Test','${me}');
        ${section('CREATE TABLE IF NOT EXISTS recurring_expenses','-- Create Monthly Budgets')}
        ${sql('migrations/20260219_normalize_expenses.sql').split('-- RLS Policies')[0]}
        ${sql('migrations/20260219_fix_rls_policies.sql')}
        alter table expenses add column is_personal boolean, add column is_settlement boolean;
        ${sql('migrations/20260219_create_activity_logs.sql').split('-- Enable Realtime')[0]}
        alter table activity_logs add column metadata jsonb;
        ${sql('migrations/20260321_fix_expense_activity_logging.sql')}
        ${sql('migrations/20261214000100_atomic_expenses.sql')}
        grant usage on schema auth to authenticated;
        grant select,insert,update,delete on all tables in schema public to authenticated;
        set role authenticated;
    `);
    const permissions = await db.query(`select has_function_privilege('anon',
        'public.save_expense(jsonb,boolean,text,uuid,timestamptz)','execute') as allowed`);
    assert.equal(permissions.rows[0].allowed, false);
    const original = {
        id:randomUUID(), amount:10, description:'Lunch', date:'2024-01-31T10:30:00Z',
        payer_id:me, split_details:{[me]:5,[friend]:5}, split_with:[friend], split_type:'equal',
        is_personal:false, is_settlement:false
    };
    const save = async (item, edit=false, frequency=null, schedule=null, due=null) =>
        (await db.query('select save_expense($1,$2,$3,$4,$5) as result',
            [JSON.stringify(item),edit,frequency,schedule,due])).rows[0].result;
    const count = async table => (await db.query('select count(*)::int as n from '+table)).rows[0].n;
    const bad = {...original, split_details:{[me]:5,[randomUUID()]:5}};
    await assert.rejects(save(bad), /foreign key/);
    assert.equal(await count('expenses'), 0);
    assert.equal(await count('activity_logs'), 0);
    const first = await save(original,false,'monthly');
    await assert.rejects(save(original,false,'monthly'), /duplicate key/);
    assert.equal(await count('activity_logs'), 1);
    assert.equal(Date.parse(first.nextDueDate), Date.parse('2024-02-29T10:30:00Z'));
    assert.equal(await count('expense_participants'), 2);
    await assert.rejects(save({...bad,description:'Bad edit'},true), /foreign key/);
    assert.equal((await db.query('select description from expenses')).rows[0].description,'Lunch');
    assert.equal(await count('expense_participants'), 2);
    await save({...original,split_details:{[me]:5,[other]:5},split_with:[other]},true);
    assert.equal(await count('expense_participants'), 2);
    assert.equal((await db.query('select count(*)::int as n from expense_participants where friend_id is not null')).rows[0].n,0);
    const post = item => save({...item,id:randomUUID()},false,null,first.scheduleId,first.nextDueDate);
    await assert.rejects(post(bad), /foreign key/);
    const second = await post(original);
    assert.equal(Date.parse(second.nextDueDate),Date.parse('2024-03-31T10:30:00Z'));
    assert.equal((await post(original)).saved,false);
    assert.equal(await count('expenses'),2);
    assert.equal(await count('recurring_expenses'),1);
    const localPayer = {...original,id:randomUUID(),payer_id:null,payer_friend_id:friend};
    const weekly = await save(localPayer,false,'weekly');
    assert.equal(Date.parse(weekly.nextDueDate), Date.parse('2024-02-07T10:30:00Z'));
    const daily = await save({...original,id:randomUUID()},false,'daily');
    assert.equal(Date.parse(daily.nextDueDate), Date.parse('2024-02-01T10:30:00Z'));
    assert.equal((await db.query('select max(date) as d from expenses')).rows[0].d.toISOString(),'2024-02-29T10:30:00.000Z');
});
