import { expect, test, type Page } from '@playwright/test';

const challenge = {
  title: 'Is even?', difficulty: 'Easy', points: 100, signature: 'solve(input)', tags: [],
  description: 'Return whether the integer is even.', input: 'An integer.', output: 'A boolean.',
  constraints: 'The integer is between 0 and 100.',
  samples: [{ args: [2], expected: true }], checks: [{ args: [3], expected: false }]
};

type ProblemSet = { id: string; title: string; description: string; published: boolean };
type Battle = { id: string; title: string; setId: string; published: boolean; startsAt: number | null; endsAt: number | null; durationMinutes: number };
type Catalog = { events: Battle[]; sets: ProblemSet[]; problems: (typeof challenge & { id: string; setId: string })[] };

async function openAdmin(page: Page, sets: ProblemSet[] = [], events: Battle[] = []) {
  let catalog: Catalog = { events, sets, problems: [] };
  let submitted: Catalog | undefined;
  let revision = 0;
  await page.route('**/api/admin/catalog', async route => {
    if (route.request().method() === 'PUT') {
      const update = route.request().postDataJSON();
      expect(update.revision).toBe(revision);
      submitted = update.catalog as Catalog;
      catalog = { ...submitted, events: submitted.events.map(event => ({ ...event,
        endsAt: event.startsAt === null ? null : event.startsAt + event.durationMinutes * 60_000
      })) };
      revision++;
    }
    await route.fulfill({ json: { catalog, revision, canManageAdmins: false } });
  });
  await page.goto('/admin.html');
  await page.getByRole('button', { name: 'Problem Sets', exact: true }).click();
  return { current: () => ({ catalog, revision, submitted }) };
}

async function fillChallenge(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Add Challenge' });
  await dialog.getByLabel('Title', { exact: true }).fill(challenge.title);
  await dialog.getByLabel('Problem statement').fill(challenge.description);
  await dialog.getByLabel('Input format').fill(challenge.input);
  await dialog.getByLabel('Output format').fill(challenge.output);
  await dialog.getByLabel('Constraints').fill(challenge.constraints);
  const samples = dialog.getByRole('group', { name: 'Sample tests' });
  await samples.getByLabel('Input arguments').fill('[2]');
  await samples.getByLabel('Expected output').fill('true');
  const checks = dialog.getByRole('group', { name: 'Additional tests' });
  await checks.getByRole('button', { name: 'Add Additional Test' }).click();
  await checks.getByLabel('Input arguments').fill('[3]');
  return { dialog, checks };
}

test('admins can create and publish a set with a fully specified challenge in one save', async ({ page }) => {
  const { current } = await openAdmin(page);
  await page.getByRole('button', { name: 'Add Problem Set' }).click();
  const set = page.getByRole('dialog', { name: 'Add Problem Set' });
  await set.getByLabel('Title').fill('Number Basics');
  await set.getByLabel('Description').fill('Practice integer operations.');
  await set.getByLabel('Publish on the arena').check();
  await set.getByRole('button', { name: 'Publish Set' }).click();
  await expect(set.getByRole('alert')).toHaveText('Add a challenge before publishing this set.');
  expect(current().revision).toBe(0);

  await set.getByRole('button', { name: 'Add Challenge' }).click();
  const { dialog, checks } = await fillChallenge(page);
  await checks.getByLabel('Expected output').fill('"false"');
  await dialog.getByRole('button', { name: 'Add to Set' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Additional test 1 needs a finite number, true, or false as its expected output.');
  await checks.getByLabel('Expected output').fill('false');
  await dialog.getByRole('button', { name: 'Add to Set' }).click();
  await expect(set.getByText(challenge.title)).toBeVisible();
  expect(current().revision).toBe(0);

  await set.getByRole('button', { name: 'Publish Set' }).click();
  const row = page.getByRole('row', { name: /Number Basics/ });
  await expect(row.getByText('Published')).toBeVisible();
  const { catalog, revision } = current();
  expect(revision).toBe(1);
  expect(catalog.sets).toEqual([{ id: expect.any(String), title: 'Number Basics', description: 'Practice integer operations.', published: true }]);
  expect(catalog.problems).toEqual([{ ...challenge, id: expect.any(String), setId: catalog.sets[0].id }]);
});

test('admins can add and edit a challenge in an existing draft before publishing it', async ({ page }) => {
  const { current } = await openAdmin(page, [{ id: 'draft', title: 'Existing Draft', description: '', published: false }]);
  const row = page.getByRole('row', { name: /Existing Draft/ });
  await row.getByRole('button', { name: 'Edit' }).click();
  const set = page.getByRole('dialog', { name: 'Edit Problem Set' });
  await set.getByRole('button', { name: 'Add Challenge' }).click();
  const { dialog, checks } = await fillChallenge(page);
  await checks.getByLabel('Expected output').fill('false');
  await dialog.getByRole('button', { name: 'Add to Set' }).click();
  await set.getByRole('button', { name: 'Save Draft' }).click();
  await expect(set).toBeHidden();
  await expect(row.getByText('Draft', { exact: true })).toBeVisible();
  expect(current().catalog.problems[0].setId).toBe('draft');

  await row.getByRole('button', { name: 'Edit' }).click();
  await set.getByRole('button', { name: 'Edit ' + challenge.title }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Challenge' });
  await expect(edit.getByLabel('Input format')).toHaveValue(challenge.input);
  await expect(edit.getByRole('group', { name: 'Additional tests' }).getByLabel('Expected output')).toHaveValue('false');
  await edit.getByLabel('Constraints').fill('The integer is between -100 and 100.');
  await edit.getByRole('button', { name: 'Update Challenge' }).click();
  await set.getByLabel('Publish on the arena').check();
  await set.getByRole('button', { name: 'Publish Set' }).click();
  await expect(row.getByText('Published')).toBeVisible();
  expect(current().catalog.problems).toHaveLength(1);
  expect(current().catalog.problems[0].constraints).toBe('The integer is between -100 and 100.');
});

test('admins can change the opening time and limit of a live event without entering a closing time', async ({ page }) => {
  const startsAt = Date.now() - 15 * 60_000;
  const live = { id: 'live', title: 'Live Battle', setId: 'training', published: true, startsAt,
    endsAt: startsAt + 45 * 60_000, durationMinutes: 45 };
  const { current } = await openAdmin(page, [{ id: 'training', title: 'Training', description: '', published: true }], [live]);
  await page.getByRole('button', { name: 'Events', exact: true }).click();
  const row = page.getByRole('row', { name: /Live Battle/ });
  await expect(row.getByText('Live', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Event' });
  const opening = dialog.getByLabel('Opens (local time)');
  const earlier = await opening.evaluate(input => {
    const previous = new Date((input as HTMLInputElement).value);
    return new Date(previous.getTime() - previous.getTimezoneOffset() * 60_000 - 5 * 60_000).toISOString().slice(0, 16);
  });
  await opening.fill(earlier);
  await dialog.getByLabel('Time limit (minutes)').fill('75');
  await expect(dialog.getByLabel('Closes (local time)')).toHaveCount(0);
  await expect(dialog.getByRole('status')).toContainText('Closes');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(row.getByText('Live', { exact: true })).toBeVisible();
  await expect(row).toContainText('75 min');
  const { catalog, submitted } = current();
  expect(submitted?.events[0]).not.toHaveProperty('endsAt');
  expect(catalog.events[0].startsAt).toBeLessThan(startsAt);
  expect(catalog.events[0].endsAt).toBe(catalog.events[0].startsAt! + 75 * 60_000);
});
