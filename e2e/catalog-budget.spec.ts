// Local regression for the mobile catalog budget: the first real library
// card must appear before 700px at 390px width. This exists because the
// play-counter provenance disclosure added by the PR #35 refactor pushed the
// first card to 714px, which failed only in the production E2E job.
import { test, expect } from '@playwright/test';
import { installPublicCatalogFixture } from './fixtures/public-catalog';

test.beforeEach(async ({ page, baseURL }) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
  await installPublicCatalogFixture(page, baseURL!);
});

test('mobile library reaches real content before 700px without the seeded play counter', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/explore', { waitUntil: 'networkidle' });
  const card = page.locator('.explore-quiz-card').first();
  await expect(card).toBeVisible();
  expect((await card.boundingBox())!.y).toBeLessThan(700);
  // The counter is seeded, so cards must not show it or imply popularity.
  await expect(card).not.toContainText(/\bplays\b/i);
  await expect(page.getByRole('button', { name: /Most Played/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Featured', exact: true })).toHaveAttribute('title', /not on verified popularity/);
});

test('a complete quiz and its actions fit a short phone', async ({page}) => {
  await page.setViewportSize({width:375,height:667});
  await page.goto('/explore', {waitUntil:'networkidle'});
  const card = page.locator('.explore-quiz-card').first();
  await expect(card).toBeInViewport({ratio:1});
  await expect(card.locator('img.topic-print')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

for (const width of [390, 1440]) {
  test(`reselecting Explore keeps the current history entry at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/explore');
    await expect(page.locator('.explore-quiz-card').first()).toBeVisible();
    const entry = await page.evaluate(() => history.state?.quizworldExploreEntry);
    expect(entry).toBeTruthy();
    const search = page.locator('.explore-search-input');
    await search.fill('Local UX');
    if (width === 390) await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.locator('a[href="/explore"]:visible').filter({ hasText: 'Explore' }).first().click();
    await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeHidden();
    await expect(search).toHaveValue('Local UX');
    await expect(page.locator('.explore-results-badge')).toHaveText(/1 results?/);
    expect(await page.evaluate(() => history.state?.quizworldExploreEntry)).toBe(entry);
  });
}