const query = new URLSearchParams(location.search);
const admin = query.get('next') === 'admin';
const eventId = query.get('event');
const destination = admin ? '/admin' : /^[a-z0-9][a-z0-9-]{0,63}$/.test(eventId ?? '') ? '/?event=' + eventId : '/';
const button = document.querySelector('#google-sign-in');
const message = document.querySelector('#sign-in-message');
if (admin) {
  document.querySelector('#sign-in-heading').textContent = 'Admin sign-in';
  document.querySelector('#sign-in-description').textContent = 'Use the Google account approved for admin access.';
}

function notify(text, error = false) {
  message.textContent = text;
  message.hidden = !text;
  message.classList.toggle('error', error);
}

const errors = {
  'auth/popup-closed-by-user': 'Sign-in cancelled. Choose Continue with Google to try again.',
  'auth/cancelled-popup-request': 'Please try signing in again.',
  'auth/popup-blocked': 'Allow pop-ups for this site, then try again.',
  'auth/unauthorized-domain': 'This domain needs to be added to Firebase Authorized domains.',
  'auth/operation-not-allowed': 'The administrator needs to enable Google sign-in in Firebase.',
  'auth/user-disabled': 'This account is disabled. Contact the arena administrator.',
  'auth/account-exists-with-different-credential': 'This account needs to be linked to Google. Contact the arena administrator.',
  'auth/network-request-failed': 'Could not reach Firebase. Check your connection and try again.'
};

async function prepare() {
  const response = await fetch('/api/auth/session', { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error();
  const { firebaseReady, firebaseConfig, user } = await response.json();
  if (!firebaseReady || !firebaseConfig) return notify('Google sign-in is being configured.');
  if (admin && user?.role === 'student') {
    document.querySelector('#back-to-arena').hidden = false;
    notify('This account does not have admin access. Choose another Google account.', true);
  } else {
    notify('Loading Google sign-in…');
  }

  const [{ initializeApp }, sdk] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js')
  ]);
  const auth = sdk.initializeAuth(initializeApp(firebaseConfig), {
    persistence: sdk.inMemoryPersistence, popupRedirectResolver: sdk.browserPopupRedirectResolver
  });
  const provider = new sdk.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  if (!(admin && user?.role === 'student')) notify('');
  button.disabled = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    notify('Waiting for Google…');
    try {
      // Open the popup in the click handler so it keeps the browser's user activation.
      const { user } = await sdk.signInWithPopup(auth, provider);
      const idToken = await user.getIdToken();
      notify('Signing in…');
      const response = await fetch('/api/auth/firebase', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ idToken }), signal: AbortSignal.timeout(15000)
      });
      const result = await response.json();
      if (!response.ok || !result.signedIn) {
        notify(result.error || 'Could not start your session. Please try again.', true);
        return;
      }
      location.replace(destination);
    } catch (error) {
      notify(errors[error.code] || 'Google sign-in did not finish. Please try again.', true);
    } finally {
      // The arena keeps its own HttpOnly session after the token exchange.
      await sdk.signOut(auth).catch(() => {});
      button.disabled = false;
    }
  });
}

prepare().catch(() => notify('Could not load Google sign-in. Check your connection and refresh.', true));
