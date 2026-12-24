import { expect, test, type Page } from '@playwright/test';

const noSideScroll = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(0);

test('judge demo runs with one click and the parent can replay it', async ({
  page,
}) => {
  await page.goto('/?speed=12');
  await expect(
    page.getByRole('heading', { name: /Mei has 3\/4/ }),
  ).toBeVisible();
  await noSideScroll(page);

  await page.getByRole('button', { name: 'Play the judge demo' }).click();
  // The spoken misconception is caught before any answer is checked.
  await expect(page.getByRole('status')).toContainText('joining two amounts');
  await page.getByRole('button', { name: 'Open the parent replay' }).click();

  const evidence = page.getByRole('region', { name: 'Evidence' });
  await expect(evidence).toContainText('said 1× · wrote 1× · corrected later');
  await expect(evidence).toContainText(
    'answered correctly first time with no hints',
  );
  await expect(evidence).toContainText(
    'it does not yet show the skill is secure',
  );
  await expect(evidence.getByText('Stopped to think for')).toBeVisible();
  await expect(
    evidence.getByRole('link', { name: 'Replay file' }),
  ).toBeVisible();
  await noSideScroll(page);

  // Scrubbing back to the wrong first attempt shows that ink, not the final page.
  const replay = page.getByRole('region', { name: 'Ink replay' });
  const strokes = replay.locator('svg.ink path');
  const finished = await strokes.count();
  await evidence.getByRole('button', { name: /5\/4 · not yet/ }).click();
  await expect(replay).toContainText('Question 1');
  expect(await strokes.count()).toBeGreaterThan(0);
  await replay.getByRole('button', { name: 'Back to start' }).click();
  await expect(strokes).toHaveCount(0);
  await replay.getByRole('button', { name: '4×' }).click();
  await replay.getByRole('button', { name: 'Play replay' }).click();
  await expect(replay).toContainText('“Mei has three quarters');
  const scrub = replay.getByLabel('Replay position');
  await scrub.fill((await scrub.getAttribute('max'))!);
  await expect(strokes).toHaveCount(finished);
});

test('a pupil without a microphone is coached and not called independent after help', async ({
  page,
}) => {
  await page.goto('/');
  const coach = page.getByRole('status');

  const paper = page.getByRole('img', { name: 'Your working' });
  await paper.scrollIntoViewIfNeeded();
  const box = (await paper.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 50, { steps: 4 });
  await page.mouse.up();
  await expect(paper.locator('path')).toHaveCount(1);

  await page.getByLabel('Type your thinking').fill('I should not add them');
  await page.getByRole('button', { name: 'Add thinking' }).click();
  await expect(page.getByText('I should not add them')).toBeVisible();
  await expect(coach).not.toContainText('joining two amounts');

  await page.getByLabel('My answer').fill('1/4');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(coach).toContainText('taking the fraction away');
  await page.getByLabel('My answer').fill('hello');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(coach).toContainText('as a fraction');
  await page.getByLabel('My answer').fill('6/16');
  await page.getByRole('button', { name: 'Check' }).click();
  await page.getByRole('button', { name: 'Try one on your own' }).click();
  await expect(page.getByRole('heading', { name: /ribbon/ })).toBeVisible();
  await expect(paper.locator('path')).toHaveCount(0);

  await page.getByRole('button', { name: /Hint/ }).click();
  await page.getByLabel('My answer').fill('1/6');
  await page.getByRole('button', { name: 'Check' }).click();
  await page.getByRole('button', { name: /Finish and share/ }).click();
  await page.getByRole('button', { name: 'Open the parent replay' }).click();

  const evidence = page.getByRole('region', { name: 'Evidence' });
  await expect(evidence).toContainText('not yet independent');
  await expect(evidence).toContainText('Takes one fraction away');
  // Reloading keeps the session: it lives in Convex, not the page.
  await page.reload();
  await expect(page.getByRole('region', { name: 'Evidence' })).toContainText(
    'not yet independent',
  );
});
