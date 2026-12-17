// Bearer tokens are isolated to this tab and removed on expiry/logout.
// localStorage holds only the last account hint, never an access/refresh token.
const SESSION = 'mymeetbook.auth.v1';
const HINT = 'mymeetbook.account.v1';
const SIGNED_OUT = 'mymeetbook.signedOut';
export function validSession(auth, clientId, now = Date.now()) {
  return Boolean(auth && auth.clientId === clientId && typeof auth.token === 'string' && auth.token && Number.isFinite(auth.expiresAt) && auth.expiresAt > now + 60000);
}
export function readSession(clientId) {
  try {
    const auth = JSON.parse(sessionStorage.getItem(SESSION) || 'null');
    if (validSession(auth, clientId)) return auth;
    clearSession();
  } catch { clearSession(); }
  return null;
}
export function rememberSession(auth, clientId, account) {
  try { sessionStorage.setItem(SESSION, JSON.stringify({ token: auth.token, expiresAt: auth.expiresAt, clientId })); } catch {}
  try { localStorage.setItem(HINT, JSON.stringify({ clientId, email: account.emailAddress || '' })); } catch {}
  try { sessionStorage.removeItem(SIGNED_OUT); } catch {}
}
export function clearSession() { try { sessionStorage.removeItem(SESSION); } catch {} }
export function accountHint(clientId) {
  try { const hint = JSON.parse(localStorage.getItem(HINT) || 'null'); return hint?.clientId === clientId ? hint.email || '' : ''; } catch { return ''; }
}
export function explicitlySignedOut() { try { return sessionStorage.getItem(SIGNED_OUT) === '1'; } catch { return false; } }
export function signOut() {
  clearSession();
  try { sessionStorage.setItem(SIGNED_OUT, '1'); } catch {}
  try { localStorage.removeItem(HINT); } catch {}
}
