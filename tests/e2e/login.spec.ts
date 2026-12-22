import { expect, test, type Page } from '@playwright/test';

async function mockFirebase(page: Page, options: { student?: boolean, blocked?: boolean } = {}) {
  const firebaseConfig = { projectId: 'test-arena', apiKey: 'test-key', authDomain: 'test-arena.firebaseapp.com' };
  await page.route('**/api/auth/session', route => route.fulfill({ json: {
    firebaseReady: true, firebaseConfig, user: options.student ? { role: 'student' } : null
  } }));
  const contentType = 'text/javascript';
  await page.route('https://www.gstatic.com/firebasejs/*/firebase-app.js', route =>
    route.fulfill({ contentType, body: 'export const initializeApp = config => config;' }));
  await page.route('https://www.gstatic.com/firebasejs/*/firebase-auth.js', route => route.fulfill({
    contentType, body: `
      export class GoogleAuthProvider { setCustomParameters(params) { this.params = params; } }
      export const inMemoryPersistence = 'memory';
      export const browserPopupRedirectResolver = 'browser';
      export const initializeAuth = (app, options) => ({ app, options });
      export const signOut = async () => {};
      export async function signInWithPopup(auth, provider) {
        if (auth.app.authDomain !== 'test-arena.firebaseapp.com' || auth.options.persistence !== 'memory' ||
            !(provider instanceof GoogleAuthProvider) || provider.params.prompt !== 'select_account') throw new Error();
        if (${Boolean(options.blocked)}) throw { code: 'auth/popup-blocked' };
        return { user: { getIdToken: async () => 'firebase-id-token' } };
      }
    `
  }));
  await page.route('**/api/auth/firebase', route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({ idToken: 'firebase-id-token' });
    return route.fulfill({ json: { signedIn: true } });
  });
}

test('Google via Firebase is the only sign-in option and preserves the event', async ({ page }) => {
  await mockFirebase(page);
  await page.route('**/?event=finals', route => route.fulfill({ body: 'Contest' }));
  await page.goto('/login.html?event=finals');
  await expect(page.locator('input')).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page).toHaveURL('/?event=finals');
});

test('students can choose an authorized Google account for admin access', async ({ page }) => {
  await mockFirebase(page, { student: true });
  await page.route('**/admin', route => route.fulfill({ body: 'Admin' }));
  await page.goto('/login.html?next=admin');
  await expect(page.getByRole('link', { name: 'Back to the arena' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page).toHaveURL('/admin');
});

test('a blocked Firebase popup leaves sign-in available for retry', async ({ page }) => {
  await mockFirebase(page, { blocked: true });
  await page.goto('/login.html');
  const button = page.getByRole('button', { name: 'Continue with Google' });
  await button.click();
  await expect(page.getByRole('status')).toContainText('Allow pop-ups');
  await expect(button).toBeEnabled();
});
