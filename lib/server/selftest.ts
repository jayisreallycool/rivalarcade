import { adminAuth, firestoreDb } from './firestore-store';
import { getStarterAvatar } from '../cosmetics-catalog';

/**
 * Signs a throwaway test player in for real (Firebase token → this site's own API), creates the
 * account and profile exactly like the app does, reports each step, then deletes everything.
 * Uses a reserved fictional number (+1 555-555-01xx), so no text is sent.
 */
export async function signInSelfTest(origin: string) {
  const steps: Record<string, string> = {};
  const uid = `selftest${Date.now().toString(36)}`;
  const phone = `+1555555${String(100 + Math.floor(Math.random() * 99)).padStart(4, '0')}`;
  const username = `t${uid.slice(-10)}`;
  const auth = adminAuth();
  try {
    await auth.createUser({ uid, phoneNumber: phone });
    steps.createTestUser = 'ok';
    const custom = await auth.createCustomToken(uid);
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyDDPfHmXGWtvd1HycWVGxZ5ElxcMlKSELg'}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', referer: `${origin}/` },
      body: JSON.stringify({ token: custom, returnSecureToken: true }),
      signal: AbortSignal.timeout(10000),
    });
    const j = (await r.json()) as { idToken?: string; error?: { message?: string } };
    if (!j.idToken) {
      steps.firebaseSignIn = `failed — ${j.error?.message ?? r.status}`;
      return steps;
    }
    steps.firebaseSignIn = 'ok';
    const rpc = async (fn: string, args: Record<string, unknown> = {}) => {
      const res = await fetch(`${origin}/api/rpc`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${j.idToken}` },
        body: JSON.stringify({ fn, args }),
        signal: AbortSignal.timeout(15000),
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { status: res.status, body };
    };
    const me1 = await rpc('me');
    steps.loadAccount = me1.status === 200 ? `ok (${String(me1.body.status)})` : `failed ${me1.status} — ${JSON.stringify(me1.body).slice(0, 160)}`;
    if (me1.status !== 200) return steps;
    const prof = await rpc('completeProfile', { username, dob: '1990-01-01', avatar: getStarterAvatar() });
    steps.createProfile = prof.status === 200 ? 'ok' : `failed ${prof.status} — ${JSON.stringify(prof.body).slice(0, 160)}`;
    const me2 = await rpc('me');
    steps.accountReady = me2.status === 200 && me2.body.status === 'ready' ? 'ok' : `failed ${me2.status} — ${JSON.stringify(me2.body).slice(0, 160)}`;
  } catch (e) {
    steps.error = String((e as Error).message ?? e).slice(0, 200);
  } finally {
    // clean up everything the test player created
    try {
      const db = firestoreDb();
      await db.recursiveDelete(db.doc(`users/${uid}`));
      await Promise.all([db.doc(`public/${uid}`).delete(), db.doc(`phones/${phone}`).delete(), db.doc(`usernames/${username.toLowerCase()}`).delete()]);
      await auth.deleteUser(uid).catch(() => {});
      steps.cleanup = 'ok';
    } catch (e) {
      steps.cleanup = `failed — ${String((e as Error).message).slice(0, 120)}`;
    }
  }
  return steps;
}
