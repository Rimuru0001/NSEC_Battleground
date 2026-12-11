import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { Rank } from '../../src/dashboard/state';

const event = { id: 'campus-open', title: 'Campus Open', startsAt: null, endsAt: null, durationMinutes: 45, problemCount: 1 };
const problem = {
  id: 'sum', setId: 'intro', letter: 'A', title: 'Sum of numbers', tags: ['arrays'], difficulty: 'Easy', points: 100,
  description: 'Return the sum of two numbers.', signature: 'solve(a, b)', input: 'Two numbers', output: 'Their sum',
  constraints: 'Inputs are integers.', starter: 'function solve(a, b) {\n  // Write your solution\n}',
  samples: [{ args: [2, 3], expected: 5 }], checks: [{ args: [10, -3], expected: 7 }]
};
const rank = { key: 'rank-a', name: 'Ada Example', score: 100, solved: 1, totalProblems: 1, personal: false };
const other = { ...rank, key: 'rank-b', name: 'Grace Hopper', score: 0, solved: 0 };

interface Attempt {
  id: string;
  contestId: string;
  event: typeof event & { name: string };
  finishedAt: number | null;
  endsAt: number;
  startedAt: number;
  tabSwitches: number;
  version: number;
  drafts: Record<string, string>;
  submissions: Record<string, { source: string; language: string }>;
  accepted: Record<string, { source: string; language: string }>;
  problems: typeof problem[];
  reason?: string;
}

async function arena(page: Page, standings: Rank[] = [rank, other]) {
  let attempt: Attempt | null = null;
  const judged: string[] = [];
  await page.routeWebSocket('**/api/standings-live?*', socket => {
    socket.send(JSON.stringify({ eventId: event.id, rows: standings }));
  });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON();
    const serverTime = Date.now();
    if (path === '/api/catalog') return route.fulfill({ json: { sets: [], events: [event], problems: [problem], serverTime } });
    if (path === '/api/auth/session') return route.fulfill({ json: { user: { name: 'Test Student', role: 'student' } } });
    if (path === '/api/runner') return route.fulfill({ json: { languages: [] } });
    if (path === '/api/leaderboard') {
      if (body) expect(body).not.toHaveProperty('accepted');
      return route.fulfill({ json: { standings } });
    }
    if (path === '/api/student/attempt') {
      if (body?.action === 'start') {
        attempt = {
          id: 'sample-attempt', contestId: event.id, event: { ...event, name: event.title }, startedAt: serverTime,
          finishedAt: null, endsAt: serverTime + 45 * 60_000, version: 1, problems: [problem],
          drafts: {}, submissions: {}, accepted: {}, tabSwitches: 0
        };
      } else if (attempt && body) {
        const { action, draft } = body;
        if (draft) attempt.drafts[draft.problemId] = draft.source;
        if (action === 'submit') attempt.submissions[draft.problemId] = { source: draft.source, language: draft.language };
        if (action === 'grade') {
          expect(body).not.toHaveProperty('source');
          const submission = attempt.submissions[body.problemId];
          expect(submission).toBeDefined();
          judged.push(body.problemId);
          attempt.accepted[body.problemId] = submission;
          attempt.version++;
          return route.fulfill({ json: { attempt, serverTime, judgment: { passed: 2, total: 2, samples: [{ passed: true, output: '5' }] } } });
        }
        if (action === 'finish') {
          attempt.finishedAt = serverTime;
          attempt.reason = body.reason;
        }
        if (action === 'switch') attempt.tabSwitches++;
        attempt.version++;
      }
      return route.fulfill({ json: { attempt, serverTime } });
    }
    throw new Error('Unexpected API request: ' + path);
  });
  return { lastAttempt: () => attempt, judged };
}

test('students can run JavaScript samples, submit a contest solution, and see their result', async ({ page }) => {
  const { judged, lastAttempt } = await arena(page, []);
  const requests: string[] = [];
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Campus Open' }).first()).toBeVisible();
  expect(requests.some(path => path.includes('/editor'))).toBe(false);
  await page.getByRole('button', { name: 'Join Battle', exact: true }).click();
  await page.getByRole('button', { name: 'Start Contest', exact: true }).click();
  await expect(page.getByRole('heading', { name: problem.title })).toBeVisible();

  const editor = page.frameLocator('iframe[title="Code editor"]').locator('.monaco-editor');
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  const source = 'function solve(a, b) { return a + b; }';
  await page.keyboard.insertText(source);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.locator('#code-result')).toContainText('All samples passed');
  await page.keyboard.press('ControlOrMeta+Shift+Enter');
  await expect(page.locator('#code-result')).toContainText('Accepted');
  await expect(page.locator('.arena-toast')).toHaveText('Sum of numbers accepted.');
  expect(judged).toEqual(['sum']);
  expect(lastAttempt()?.submissions.sum?.source).toBe(source);

  await page.getByRole('button', { name: 'Finish Contest' }).click();
  await page.getByRole('button', { name: 'Submit Contest' }).click();
  await expect(page.getByRole('heading', { name: 'Contest submitted' }).first()).toBeVisible();
  await expect(page.locator('.results-stats')).toContainText('100 / 100');
});

test('command palette supports keyboard navigation and theme switching at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await arena(page, []);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Campus Open' }).first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+K');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  const input = palette.getByRole('combobox');
  await expect(input).toBeFocused();
  await input.fill('theme');
  await input.press('Enter');
  await expect(palette).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.keyboard.press('ControlOrMeta+K');
  await input.fill('sum arrays');
  await expect(palette.getByRole('option', { name: /Sum of numbers/ })).toBeVisible();
  await input.press('Enter');
  await expect(page).toHaveURL(/#solve\/sum$/);
  await page.getByRole('button', { name: 'Editor', exact: true }).click();
  const editor = page.frameLocator('iframe[title="Code editor"]').locator('.monaco-editor');
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.press('ControlOrMeta+K');
  await expect(palette).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test('rank changes arrive over a WebSocket and update the Live Wire', async ({ page }) => {
  await arena(page);
  let update: (rows: typeof rank[]) => void = () => {};
  await page.routeWebSocket('**/api/standings-live?*', socket => {
    update = rows => socket.send(JSON.stringify({ eventId: event.id, rows }));
    update([rank, other]);
  });
  await page.goto('/');
  const first = page.locator('.season-rank').first();
  await expect(first).toContainText('Ada Example');
  update([{ ...other, score: 200, solved: 2 }, rank]);
  await expect(first).toContainText('Grace Hopper');
  await expect(first.locator('.rank-up')).toHaveAttribute('aria-label', 'Moved up 1');
  await expect(page.locator('#arena-wire')).toContainText('Grace Hopper leads with 200 pts');
});

test('leaderboard rows show the photo, name and smaller display name', async ({ page }) => {
  const photo = '/api/leaderboard/photo?event=campus-open&player=ada';
  await arena(page, [{ ...rank, displayName: '@ada', photo }, other]);
  await page.route('**/api/leaderboard/photo?*', route => route.fulfill({ contentType: 'image/png', body: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/2/gAAAAASUVORK5CYII=', 'base64'
  ) }));
  await page.goto('/');
  const seasonRow = page.locator('.season-rank').first();
  await expect(seasonRow.locator('.rank-name strong')).toHaveText('Ada Example');
  await expect(seasonRow.locator('.rank-name small').first()).toHaveText('@ada');
  await seasonRow.scrollIntoViewIfNeeded();
  await expect.poll(() => seasonRow.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);

  await page.getByRole('link', { name: 'Full Rankings' }).click();
  const row = page.locator('#leaderboard-rows').getByRole('row', { name: /Ada Example/ });
  await expect(row.locator('.rank-name small')).toHaveText('@ada');
  await expect(row.locator('img')).toHaveAttribute('src', photo);
  await expect(page.locator('#leaderboard-rows').getByRole('row', { name: /Grace Hopper/ }).locator('.avatar')).toHaveText('GH');
});

test('the countdown picks up a revised deadline during an attempt', async ({ page }) => {
  const { lastAttempt } = await arena(page, []);
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: 'Join Battle', exact: true }).click();
  await page.getByRole('button', { name: 'Start Contest', exact: true }).click();
  await expect(page.getByText(/4[45]:\d\d remaining/).first()).toBeVisible();

  const active = lastAttempt()!;
  active.event = { ...active.event, durationMinutes: 90 };
  active.endsAt = active.startedAt + 90 * 60_000;
  active.version++;
  await page.clock.fastForward(11_000);
  await expect(page.getByText(/(?:89|90):\d\d remaining/).first()).toBeVisible();
});

test('students can save and reopen their academic profile details', async ({ page }) => {
  await arena(page, []);
  let user = { name: 'Test Student', displayName: '', photo: null, role: 'student' };
  await page.route('**/api/auth/session', route => route.fulfill({ json: { user } }));
  await page.route('**/api/student/profile', async route => {
    const profile = route.request().postDataJSON();
    expect(profile).toMatchObject({ studentId: '0017A', stream: 'Computer Science', yearOfStudy: 2 });
    user = { ...user, ...profile };
    await route.fulfill({ json: { profile } });
  });

  const openProfile = async () => {
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('button', { name: /Profile settings/ }).click();
    return page.getByRole('dialog', { name: 'Profile settings' });
  };

  await page.goto('/');
  const profile = await openProfile();
  await expect(profile.getByLabel('Student ID')).toHaveValue('');
  await profile.getByLabel('Student ID').fill('0017A');
  await profile.getByLabel('Stream', { exact: true }).fill('Computer Science');
  await profile.getByLabel('Year of Study').fill('2');
  await profile.getByRole('button', { name: 'Save profile' }).click();
  await expect(profile).toBeHidden();

  await page.reload();
  await openProfile();
  await expect(profile.getByLabel('Student ID')).toHaveValue('0017A');
  await expect(profile.getByLabel('Stream', { exact: true })).toHaveValue('Computer Science');
  await expect(profile.getByLabel('Year of Study')).toHaveValue('2');
});

test('dashboard and command palette pass automated WCAG checks', async ({ page }) => {
  await arena(page, []);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Campus Open' }).first()).toBeVisible();
  const scan = () => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect((await scan()).violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) }))).toEqual([]);
  await page.keyboard.press('ControlOrMeta+K');
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
  expect((await scan()).violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) }))).toEqual([]);
});

test('rankings fall back to a read-only request when the WebSocket closes', async ({ page }) => {
  await arena(page);
  let reads = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/leaderboard' && request.method() === 'GET') reads++;
  });
  await page.routeWebSocket('**/api/standings-live?*', socket => socket.close());
  await page.goto('/');
  await expect(page.locator('.season-rank').first()).toContainText('Ada Example');
  await expect.poll(() => reads).toBeGreaterThan(1);
});
