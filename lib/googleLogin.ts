import type { Session } from '@supabase/supabase-js';

// Use an explicit root path from the Supabase allowlist. Serializers can
// omit the empty authority, producing splitty:/ or splitty: on return.
export const redirectUri = 'splitty:///';

type Exchange = (code: string) => Promise<{
    data: { session: Session | null };
    error: { message: string } | null;
}>;

// Native OAuth uses PKCE. Only accept an authorization code on our registered
// return address. Never log the callback, which contains short-lived secrets.
export async function finishGoogleLogin(url: string, exchange: Exchange) {
    const [base, query, fragment] = url.split(/[?#]/);
    // The scheme is case-insensitive. Only an empty host and root path
    // belong to this flow, never a different host or an app route.
    if (!/^splitty:\/{0,3}$/i.test(base)) {
        throw new Error('Google returned to an unexpected address. Please retry from Splitty.');
    }
    const params = new URLSearchParams([query, fragment].filter(Boolean).join('&'));
    if (params.has('error') || params.has('error_code')) {
        throw new Error('Google sign-in was declined or expired. Please try again.');
    }
    const codes = params.getAll('code');
    const code = codes[0];
    if (codes.length !== 1 || !code) throw new Error('Google returned without a sign-in code. Please try again.');
    const { data, error } = await exchange(code);
    if (error || !data?.session) throw new Error('Could not finish Google sign-in. Please try again.');
    return data.session;
}
