import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { Rank } from '../../src/dashboard/state';

const event = { id: 'campus-open', title: 'Campus Open', startsAt: null, endsAt: null, durationMinutes: 45, problemCount: 1, tabSwitchRule: false };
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
  warningsSeen?: number;
  version: number;
  drafts: Record<string, string>;
  draftVersions: Record<string, number>;
  submissions: Record<string, { source: string; language: string }>;
  accepted: Record<string, { source: string; language: string }>;
  problems: typeof problem[];
  reason?: string;
}

async function arena(page: Page, standings: Rank[] = [rank, other], battle = event, challenge = problem) {
  let attempt: Attempt | null = null;
  let dropDrafts = false;
  const judged: string[] = [];
  await page.routeWebSocket('**/api/standings-live?*', socket => {
    socket.send(JSON.stringify({ eventId: battle.id, rows: standings }));
  });
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON();
    const serverTime = Date.now();
    if (path === '/api/catalog') return route.fulfill({ json: { sets: [], events: [battle], problems: [challenge], serverTime } });
    if (path === '/api/auth/session') return route.fulfill({ json: { user: { name: 'Test Student', role: 'student' } } });
    if (path === '/api/runner') return route.fulfill({ json: { languages: ['javascript'] } });
    if (path === '/api/leaderboard') {
      if (body) expect(body).not.toHaveProperty('accepted');
      return route.fulfill({ json: { standings } });
    }
    if (path === '/api/student/attempt') {
      if (body?.action === 'start') {
        attempt = {
          id: 'sample-attempt', contestId: battle.id, event: { ...battle, name: battle.title }, startedAt: serverTime,
          finishedAt: null, endsAt: serverTime + 45 * 60_000, version: 1, problems: [challenge],
          drafts: {}, draftVersions: {}, submissions: {}, accepted: {}, tabSwitches: 0
        };
      } else if (attempt && body) {
        const { action, draft } = body;
        if (action === 'draft' && dropDrafts) return route.abort();
        if (draft) {
          attempt.drafts[draft.problemId] = draft.source;
          attempt.draftVersions[draft.problemId] = draft.editVersion;
        }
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
        if (action === 'ack') attempt.warningsSeen = body.warning;
        attempt.version++;
      }
      return route.fulfill({ json: { attempt, serverTime } });
    }
    throw new Error('Unexpected API request: ' + path);
  });
  return { lastAttempt: () => attempt, judged, dropDrafts: (drop: boolean) => { dropDrafts = drop; } };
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

test('each JavaScript sample starts with fresh solution variables', async ({ page }) => {
  await arena(page, [], event, { ...problem, samples: [...problem.samples, { args: [4, 6], expected: 10 }] });
  await page.goto('/');
  await page.getByRole('button', { name: 'Join Battle', exact: true }).click();
  await page.getByRole('button', { name: 'Start Contest', exact: true }).click();
  const editor = page.frameLocator('iframe[title="Code editor"]').locator('.monaco-editor');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText('let calls = 0; function solve(a, b) { return a + b + calls++; }');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.locator('#code-result')).toContainText('2/2 tests passed');
});

test('a contest with no closing date counts down to opening and shows only its start in the join dialog', async ({ page }) => {
  await arena(page);
  await page.clock.install();
  const upcoming = { ...event, startsAt: Date.now() + 60_000 };
  await page.route('**/api/catalog', route => route.fulfill({ json: {
    sets: [], events: [upcoming], problems: [problem], serverTime: Date.now()
  } }));
  await page.goto('/');
  const timer = page.getByRole('timer');
  await expect(timer).toContainText('Starts in');
  const initial = await timer.innerText();
  await page.clock.fastForward(5_000);
  await expect(timer).not.toHaveText(initial);
  await page.clock.fastForward(60_000);
  await expect(timer).toHaveCount(0);
  await page.getByRole('button', { name: 'Join Battle' }).click();
  const dialog = page.getByRole('dialog', { name: 'Enter Campus Open' });
  await expect(dialog).toContainText('1 challenge · Up to 45 minutes per attempt.');
  await expect(dialog).toContainText('Contest opens');
  await expect(dialog).not.toContainText(/1970|1969|Attempts close/);
  await dialog.getByRole('button', { name: 'Start Contest' }).click();
  await expect(page.locator('#submit-code')).toBeVisible();
});

test('a practice acceptance updates the solved count without a page reload', async ({ page }) => {
  await arena(page, []);
  await page.route('**/api/runner', route => route.fulfill({ json: route.request().method() === 'GET'
    ? { languages: ['javascript'] }
    : { passed: 2, total: 2, samples: [{ passed: true, output: '5' }], practiceAcceptance: { acceptedAt: Date.now(), points: 100 } }
  }));
  await page.goto('/');
  const count = page.locator('.solved-ring > div');
  await expect(count).toHaveText('0 / 1');
  await page.locator('#practice-preview-rows a').click();
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.locator('#code-result')).toContainText('Accepted');
  await page.getByRole('link', { name: 'NSEC Battleground home' }).click();
  await expect(count).toHaveText('1 / 1');
  await expect(page.locator('.monaco-frame')).toHaveCount(0);
  await expect(page.locator('#practice-preview-rows')).toContainText('Solved');
});

test('archive search keeps the difficulty and topic matches shown in the command palette', async ({ page }) => {
  await arena(page);
  await page.goto('/');
  await expect(page.locator('#practice-preview-rows')).toContainText(problem.title);
  await page.keyboard.press('ControlOrMeta+K');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('combobox').fill('easy arrays');
  await expect(palette.getByRole('option', { name: /Sum of numbers/ })).toBeVisible();
  await palette.getByRole('option', { name: 'Search the Problem Archive' }).click();
  await expect(page.locator('#problem-search')).toHaveValue('easy arrays');
  await expect(page.locator('#problem-rows')).toContainText(problem.title);
});

test('command palette supports keyboard navigation and theme switching at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await arena(page, []);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Campus Open' }).first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.keyboard.press('ControlOrMeta+K');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  await expect(palette.getByRole('option', { name: /club/i })).toHaveCount(0);
  const input = palette.getByRole('combobox');
  await expect(input).toBeFocused();
  await input.fill('theme');
  await input.press('Enter');
  await expect(palette).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(13, 15, 25)');
  await expect(page.locator('#practice-preview .dashboard-card')).toHaveCSS('background-color', 'rgb(22, 25, 38)');
  await expect(page.getByRole('heading', { name: 'Your progress' })).toBeVisible();
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0d0f19');
  await page.keyboard.press('ControlOrMeta+K');
  await input.fill('sum arrays');
  await expect(palette.getByRole('option', { name: /Sum of numbers/ })).toBeVisible();
  await input.press('Enter');
  await expect(page).toHaveURL(/#solve\/sum$/);
  await page.getByRole('button', { name: 'Editor', exact: true }).click();
  const editor = page.frameLocator('iframe[title="Code editor"]').locator('.monaco-editor');
  await expect(editor).toBeVisible();
  await expect(page.frameLocator('iframe[title="Code editor"]').locator('.monaco-editor-background').first())
    .toHaveCSS('background-color', 'rgb(16, 20, 32)');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+K');
  await expect(palette).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test('contest tabs open upcoming details and archived standings', async ({ page }) => {
  await arena(page, []);
  const startsAt = Date.now() + 60 * 60_000;
  const upcoming = { ...event, id: 'winter-cup', title: 'Winter Cup', startsAt, endsAt: startsAt + 45 * 60_000 };
  const archived = { id: 'fall-cup', title: 'Fall Cup', startsAt: startsAt - 172_800_000, endsAt: startsAt - 86_400_000 };
  await page.route('**/api/catalog', route => route.fulfill({ json: {
    events: [event, upcoming], archivedEvents: [archived], sets: [], problems: [problem], serverTime: Date.now()
  } }));

  await page.goto('/');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('link', { name: /club/i })).toHaveCount(0);
  await page.getByRole('link', { name: 'Contests', exact: true }).click();
  await expect(page.locator('#upcoming-competitions')).toBeFocused();
  await page.getByRole('button', { name: 'View calendar' }).click();
  const calendar = page.getByRole('dialog', { name: 'Battle Calendar' });
  await expect(calendar).toContainText(upcoming.title);
  await calendar.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Details for Winter Cup' }).click();
  await expect(page).toHaveURL(/event=winter-cup#featured-battle$/);
  await expect(page.locator('#featured-battle').getByRole('heading', { name: upcoming.title })).toBeVisible();
  await expect(page.getByRole('timer')).toBeVisible();
  await page.getByRole('button', { name: 'Previous battle' }).click();
  await expect(page.locator('#featured-battle').getByRole('heading', { name: event.title })).toBeVisible();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('link', { name: 'Contests', exact: true }).click();
  const schedule = page.locator('#upcoming-competitions');
  await schedule.getByRole('button', { name: 'Running' }).click();
  await expect(schedule.getByRole('heading', { name: event.title })).toBeVisible();
  await expect(schedule.getByRole('heading', { name: upcoming.title })).toHaveCount(0);
  await schedule.getByRole('button', { name: 'Past' }).click();
  await schedule.getByRole('button', { name: 'Standings for Fall Cup' }).click();
  await expect(page).toHaveURL(/standings=fall-cup#event-leaderboard$/);
  await expect(page.getByLabel('Contest', { exact: true })).toHaveValue(archived.id);
});

test('switching themes keeps the desktop navigation and contest schedule in place', async ({ page }) => {
  await arena(page);
  await page.goto('/#upcoming-competitions');
  await expect(page.getByRole('heading', { name: 'Contests', exact: true })).toBeVisible();
  await expect(page.locator('#arena')).toBeHidden();

  const schedule = page.locator('#upcoming-competitions');
  const navigation = page.getByRole('navigation', { name: 'Main navigation' });
  const width = (await schedule.boundingBox())?.width;
  await expect(navigation.getByRole('button', { name: 'Calendar' })).toBeVisible();
  await schedule.getByRole('button', { name: 'Running' }).click();
  await expect(schedule.getByRole('heading', { name: event.title })).toBeVisible();
  await page.getByRole('button', { name: 'Switch color theme' }).click();

  await expect(page).toHaveURL(/#upcoming-competitions$/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(navigation.getByRole('button', { name: 'Calendar' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Contests', exact: true })).toBeVisible();
  await expect(page.locator('#arena')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Contest schedule' })).toBeVisible();
  expect((await schedule.boundingBox())?.width).toBe(width);
  await expect(schedule.getByRole('heading', { name: event.title })).toBeVisible();
  await expect(schedule.getByRole('button', { name: 'Running' })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('rank changes arrive over a WebSocket and update the Live Wire', async ({ page }) => {
  await arena(page);
  let update: (rows: typeof rank[]) => void = () => {};
  await page.routeWebSocket('**/api/standings-live?*', socket => {
    update = rows => socket.send(JSON.stringify({ eventId: event.id, rows }));
    update([rank, other]);
  });
  await page.goto('/');
  const first = page.locator('.featured-standings .rank-list li').first();
  await expect(first).toContainText('Ada Example');
  update([{ ...other, score: 200, solved: 2 }, rank]);
  await expect(first).toContainText('Grace Hopper');
  await expect(first.locator('.rank-up')).toHaveAttribute('aria-label', 'Moved up 1');
  await expect(page.locator('#arena-wire')).toContainText('Grace Hopper leads with 200 pts');
  await expect(page.locator('.season-rank').first()).toContainText('Ada Example');
});

test('the full standings table only mounts while viewing the leaderboard', async ({ page }) => {
  const players = Array.from({ length: 100 }, (_, i) => ({ ...rank, key: String(i), name: 'Player ' + i, personal: i === 99 }));
  await arena(page, players);
  await page.goto('/');
  const rows = page.locator('#leaderboard-rows tr');
  await expect(page.locator('.season-rank')).toHaveCount(6);
  await expect(page.locator('.season-rank').last()).toContainText('Player 99');
  await expect(rows).toHaveCount(0);
  await page.getByRole('link', { name: 'Full Rankings' }).click();
  await expect(rows).toHaveCount(players.length);
  await page.goBack();
  await expect(rows).toHaveCount(0);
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
  const scan = () => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect((await scan()).violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) }))).toEqual([]);
  await page.keyboard.press('ControlOrMeta+K');
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
  expect((await scan()).violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) }))).toEqual([]);
});

test('rankings fall back to a read-only request when the WebSocket closes', async ({ page }) => {
  await arena(page);
  let reads = 0;
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/leaderboard' && url.searchParams.get('event') === event.id && request.method() === 'GET') reads++;
  });
  await page.routeWebSocket('**/api/standings-live?*', socket => socket.close());
  await page.goto('/');
  await expect(page.locator('.featured-standings .rank-list li').first()).toContainText('Ada Example');
  await expect.poll(() => reads, { timeout: 16_000 }).toBeGreaterThan(1);
});

test('reloading preserves contest warnings and a tab switch uses one warning', async ({ page }) => {
  const { lastAttempt } = await arena(page, [], { ...event, tabSwitchRule: true });
  await page.goto('/');
  await page.getByRole('button', { name: 'Join Battle', exact: true }).click();
  await page.getByRole('button', { name: 'Start Contest', exact: true }).click();
  await expect(page.locator('#switch-usage')).toContainText('0 of 2');
  await page.reload();
  await expect(page.locator('#switch-usage')).toContainText('0 of 2');
  expect(lastAttempt()?.tabSwitches).toBe(0);

  // Background tabs stay visible in headless Chromium.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const warning = page.getByRole('dialog', { name: 'Tab switch warning 1 of 2' });
  await warning.getByRole('button', { name: 'Back to Contest' }).click();
  await expect(warning).toBeHidden();
  expect(lastAttempt()?.tabSwitches).toBe(1);
  expect(lastAttempt()?.warningsSeen).toBe(1);
});

test('an unsynced contest draft survives leaving and practice stays accessible while the timer runs', async ({ page }) => {
  const { lastAttempt, dropDrafts } = await arena(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: 'Join Battle', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Enter Campus Open' });
  await expect(dialog).toContainText('Tab switches are allowed');
  await dialog.getByRole('button', { name: 'Start Contest', exact: true }).click();
  await expect(page).toHaveURL(/#contest-solve\/sum$/);
  await expect(page.locator('#switch-usage')).toHaveCount(0);
  const editor = page.frameLocator('iframe[title="Code editor"]').locator('.monaco-editor');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  dropDrafts(true);
  const source = 'function solve(a, b) { return a + b; }';
  await page.keyboard.insertText(source);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('nsec-contest:sample-attempt:draft:sum:javascript'))).toContain(source);
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Practice' }).click();
  await expect(page.getByRole('heading', { name: 'Problem Archive' })).toBeVisible();
  await page.getByRole('link', { name: problem.title }).click();
  await expect(page).toHaveURL(/#solve\/sum$/);
  await expect(page.getByRole('button', { name: 'Finish Contest' })).toHaveCount(0);
  expect(lastAttempt()?.drafts.sum).toBeUndefined();

  dropDrafts(false);
  await page.goto('/');
  await page.locator('#header-entry').click();
  await expect(editor.locator('.view-lines')).toContainText(/return\s+a\s+\+\s+b/);
  await expect.poll(() => lastAttempt()?.drafts.sum).toBe(source);
});

test('practice and archived event rankings show their own scores and academic details', async ({ page }) => {
  await arena(page, []);
  const ended = { id: 'prior-cup', title: 'Prior Cup', startsAt: Date.now() - 7200_000, endsAt: Date.now() - 3600_000 };
  await page.route('**/api/catalog', route => route.fulfill({ json: {
    sets: [], events: [event], archivedEvents: [ended], problems: [problem], serverTime: Date.now()
  } }));
  await page.route('**/api/leaderboard*', route => {
    const eventId = new URL(route.request().url()).searchParams.get('event');
    const rows = eventId === ended.id ? [{ ...other, stream: 'ECE', yearOfStudy: 4 }]
      : eventId ? [] : [{ ...rank, score: 500, stream: 'CSE', yearOfStudy: 2 }];
    return route.fulfill({ json: { standings: rows } });
  });
  await page.goto('/#leaderboard');
  const rows = page.locator('#leaderboard-rows');
  await expect(rows.getByRole('row', { name: /Ada Example/ })).toContainText(/CSE\s*2\s*1\s*500/);
  await page.getByRole('navigation', { name: 'Leaderboard type' }).getByRole('link', { name: 'Events' }).click();
  await page.getByLabel('Contest', { exact: true }).selectOption({ label: 'Prior Cup (Ended)' });
  await expect(rows.getByRole('row', { name: /Grace Hopper/ })).toContainText(/ECE\s*4\s*0 \/ 1\s*0/);
  await expect(rows.getByText('Ada Example')).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Contest', { exact: true })).toHaveValue(ended.id);

  const tabs = page.getByRole('navigation', { name: 'Leaderboard type' });
  await tabs.getByRole('link', { name: 'Practice' }).click();
  await expect(rows).toContainText(rank.name);
  await tabs.getByRole('link', { name: 'Events' }).click();
  await page.getByLabel('Contest', { exact: true }).selectOption(event.id);
  await expect(rows).toContainText('No participants yet');
  await page.goBack();
  await expect(rows).toContainText(rank.name);
  await page.goBack();
  await expect(page).toHaveURL(/standings=prior-cup#event-leaderboard$/);
  await expect(page.getByLabel('Contest', { exact: true })).toHaveValue(ended.id);
  await expect(rows).toContainText(other.name);
});

test('Codeforces opens its statement and samples in the arena, runs plain input and restores drafts', async ({ page }) => {
  await arena(page, []);
  const challenge = { contestId: 4, index: 'A', title: 'Watermelon', rating: 800, tags: ['math'] };
  const source = 'console.log(require("node:fs").readFileSync(0, "utf8").trim());';
  let statementRequests = 0;
  await page.route('**/api/codeforces?**', route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get('view') === 'search') {
      const problems = query.has('q') ? [challenge] : [challenge, { ...challenge, contestId: 44, title: 'Watermelon Stand' }];
      return route.fulfill({ json: { problems, total: problems.length, page: 1, limit: 30 } });
    }
    expect(query.get('contest')).toBe('4');
    expect(query.get('index')).toBe('A');
    if (++statementRequests === 1) return route.fulfill({ status: 503, json: { error: 'Try again.' } });
    return route.fulfill({ json: { problem: {
      ...challenge, description: 'Archived example statement containing $$$n^2$$$.', input: 'Read one integer.',
      output: 'Print the integer.', note: 'Sample explanation. $$n^2$$', archiveSource: 'open-r1',
      examples: [{ input: '8\n', output: '8' }, { input: '17\n', output: '17' }]
    } } });
  });
  await page.route('**/api/runner', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { languages: ['javascript'] } });
    expect(route.request().postDataJSON()).toEqual({ mode: 'stdin', source, language: 'javascript', stdin: '8\n' });
    return route.fulfill({ json: { output: '8\n', truncated: false } });
  });
  await page.goto('/#problems');
  await page.getByLabel('Problem set').selectOption({ label: 'Codeforces' });
  await page.getByLabel('Search problems').fill('4/A Watermelon');
  const link = page.getByRole('link', { name: challenge.title, exact: true });
  await expect(link).toHaveAttribute('href', '#codeforces/4/A');
  await expect(page.getByRole('link', { name: 'Watermelon Stand' })).toHaveCount(0);
  await link.click();
  await expect(page).toHaveURL(/#codeforces\/4\/A$/);
  await expect(page.getByRole('heading', { name: challenge.title })).toBeVisible();
  await page.getByRole('button', { name: 'Retry Statement' }).click();
  await expect(page.locator('.problem-description')).toContainText('Archived example statement');
  await expect(page.locator('.problem-description math')).toBeVisible();
  await expect(page.locator('.codeforces-text math')).toHaveCount(2);
  await expect(page.getByText('Read one integer.', { exact: true })).toBeVisible();
  await expect(page.getByText('Print the integer.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /Codeforces statement/ })).toHaveAttribute('href', 'https://codeforces.com/problemset/problem/4/A');
  const editor = page.frameLocator('iframe[title="Code editor"]').locator('.monaco-editor');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(source);
  await expect(page.getByLabel('Input', { exact: true })).toHaveValue('8\n');
  await expect(page.getByLabel('Expected output (optional)')).toHaveValue('8');
  await page.getByRole('button', { name: 'Sample 2' }).click();
  await expect(page.getByLabel('Input', { exact: true })).toHaveValue('17\n');
  await page.getByRole('button', { name: 'Sample 1' }).click();
  await page.getByRole('button', { name: 'Run test', exact: true }).click();
  await expect(page.locator('#code-result')).toHaveText('Output matches');
  await expect(page.locator('#custom-test-output')).toHaveText('8');
  await page.getByLabel('Expected output (optional)').fill('9');
  await expect(page.getByText('Code or test data has changed since this run.')).toBeVisible();
  await page.getByRole('button', { name: 'Run test', exact: true }).click();
  await expect(page.locator('#code-result')).toHaveText('Output differs');
  await page.reload();
  await expect(editor.locator('.view-lines')).toContainText('readFileSync');
  await expect(page.getByLabel('Expected output (optional)')).toHaveValue('9');
  await page.getByRole('link', { name: 'Codeforces problems' }).click();
  await expect(page.getByLabel('Problem set')).toHaveValue('external:codeforces');
  await expect(link).toBeVisible();
});

test('HackerRank and LeetCode links open separate practice workspaces with their own tests', async ({ page }) => {
  await arena(page, []);
  const submissions: Record<string, unknown>[] = [];
  await page.route('**/api/runner', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { languages: ['javascript', 'python', 'cpp'] } });
    const run = route.request().postDataJSON();
    submissions.push(run);
    return route.fulfill({ json: { output: run.mode === 'function' ? '[0,1]' : '6\n', truncated: false } });
  });
  await page.goto('/#problems');
  const problemSet = page.getByLabel('Problem set');
  const url = page.getByLabel('Public practice problem URL');
  const open = page.getByRole('button', { name: 'Open Workspace' });
  await problemSet.selectOption({ label: 'HackerRank' });
  await url.fill('https://hackerrank.com.challenges.example/challenges/solve-me-first/problem');
  await open.click();
  await expect(page.getByRole('alert')).toContainText('Enter a public HackerRank');
  await url.fill('https://www.hackerrank.com/challenges/solve-me-first/problem');
  await open.click();
  await expect(page).toHaveURL(/#hackerrank\/solve-me-first$/);
  await expect(page.getByRole('link', { name: /HackerRank statement/ })).toHaveAttribute('href', 'https://www.hackerrank.com/challenges/solve-me-first/problem');
  await page.getByLabel('Input', { exact: true }).fill('2\n4\n');
  await page.getByLabel('Expected output (optional)').fill('6');
  await page.getByRole('button', { name: 'Run test', exact: true }).click();
  await expect(page.locator('#code-result')).toHaveText('Output matches');
  expect(submissions[0]).toMatchObject({ mode: 'stdin', stdin: '2\n4\n' });
  await page.getByRole('link', { name: 'HackerRank problems' }).click();
  await expect(page.getByRole('link', { name: 'Solve Me First' })).toBeVisible();

  await problemSet.selectOption({ label: 'LeetCode' });
  await url.fill('https://leetcode.com/problems/two-sum/description/');
  await open.click();
  await expect(page).toHaveURL(/#leetcode\/two-sum$/);
  await expect(page.getByRole('link', { name: /LeetCode statement/ })).toHaveAttribute('href', 'https://leetcode.com/problems/two-sum/');
  await expect(page.getByLabel('Programming language').locator('option')).toHaveCount(2);
  await page.getByLabel('Function or method name').fill('twoSum');
  await page.getByLabel('Arguments (JSON array)').fill('[[2,7],9]');
  await page.getByLabel('Expected result (optional JSON)').fill('[0, 1]');
  await page.getByRole('button', { name: 'Run test', exact: true }).click();
  await expect(page.locator('#code-result')).toHaveText('Output matches');
  expect(submissions[1]).toMatchObject({ mode: 'function', method: 'twoSum', args: [[2, 7], 9] });
  await page.reload();
  await expect(page.getByLabel('Function or method name')).toHaveValue('twoSum');
  await expect(page.getByLabel('Arguments (JSON array)')).toHaveValue('[[2,7],9]');
});

test('a Codeforces question in a published set opens in the arena and returns to the same set', async ({ page }) => {
  await arena(page, []);
  const linked = { contestId: 4, index: 'A', title: 'Watermelon', rating: 800, tags: ['math'] };
  const set = { id: 'basics', title: 'Mixed Basics', published: true, practiceAvailable: true,
    sharedChallengeIds: [problem.id], codeforcesProblems: [linked] };
  await page.route('**/api/catalog', route =>
    route.fulfill({ json: { events: [event], sets: [set], problems: [problem], serverTime: Date.now() } }));
  await page.route('**/api/codeforces?contest=4&index=A', route => route.fulfill({ json: { problem: {
    ...linked, description: 'Split a watermelon into even weights.', input: 'One integer.', output: 'YES or NO.',
    examples: [{ input: '8', output: 'YES' }]
  } } }));
  await page.goto('/?practice=basics#problems');
  const link = page.getByRole('link', { name: 'Watermelon' });
  await expect(page.getByRole('link', { name: problem.title })).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/practice=basics#codeforces\/4\/A$/);
  await expect(page.getByText('Split a watermelon into even weights.')).toBeVisible();
  await page.getByRole('link', { name: 'Codeforces problems' }).click();
  await expect(page.getByLabel('Problem set')).toHaveValue('basics');
  await expect(link).toBeVisible();
});

test('unassigned practice drafts need explicit recovery and remain separate after switching accounts', async ({ page }) => {
  await arena(page, []);
  let practiceKey = 'first';
  await page.route('**/api/auth/session', route => route.fulfill({ json: { practiceKey, user: { name: 'Test Student', role: 'student' } } }));
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('nsec-battleground-v1', JSON.stringify({
    practice: { drafts: { sum: 'function solve() { return 9331; }' } }
  })));
  async function openProfile() {
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('button', { name: /Profile settings/ }).click();
  }
  await openProfile();
  await page.getByRole('button', { name: 'Restore my older practice drafts' }).click();
  await expect(page.locator('#practice-restored')).toContainText('Practice restored');
  await page.locator('#cancel-profile').click();
  await page.locator('#practice-preview-rows a').click();
  const editor = page.frameLocator('iframe[title="Code editor"]').locator('.view-lines');
  await expect(editor).toContainText('9331');
  practiceKey = 'second';
  await page.reload();
  await expect(editor).toContainText('Write your solution');
  await openProfile();
  await expect(page.locator('#older-practice')).toBeHidden();
  practiceKey = 'first';
  await page.reload();
  await expect(editor).toContainText('9331');
});

test('the dashboard receives a practice verdict after leaving the editor', async ({ page }) => {
  await arena(page, []);
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/runner', async route => {
    if (route.request().method() === 'GET') return route.fallback();
    await wait;
    return route.fulfill({ json: { passed: 2, total: 2, samples: [{ passed: true, output: '5' }],
      practiceAcceptance: { acceptedAt: Date.now(), points: 100 } } });
  });
  await page.goto('/');
  await page.locator('#practice-preview-rows a').click();
  const request = page.waitForRequest(request => request.url().endsWith('/api/runner') && request.method() === 'POST');
  await page.locator('#submit-code').click();
  await request;
  await page.getByRole('link', { name: 'NSEC Battleground home' }).click();
  const count = page.locator('.solved-ring > div');
  await expect(count).toHaveText('0 / 1');
  release();
  await expect(count).toHaveText('1 / 1');
});

test('a submitted contest solution reaches the judge when the student leaves during the save', async ({ page }) => {
  const { judged } = await arena(page, []);
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/student/attempt', async route => {
    if (route.request().postDataJSON()?.action === 'submit') await wait;
    return route.fallback();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Join Battle', exact: true }).click();
  await page.getByRole('button', { name: 'Start Contest', exact: true }).click();
  const request = page.waitForRequest(request => request.url().endsWith('/api/student/attempt') && request.postDataJSON()?.action === 'submit');
  await page.locator('#submit-code').click();
  await request;
  await page.getByRole('link', { name: 'NSEC Battleground home' }).click();
  await expect(page.locator('.solved-ring > div')).toBeVisible();
  release();
  await expect.poll(() => judged).toEqual(['sum']);
});

test('practice search and difficulty filters do not hide contest questions', async ({ page }) => {
  await arena(page, []);
  await page.goto('/#problems');
  await page.locator('#problem-search').fill('unmatched');
  await page.locator('[data-filter="hard"]').click();
  await page.getByRole('link', { name: 'NSEC Battleground home' }).click();
  await page.getByRole('button', { name: 'Join Battle', exact: true }).click();
  await page.getByRole('button', { name: 'Start Contest', exact: true }).click();
  await expect(page.locator('#submit-code')).toBeVisible();
  await page.evaluate(() => { location.hash = '#contest'; });
  await expect(page.locator('#problem-search')).toHaveValue('');
  await expect(page.locator('#problem-rows')).toContainText(problem.title);
  await page.evaluate(() => { location.hash = '#problems'; });
  await expect(page.locator('#problem-search')).toHaveValue('unmatched');
  await expect(page.locator('[data-filter="hard"]')).toHaveAttribute('aria-pressed', 'true');
});

test('a second dashboard tab picks up server-confirmed practice solves', async ({ page, context }) => {
  const editor = await context.newPage();
  let solved = false;
  const acceptance = { acceptedAt: Date.now(), points: 100 };
  for (const tab of [page, editor]) {
    await arena(tab, []);
    await tab.route('**/api/auth/session', route => route.fulfill({ json: {
      user: { name: 'Test Student', role: 'student' }, practiceKey: 'student', practiceAccepted: solved ? { sum: acceptance } : {}
    } }));
  }
  await editor.route('**/api/runner', route => {
    if (route.request().method() === 'GET') return route.fallback();
    solved = true;
    return route.fulfill({ json: { passed: 2, total: 2, samples: [{ passed: true, output: '5' }], practiceAcceptance: acceptance } });
  });
  await page.goto('/');
  const count = page.locator('.solved-ring > div');
  await expect(count).toHaveText('0 / 1');
  await editor.goto('/#solve/sum');
  await editor.locator('#submit-code').click();
  await expect(editor.locator('#code-result')).toContainText('Accepted');
  await expect(count).toHaveText('1 / 1');
});
