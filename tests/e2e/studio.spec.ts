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
  // The tutor circles that line in its own pen; the pupil's ink is untouched.
  const pen = page.getByLabel('Tutor’s drawing').first();
  await expect(pen.locator('path')).not.toHaveCount(0);
  await expect(pen).toContainText('look here');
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
  // Live replies may be worded by Claude, so assert on what the tutor reacted to.
  const tutor = page.locator('.tutor');
  const box2 = page.getByLabel('Answer or thinking');
  const send = page.getByRole('button', { name: 'Send' });

  const paper = page.getByRole('img', { name: 'Your working' });
  await paper.scrollIntoViewIfNeeded();
  const box = (await paper.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 50, { steps: 4 });
  await page.mouse.up();
  await expect(paper.locator('path')).toHaveCount(1);

  await box2.fill('I should not add them');
  await send.click();
  await expect(page.getByText('I should not add them')).toBeVisible();
  await expect(tutor).toHaveAttribute('data-cue', 'listening');

  await box2.fill('1/4');
  await send.click();
  await expect(tutor).toHaveAttribute('data-cue', 'slip:subtracts');
  await expect(paper.locator('.tutor-ink path')).toHaveCount(1);
  // On a phone the paper sits above the tutor's words and the dock stays on screen.
  const dock = (await page.locator('.dock').boundingBox())!;
  const mute = (await page.locator('.mute').boundingBox())!;
  const view = page.viewportSize()!;
  expect(dock.y + dock.height).toBeLessThanOrEqual(view.height);
  expect(Math.min(mute.width, mute.height)).toBeGreaterThanOrEqual(44);
  if (view.width < 600)
    expect((await paper.boundingBox())!.y).toBeLessThan(
      (await tutor.boundingBox())!.y,
    );
  await page.screenshot({ path: test.info().outputPath('marked.png') });
  // The pupil can tell the tutor it marked the wrong thing, and clear the page.
  await page.getByRole('button', { name: 'Not what I wrote' }).click();
  await expect(tutor).toHaveAttribute('data-cue', 'misread');
  await expect(paper.locator('.tutor-ink path')).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear the page' }).click();
  await expect(paper.locator('path')).toHaveCount(0);
  await box2.fill('6/16');
  await send.click();
  await expect(tutor).toHaveAttribute('data-cue', 'correct');
  await page.getByRole('button', { name: 'Try one on your own' }).click();
  await expect(page.getByRole('heading', { name: /ribbon/ })).toBeVisible();
  await expect(paper.locator('path')).toHaveCount(0);

  await page.getByRole('button', { name: 'Hint' }).click();
  await expect(paper.locator('.tutor-ink')).toContainText('the ribbon');
  await box2.fill('1/6');
  await send.click();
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
