const query = new URLSearchParams(window.location.search);
const admin = query.get('next') === 'admin';
const event = query.get('event');
const parameters = new URLSearchParams();
if (admin) parameters.set('mode', 'admin');
else if (event) parameters.set('event', event);

const link = document.querySelector('#google-link');
const unavailable = document.querySelector('#google-unavailable');
const message = document.querySelector('#sign-in-message');
const arena = document.querySelector('#back-to-arena');
link.href = '/api/auth/google' + (parameters.size ? '?' + parameters : '');

if (admin) {
  document.querySelector('#sign-in-heading').textContent = 'Admin sign-in';
  document.querySelector('#sign-in-description').textContent = 'Use your authorized Google account to manage the arena.';
}

function setMessage(text, error = false) {
  message.textContent = text;
  message.hidden = !text;
  message.classList.toggle('error', error);
}

fetch('/api/auth/session').then(async response => {
  if (!response.ok) throw new Error('Could not check sign-in availability.');
  const { googleReady, user } = await response.json();
  if (!googleReady) {
    setMessage('Google sign-in is being configured.');
    return;
  }
  unavailable.hidden = true;
  link.hidden = false;
  if (query.get('auth') === 'failed') {
    setMessage('Google sign-in did not finish. Please try again.', true);
  } else if (admin && user?.role === 'student') {
    setMessage('This Google account does not have admin access. Choose another account to continue.', true);
  } else {
    setMessage('');
  }
  arena.hidden = !(admin && user?.role === 'student');
}).catch(() => setMessage('Could not check sign-in availability. Refresh to try again.', true));
