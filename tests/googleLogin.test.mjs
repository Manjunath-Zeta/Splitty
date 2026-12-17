import test from 'node:test';
import assert from 'node:assert/strict';
import { finishGoogleLogin, redirectUri } from '../lib/googleLogin.ts';

test('Google iOS callbacks exchange the code once and return the signed-in session', async () => {
    for (const url of [
        'splitty:?code=one%3Dtwo',
        'splitty:/?code=one%3Dtwo',
        'splitty://?code=one%3Dtwo',
        'splitty:///?code=one%3Dtwo#',
        'SPLITTY:/#code=one%3Dtwo',
    ]) {
        const calls = [];
        const session = {user:{id:'test-account'}};
        const result = await finishGoogleLogin(url, async code => {
            calls.push(code);
            return { data:{session}, error:null };
        });
        assert.equal(result,session);
        assert.deepEqual(calls,['one=two']);
    }
});

test('missing or rejected Google codes and unrelated URLs never reach the exchange', async () => {
    for (const url of ['splitty://','splitty://?error=access_denied&code=x','other://?code=x',
        'splitty://example.com?code=x', 'splitty:////?code=x', 'splitty:///settings?code=x',
        'splitty:?code=x&code=y', 'splitty://?code=x#error=access_denied']) {
        let called = false;
        await assert.rejects(finishGoogleLogin(url, async () => {called = true;}));
        assert.equal(called,false);
    }
});

test('a failed exchange cannot appear successful or leak callback details', async () => {
    for (const error of [null,{message:'sensitive'}]) {
        await assert.rejects(finishGoogleLogin('splitty://?code=test',async()=>({data:{session:null},error})),
            {message:'Could not finish Google sign-in. Please try again.'});
    }
});

test('Supabase PKCE emits SIGNED_IN and persists the returning account', { timeout: 4000 }, async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const values = new Map();
    const storage = {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key),
    };
    const { auth } = createClient('https://test.invalid','test-key',{
        auth:{ flowType:'pkce',autoRefreshToken:false,detectSessionInUrl:false,storage },
        global:{fetch:async (url, options) => {
            assert.match(url,/grant_type=pkce/);
            const body = JSON.parse(options.body);
            assert.equal(body.auth_code, 'sample');
            assert.ok(body.code_verifier);
            return Response.json({access_token:'example', refresh_token:'example', expires_in:3600,
                token_type:'bearer',user:{id:'returning-user'}});
        }},
    });
    let current;
    const {data:{subscription}}=auth.onAuthStateChange((event, session)=>{
        if(event==='SIGNED_IN') current=session;
    });
    try {
        const {data}=await auth.signInWithOAuth({provider:'google',options:{redirectTo:redirectUri,skipBrowserRedirect:true}});
        assert.ok(new URL(data.url).searchParams.has('code_challenge'));
        assert.equal(new URL(data.url).searchParams.get('redirect_to'), 'splitty:///');
        await finishGoogleLogin('splitty:/?code=sample',code=>auth.exchangeCodeForSession(code));
        assert.equal(current.user.id,'returning-user');
        assert.equal((await auth.getSession()).data.session.user.id,'returning-user');
    } finally {
        subscription.unsubscribe();
    }
});
