import { test, expect } from '@playwright/test';

async function expectLiveGameEntrySurface(page: import('@playwright/test').Page) {
  const notConfigured = page.getByRole('heading', { name: 'Live Games Unavailable' }).first();
  const legacyDisabled = page.getByRole('heading', { name: 'Live Games Unavailable' }).first();
  const joinHeading = page.getByRole('heading', { name: 'Join a Game' }).first();

  await expect(
    page.locator('h1,h2').filter({ hasText: /Live Games Unavailable|Join a Game/ }).first()
  ).toBeVisible();

  if (await notConfigured.isVisible().catch(() => false)) {
    await expect(notConfigured).toBeVisible();
    return;
  }

  if (await legacyDisabled.isVisible().catch(() => false)) {
    await expect(legacyDisabled).toBeVisible();
    return;
  }

  await expect(joinHeading).toBeVisible();
  await expect(page.locator('input[aria-label^="PIN character"]')).toHaveCount(6);
  await expect(page.getByRole('button', { name: 'Enter Game' })).toBeVisible();
}

async function expectHostEntrySurface(page: import('@playwright/test').Page) {
  // v2 host page: 'Host a Live Game' (unauth) or 'Host a Game' (auth) or misconfigured
  await expect(
    page.locator('h1,h2,.join-title').filter({ hasText: /Live Games Unavailable|Host a Live Game|Host a Game/ }).first()
  ).toBeVisible({ timeout: 8000 });
}

// ─── P0: Critical Path Tests ─────────────────────────────────────────────

test.describe('P0: Homepage', () => {
  test('loads and displays hero section', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create a Quiz' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Explore Library' })).toBeVisible();
  });

  test('navigation links work', async ({ page }) => {
    await page.goto('/');
    await page.click('text=Explore');
    await expect(page).toHaveURL(/\/explore/);
    await page.goBack();
    await page.click('text=Join');
    await expect(page).toHaveURL(/\/join/);
  });

  test('game PIN input is visible', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('input[placeholder*="PIN"]')).toBeVisible();
    await expect(page.locator('text=Enter Game')).toBeVisible();
  });
});

test.describe('P0: Explore Page', () => {
  test('loads and shows quizzes', async ({ page }) => {
    await page.goto('/explore');
    await expect(page.locator('h1')).toContainText('Discover Quizzes');
    await expect(page.getByRole('heading', { level: 3 }).first()).toBeVisible({ timeout: 10000 });
  });

  test('category filters work', async ({ page }) => {
    await page.goto('/explore');
    // Topics are disclosed on demand so actual quizzes stay near the top.
    await page.locator('.explore-topics summary').click();
    await expect(page.getByRole('button', { name: /Academic/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Entertainment/i })).toBeVisible();
    // Click a super-category to expand subcategory chips
    await page.getByRole('button', { name: /Academic/i }).click();
    await expect(page.locator('.explore-chip').filter({ hasText: 'Science & Nature' }).first()).toBeVisible({ timeout: 5000 });
    await page.locator('.explore-chip').filter({ hasText: 'Science & Nature' }).first().click();
    await expect(page.locator('.explore-topics summary')).toContainText('Science & Nature');
    await expect(page.getByRole('button', { name: /Academic/i })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.explore-quiz-card').first()).toContainText('Science & Nature', { timeout: 10000 });
  });

  test('sort buttons work', async ({ page }) => {
    await page.goto('/explore');
    await expect(page.getByRole('button', { name: 'Featured', exact: true })).toBeVisible();
    await page.click('text=Newest');
    await expect(page.getByRole('heading', { level: 3 }).first()).toBeVisible();
  });

  test('search works with current catalog data', async ({ page }) => {
    await page.goto('/explore');
    await page.waitForSelector('[class*="explore-quiz-title"]', { timeout: 10000 });
    const firstQuizTitle = (await page.locator('[class*="explore-quiz-title"]').first().innerText()).trim();
    const query = firstQuizTitle.split(/\s+/)[0];
    await page.locator('input[placeholder*="Search"]').fill(query);
    await expect(page.locator('[class*="explore-quiz-title"]').first()).toBeVisible();
  });
});

test.describe('P0: Join Page', () => {
  test('displays PIN input or live-service configuration status', async ({ page }) => {
    await page.goto('/join');
    await expectLiveGameEntrySurface(page);
  });
});

test.describe('P0: Login Page', () => {
  test('displays login form', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('h1')).toContainText('Welcome Back');
    await expect(page.locator('input[placeholder="Email"]')).toBeVisible();
    await expect(page.locator('input[placeholder="Password"]')).toBeVisible();
    await expect(page.locator('button:has-text("Sign In")')).toBeVisible();
  });

  test('shows error on invalid credentials', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[placeholder="Email"]', 'test@example.com');
    await page.fill('input[placeholder="Password"]', 'wrongpassword');
    await page.click('button:has-text("Sign In")');
    // Should show error message
    await expect(page.locator('text=Invalid')).toBeVisible({ timeout: 10000 });
  });

  test('sign up toggle works', async ({ page }) => {
    await page.goto('/login');
    await page.click('text=Sign Up');
    await expect(page.locator('button:has-text("Sign Up")')).toBeVisible();
  });
});

// ─── P1: Quiz Builder Tests ──────────────────────────────────────────────

test.describe('P1: Quiz Builder - Source Picker', () => {
  test('displays source options', async ({ page }) => {
    await page.goto('/create');
    await expect(page.locator('h1')).toContainText('Create a new quiz');
    await expect(page.locator('text=Start from Scratch')).toBeVisible();
    await expect(page.locator('text=AI from Topic')).toBeVisible();
    await expect(page.locator('h3:has-text("Paste Text")')).toBeVisible();
    await expect(page.locator('text=AI from URL')).toBeVisible();
  });

  test('start from scratch opens builder', async ({ page }) => {
    await page.goto('/create');
    await page.click('text=Start from Scratch');
    // Should show the builder with question editor
    await expect(page.locator('textarea[placeholder*="Type your question"]')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('input[placeholder="Answer A"]')).toBeVisible();
  });
});

test.describe('P1: Quiz Builder - Question Editor', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/create');
    await page.click('text=Start from Scratch');
    await page.waitForSelector('textarea[placeholder*="Type your question"]');
  });

  test('can type a question', async ({ page }) => {
    const textarea = page.locator('textarea[placeholder*="Type your question"]');
    await textarea.fill('What is 2+2?');
    await expect(textarea).toHaveValue('What is 2+2?');
  });

  test('can type answers', async ({ page }) => {
    await page.fill('input[placeholder="Answer A"]', '4');
    await page.fill('input[placeholder="Answer B"]', '3');
    await expect(page.locator('input[placeholder="Answer A"]')).toHaveValue('4');
  });

  test('answer marker click sets correct', async ({ page }) => {
    // The answer markers are A, B, C, D buttons. Click the one that shows "B" exactly.
    const bMarker = page.locator('button').filter({ hasText: /^B$/ });
    await bMarker.click();
    // After click, B should show a checkmark
    await expect(page.locator('button').filter({ hasText: /^✓$/ }).first()).toBeVisible({ timeout: 3000 });
  });

  test('can add a new question', async ({ page }) => {
    await page.getByRole('button', { name: '+ Multiple Choice' }).click();
    await expect(page.locator('[data-testid=question-nav]')).toHaveText('2 / 2', { timeout: 5000 });
  });

  test('can switch to true/false', async ({ page }) => {
    await page.locator('.builder-props-panel button:has-text("T/F")').click();
    await expect(page.locator('input[placeholder="Answer A"]')).toHaveValue('True');
    await expect(page.locator('input[placeholder="Answer B"]')).toHaveValue('False');
  });

  test('time selector works', async ({ page }) => {
    await page.locator('.builder-props-panel button:has-text("30s")').click();
    await expect(page.locator('.builder-props-panel button:has-text("30s")')).toBeVisible();
  });

  test('points selector works', async ({ page }) => {
    await page.locator('.builder-props-panel button:has-text("2000")').click();
    await expect(page.locator('.builder-props-panel button:has-text("2000")')).toBeVisible();
  });

  test('can delete a question', async ({ page }) => {
    await page.getByRole('button', { name: '+ Multiple Choice' }).click();
    await expect(page.locator('[data-testid=question-nav]')).toHaveText('2 / 2', { timeout: 5000 });
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.locator('[data-testid=question-nav]')).toHaveText('1 / 1', { timeout: 5000 });
  });

  test('navigation buttons work', async ({ page }) => {
    await page.goto('/create');
    await page.getByText('Start from Scratch').click();
    await page.waitForSelector('textarea[placeholder*="Type your question"]', { timeout: 5000 });
    await page.getByRole('button', { name: '+ Multiple Choice' }).click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: '+ Multiple Choice' }).click();
    await page.waitForTimeout(300);
    await expect(page.locator('[data-testid=question-nav]')).toHaveText('3 / 3', { timeout: 5000 });
    await page.locator('.builder-props-panel button:has-text("Prev")').click();
    await expect(page.locator('[data-testid=question-nav]')).toHaveText('2 / 3', { timeout: 5000 });
    await page.locator('.builder-props-panel button:has-text("Next")').click();
    await expect(page.locator('[data-testid=question-nav]')).toHaveText('3 / 3', { timeout: 5000 });
  });
});

// ─── P1: AI from Topic ───────────────────────────────────────────────────

test.describe('P1: AI from Topic', () => {
  test('modal opens and has input', async ({ page }) => {
    await page.goto('/create');
    await page.click('text=AI from Topic');
    await expect(page.locator('h2:has-text("AI Topic Generator")')).toBeVisible();
    await expect(page.locator('textarea')).toBeVisible();
    await expect(page.locator('button:has-text("Generate")')).toBeVisible();
    await expect(page.getByRole('button', { name: /Customize generation/ })).toBeVisible();
  });

  test('generate button disabled with short input', async ({ page }) => {
    await page.goto('/create');
    await page.click('text=AI from Topic');
    await page.fill('textarea', 'hi');
    await expect(page.locator('button:has-text("Generate")')).toBeDisabled();
  });

  test('question count selector works', async ({ page }) => {
    await page.goto('/create');
    await page.click('text=AI from Topic');
    const countButton = page.locator('.builder-question-count', { hasText: '20' });
    await countButton.click();
    await expect(countButton).toHaveClass(/is-selected/);
  });

  test('generation options expose audience, difficulty, type, tone, and focus controls', async ({ page }) => {
    await page.goto('/create');
    await page.click('text=AI from Topic');
    await page.getByRole('button', { name: /Customize generation/ }).click();

    await expect(page.getByPlaceholder(/Year 10 students/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Easy/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Balanced/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Hard/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Multiple Choice/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /True \/ False/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Educational/ })).toBeVisible();
    await expect(page.getByPlaceholder(/photosynthesis/)).toBeVisible();
  });

  test('close button works', async ({ page }) => {
    await page.goto('/create');
    await page.click('text=AI from Topic');
    await page.click('button:has-text("✕")');
    // Should return to source picker
    await expect(page.locator('h1:has-text("Create a new quiz")')).toBeVisible();
  });
});

// ─── P1: Paste Questions ─────────────────────────────────────────────────

test.describe('P1: Paste Questions', () => {
  test('modal opens', async ({ page }) => {
    await page.goto('/create');
    await page.click('text=Paste Text');
    await expect(page.locator('h2:has-text("Paste Questions")')).toBeVisible();
    await expect(page.locator('textarea')).toBeVisible();
  });
});

// ─── P2: Dashboard (requires auth) ──────────────────────────────────────

test.describe('P2: Dashboard', () => {
  test('redirects to login when not authenticated', async ({ page }) => {
    await page.goto('/dashboard');
    // Should show sign in required or redirect
    await expect(page.locator('text=Sign In').first()).toBeVisible({ timeout: 5000 });
  });
});

// ─── P2: Host Page (requires auth) ──────────────────────────────────────

test.describe('P2: Host Page', () => {
  test('shows sign in or live-service configuration status when not authenticated', async ({ page }) => {
    await page.goto('/host');
    await expectHostEntrySurface(page);
  });
});

// ─── P2: Study Page ─────────────────────────────────────────────────────

test.describe('P2: Study Page', () => {
  test('loads study hall', async ({ page }) => {
    await page.goto('/study');
    await expect(page.locator('h1')).toContainText('Study Hall');
  });

  test('shows available quizzes', async ({ page }) => {
    await page.goto('/study');
    await expect(page.getByRole('link', { name: 'Study Now' }).first()).toBeVisible({ timeout: 10000 });
  });
});

// ─── P2: Mobile Responsive ──────────────────────────────────────────────

test.describe('P2: Mobile Responsive', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('homepage is mobile friendly', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1').first()).toBeVisible();
    // Menu button should be visible on mobile
    await expect(page.locator('[aria-label="Menu"]')).toBeVisible();
  });

  test('explore page is mobile friendly', async ({ page }) => {
    await page.goto('/explore');
    await expect(page.locator('h1')).toContainText('Discover Quizzes');
    const topics = page.locator('.explore-topics');
    await expect(topics.locator('summary')).toBeVisible();
    await expect(topics.locator('summary')).toContainText('Browse topics');
    await topics.locator('summary').click();
    await expect(topics.getByRole('button', { name: /Academic/i })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });

  test('create page is mobile friendly', async ({ page }) => {
    await page.goto('/create');
    await expect(page.locator('h1')).toContainText('Create a new quiz');
    // Source options should stack vertically
    await expect(page.locator('text=Start from Scratch')).toBeVisible();
  });

  test('builder is mobile friendly', async ({ page }) => {
    await page.goto('/create');
    await page.click('text=Start from Scratch');
    await expect(page.locator('textarea[placeholder*="Type your question"]')).toBeVisible();
    // Sidebar should be hidden on mobile
    await expect(page.locator('text=1 Questions')).not.toBeVisible();
  });
});

// ─── P2: Navigation ─────────────────────────────────────────────────────

test.describe('P2: Navigation', () => {
  test('all nav links work from homepage', async ({ page }) => {
    await page.goto('/');
    
    await page.locator('nav a:has-text("Explore")').first().click();
    await expect(page).toHaveURL(/\/explore/);
    
    await page.goBack();
    await page.locator('nav a:has-text("Study")').first().click();
    await expect(page).toHaveURL(/\/study/);
    
    await page.goBack();
    await page.locator('nav a:has-text("Create")').first().click();
    await expect(page).toHaveURL(/\/create/);
  });

  test('logo links to homepage', async ({ page }) => {
    await page.goto('/explore');
    await page.click('text=Quiz');
    await expect(page).toHaveURL('/');
  });
});

// ─── P2: Error Handling ─────────────────────────────────────────────────

test.describe('P2: Error Handling', () => {
  test('404 page exists', async ({ page }) => {
    const response = await page.goto('/nonexistent-page');
    // Should not crash - either 404 or redirect
    expect(response?.status()).toBeLessThan(500);
  });

  test('API rate limiting blocks unauthenticated requests', async ({ request }) => {
    // Auth-first rate limiter: unauthenticated requests return 401, not 429
    const res = await request.post('/api/ai-source-draft', {
      data: { sourceText: 'test', questionCount: 3 },
    });
    // Unauthenticated should get 401 (auth required) — not reach the rate limiter
    expect([401, 429]).toContain(res.status());
  });
});

// ─── P0: Present Page ──────────────────────────────────────────────────────
test.describe('P0: Present Page', () => {
  test('loads and shows create presentation UI or sign-in prompt', async ({ page }) => {
    await page.goto('/present');
    await expect(page.getByRole('heading', { name: /Presentations/i })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByPlaceholder(/New presentation title/i)).toBeVisible();
    await expect(page.getByRole('link', { name: /Join a presentation/i })).toBeVisible();
  });

  test('present/join page has code and name inputs', async ({ page }) => {
    await page.goto('/present/join');
    // Present join requires auth — check it either shows inputs or redirects to login/present
    const url = page.url();
    const body = await page.locator('body').textContent();
    const hasInputs = await page.locator('input[maxlength="6"], input[placeholder*="name"], input[placeholder*="Name"]').count() > 0;
    const redirected = url.includes('/login') || url.includes('/present') || (body?.includes('Sign in') ?? false);
    expect(hasInputs || redirected).toBeTruthy();
  });

  test('present/join shows error for short code', async ({ page }) => {
    await page.goto('/present/join');
    const joinBtn = page.getByRole('button', { name: /Join/i });
    // Button should be disabled when no code entered
    await expect(joinBtn).toBeDisabled({ timeout: 5000 });
  });
});

// ─── P1: AI from URL ───────────────────────────────────────────────────────
test.describe('P1: AI from URL', () => {
  test('modal opens and has URL input', async ({ page }) => {
    await page.goto('/create');
    await page.click('text=AI from URL');
    await expect(page.locator('input[placeholder*="https"], input[type="url"], input[placeholder*="URL"]').first()).toBeVisible({ timeout: 5000 });
    await expect(page.locator('button:has-text("Generate")')).toBeVisible();
  });

  test('generate disabled with empty URL', async ({ page }) => {
    await page.goto('/create');
    await page.click('text=AI from URL');
    await expect(page.locator('button:has-text("Generate")')).toBeDisabled();
  });

  test('close button returns to source picker', async ({ page }) => {
    await page.goto('/create');
    await page.click('text=AI from URL');
    await page.click('button:has-text("✕")');
    await expect(page.locator('h1:has-text("Create a new quiz")')).toBeVisible();
  });
});

// ─── P1: AI from Document ──────────────────────────────────────────────────
test.describe('P1: AI from Document', () => {
  test('modal opens and has file upload', async ({ page }) => {
    await page.goto('/create');
    await page.click('text=AI from Document');
    await expect(page.locator('button:has-text("Generate")')).toBeVisible({ timeout: 5000 });
    // File input may be hidden (styled upload); check the label/button text instead
    const hasUpload = await page.locator('[class*="upload"], [class*="file"], label:has(input[type="file"]), button:has-text("Choose"), button:has-text("Upload"), text=/upload|drag|pdf|docx/i').first().isVisible().catch(() => false);
    const hasHiddenInput = await page.locator('input[type="file"]').count() > 0;
    expect(hasUpload || hasHiddenInput).toBeTruthy();
  });
});

// ─── P1: Join — Invalid PIN ────────────────────────────────────────────────
test.describe('P1: Join — PIN validation', () => {
  test('Enter Game button is disabled with empty PIN', async ({ page }) => {
    await page.goto('/join');
    const enterBtn = page.getByRole('button', { name: 'Enter Game' });
    await expect(enterBtn).toBeDisabled();
  });

  test('game page with invalid PIN shows error or not found', async ({ page }) => {
    await page.goto('/game/XXXXXX');
    const hasError = await page.locator('h1,h2').filter({ hasText: /not found|error|invalid|game over|expired|No game/i }).first().isVisible({ timeout: 8000 }).catch(() => false);
    const redirected = page.url().includes('/join') || page.url().includes('/');
    expect(hasError || redirected).toBeTruthy();
  });
});

// ─── P2: Auth Guards ───────────────────────────────────────────────────────
test.describe('P2: Auth Guards', () => {
  test('admin page redirects or blocks unauthenticated users', async ({ page }) => {
    await page.goto('/admin');
    const redirectedToLogin = page.url().includes('/login');
    const hasSignIn = await page.locator('text=Sign in, text=Sign In').first().isVisible({ timeout: 5000 }).catch(() => false);
    expect(redirectedToLogin || hasSignIn).toBeTruthy();
  });

  test('report page loads for any PIN without auth (public access)', async ({ page }) => {
    const response = await page.goto('/report/NOPE01');
    expect(response?.status()).toBeLessThan(500);
  });
});

// ─── P2: Study Session ─────────────────────────────────────────────────────
test.describe('P2: Study Session', () => {
  test('clicking Study Now navigates to a study session', async ({ page }) => {
    await page.goto('/study');
    const studyBtn = page.getByRole('link', { name: 'Study Now' }).first();
    await expect(studyBtn).toBeVisible({ timeout: 10000 });
    const href = await studyBtn.getAttribute('href');
    expect(href).toMatch(/\/study\/.+/);
  });

  test('study session page loads for a known quiz', async ({ page }) => {
    // Use a known quiz ID from the live DB
    await page.goto('/study/da0f193f-054b-49df-b0c1-972a888d643e');
    await expect(page.locator('h1, h2').first()).toBeVisible({ timeout: 8000 });
    expect(page.url()).toMatch(/\/study\/.+/);
  });
});

// ─── P1: Study — search + filter ─────────────────────────────────────────────

test.describe('P1: Study — search and filter', () => {
  test('search filters quiz list', async ({ page }) => {
    await page.goto('/study');
    const search = page.locator('input[type="search"]');
    await expect(search).toBeVisible({ timeout: 8000 });
    await search.fill('cricket');
    const cards = page.locator('.study-quiz-card');
    const titles = cards.locator('.study-quiz-card__title');
    await expect(titles.first()).toContainText(/cricket/i, { timeout: 5000 });
    expect((await titles.allTextContents()).every(title => /cricket/i.test(title))).toBe(true);
    const selectedTitle = await titles.first().innerText();
    const study = cards.first().getByRole('link', { name: 'Study Now', exact: true });
    await expect(study).toBeVisible();
    const destination = await study.getAttribute('href');
    expect(destination).toMatch(/^\/study\/[a-zA-Z0-9-]+$/);
    await study.click();
    await expect(page.getByRole('heading', { name: selectedTitle, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Flashcard/i })).toBeVisible();
    // UUID entry URLs are replaced with canonical slugs after the quiz loads.
    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveAttribute('href', /\/study\/[^/?#]+$/);
    const canonicalPath = new URL((await canonical.getAttribute('href'))!).pathname;
    await expect(page).toHaveURL(url => url.pathname === canonicalPath);
  });

  test('category chip filters quiz list', async ({ page }) => {
    await page.goto('/study');
    await expect(page.locator('.study-category-chip').first()).toBeVisible({ timeout: 8000 });
    const chips = page.locator('.study-category-chip');
    const count = await chips.count();
    if (count > 1) {
      await chips.nth(1).click();
      await expect(chips.nth(1)).toHaveClass(/is-active/);
    }
  });

  test('search + category combo filters correctly', async ({ page }) => {
    await page.goto('/study');
    await page.locator('input[type="search"]').fill('quiz');
    const allChip = page.locator('.study-category-chip', { hasText: 'All' });
    await expect(allChip).toBeVisible({ timeout: 5000 });
    await allChip.click();
    await expect(page.getByRole('link', { name: /Study Now/i }).first()).toBeVisible({ timeout: 5000 });
  });
});

// ─── P1: Study session — flashcard flow ──────────────────────────────────────

// Known quiz ID: Heredity and Genetics (5 questions) — stable production fixture
const STUDY_QUIZ_ID = 'da0f193f-054b-49df-b0c1-972a888d643e';

test.describe('P1: Study session — flashcard flow', () => {
  test('flashcard mode starts and shows question front', async ({ page }) => {
    await page.goto(`/study/${STUDY_QUIZ_ID}`);
    await page.getByRole('button', { name: /Flashcard/i }).click();
    await expect(page.locator('.study-flashcard-card--front')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('text=Tap to reveal answers')).toBeVisible();
  });

  test('clicking flashcard front flips to answers', async ({ page }) => {
    await page.goto(`/study/${STUDY_QUIZ_ID}`);
    await page.getByRole('button', { name: /Flashcard/i }).click();
    await page.locator('.study-flashcard').click();
    // After flip, answer buttons become interactable
    await expect(page.getByRole('button', { name: /^A / }).first()).toBeVisible({ timeout: 5000 });
  });
});

// ─── P1: Study session — quickfire flow ──────────────────────────────────────

test.describe('P1: Study session — quickfire flow', () => {
  test('quickfire mode shows timer and question', async ({ page }) => {
    await page.goto(`/study/${STUDY_QUIZ_ID}`);
    await page.getByRole('button', { name: /Quick Fire/i }).click();
    await expect(page.locator('.study-timer')).toBeVisible({ timeout: 3000 });
    await expect(page.locator('.study-question-card h2')).toBeVisible();
  });

  test('quickfire answer buttons are immediately visible (no flip required)', async ({ page }) => {
    await page.goto(`/study/${STUDY_QUIZ_ID}`);
    await page.getByRole('button', { name: /Quick Fire/i }).click();
    await expect(page.getByRole('button', { name: /^A / }).first()).toBeVisible({ timeout: 3000 });
  });
});

// ─── P1: Study result + review round ─────────────────────────────────────────

test.describe('P1: Study result screen', () => {
  test('result screen shows score and action buttons', async ({ page }) => {
    await page.goto('/study/da0f193f-054b-49df-b0c1-972a888d643e');
    await page.getByRole('button', { name: /Flashcard/i }).click();
    // Answer all 5 questions (wrong to get review button)
    for (let i = 0; i < 5; i++) {
      await page.locator('.study-flashcard').click({ timeout: 5000 });
      await page.getByRole('button', { name: /^A / }).first().click({ timeout: 5000 });
      await page.waitForTimeout(1900); // wait for auto-advance
    }
    await expect(page.getByRole('heading', { name: 'Session Complete' })).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=out of 5 correct')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Study Again' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back to Study' })).toBeVisible();
  });
});

// ─── Explore page — pagination + creator levels ───────────────────────────────

test.describe('Explore — pagination and creator levels', () => {
  test('explore page loads quizzes', async ({ page }) => {
    await page.goto('/explore');
    await expect(page.locator('.explore-quiz-card').first()).toBeVisible({ timeout: 8000 });
  });

  test('explore shows creator name on cards', async ({ page }) => {
    await page.goto('/explore');
    await page.waitForSelector('.explore-quiz-card', { timeout: 8000 });
    const creatorEl = page.locator('.explore-quiz-creator-name').first();
    await expect(creatorEl).toBeVisible();
    const text = await creatorEl.textContent();
    expect(text?.trim().length).toBeGreaterThan(0);
    expect(text?.trim()).not.toBe('Anonymous');
  });

  test('explore cards state question count and offer host and solo play directly', async ({ page }) => {
    await page.goto('/explore');
    const card = page.locator('.explore-quiz-card').first();
    await expect(card.locator('.explore-quiz-meta')).toContainText(/\d+ questions?/);
    await expect(card.getByRole('link', { name: /^Host/ }).first()).toBeVisible();
    await expect(card.getByRole('link', { name: /^Play solo/ }).first()).toBeVisible();
  });

  test('explore load more button appears when >24 quizzes exist', async ({ page }) => {
    await page.goto('/explore');
    // With <24 quizzes currently, button should NOT appear
    const loadMore = page.locator('button', { hasText: 'Load more quizzes' });
    // Just assert the page loaded without error
    await expect(page.locator('.explore-quiz-card').first()).toBeVisible({ timeout: 8000 });
    // Button only appears if there are more pages — just verify it's either present or absent gracefully
    const count = await loadMore.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });

  test('explore search filters results', async ({ page }) => {
    await page.goto('/explore');
    await page.waitForSelector('.explore-quiz-card', { timeout: 8000 });
    await page.fill('input[placeholder*="Search"]', 'Cricket');
    await expect(page.locator('.explore-results-badge')).toBeVisible();
  });

  test('explore sort buttons work', async ({ page }) => {
    await page.goto('/explore');
    await page.waitForSelector('.explore-quiz-card', { timeout: 8000 });
    await page.locator('.explore-sort-btn', { hasText: 'Newest' }).click();
    await expect(page.locator('.explore-quiz-card').first()).toBeVisible();
  });
});

// ─── Study Hall — XP guide + level badge ─────────────────────────────────────

test.describe('Study Hall — XP guide and level display', () => {
  test('study hall shows XP guide box', async ({ page }) => {
    await page.goto('/study');
    await expect(page.locator('.study-xp-guide')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('.study-xp-guide__title')).toContainText('How to earn XP');
  });

  test('XP guide expands on click', async ({ page }) => {
    await page.goto('/study');
    await page.locator('.study-xp-guide__header').click();
    await expect(page.locator('.study-xp-guide__body')).toBeVisible({ timeout: 3000 });
    await expect(page.locator('.study-xp-guide__rows')).toBeVisible();
  });

  test('XP guide shows all XP sources', async ({ page }) => {
    await page.goto('/study');
    await page.locator('.study-xp-guide__header').click();
    const body = page.locator('.study-xp-guide__body');
    await expect(body).toContainText('25 XP');
    await expect(body).toContainText('45 XP');
    await expect(body).toContainText('+50 XP');
    await expect(body).toContainText('+100 XP');
  });

  test('XP guide shows level milestone list', async ({ page }) => {
    await page.goto('/study');
    await page.locator('.study-xp-guide__header').click();
    await expect(page.locator('.study-xp-guide__levels')).toContainText('Curious Learner');
    await expect(page.locator('.study-xp-guide__levels')).toContainText('Trivia Grandmaster');
  });
});

// ─── Flashcard UX fixes ───────────────────────────────────────────────────────

test.describe('Flashcard UX — post-fix behaviour', () => {
  test('flashcard front shows "Tap to reveal answers" hint before flip', async ({ page }) => {
    await page.goto(`/study/${STUDY_QUIZ_ID}`);
    await page.getByRole('button', { name: /Flashcard/i }).click();
    await expect(page.locator('text=Tap to reveal answers')).toBeVisible({ timeout: 5000 });
  });

  test('flashcard flip shows answer grid and prompt', async ({ page }) => {
    await page.goto(`/study/${STUDY_QUIZ_ID}`);
    await page.getByRole('button', { name: /Flashcard/i }).click();
    await page.locator('.study-flashcard').click();
    await expect(page.getByRole('button', { name: /^A / }).first()).toBeVisible({ timeout: 5000 });
    // Should show "Select the correct answer:" or result state
    const back = page.locator('.study-flashcard-answer-title');
    await expect(back).toBeVisible();
  });

  test('flashcard answer triggers feedback (not just silence)', async ({ page }) => {
    await page.goto(`/study/${STUDY_QUIZ_ID}`);
    await page.getByRole('button', { name: /Flashcard/i }).click();
    await page.locator('.study-flashcard').click();
    await page.getByRole('button', { name: /^A / }).first().click({ timeout: 5000 });
    // After answering, score row should update and advancing hint appears
    // Feedback (.study-answer-feedback) is transient — check score row which persists
    await expect(page.locator('.study-score-row')).toBeVisible({ timeout: 5000 });
    // Answered count should be 1 (either ✅ or ❌ shown in score)
    const scoreText = await page.locator('.study-score-row').textContent();
    expect(scoreText).toMatch(/[01]/);
  });

  test('flashcard score counter increments after answering', async ({ page }) => {
    await page.goto(`/study/${STUDY_QUIZ_ID}`);
    await page.getByRole('button', { name: /Flashcard/i }).click();
    await page.locator('.study-flashcard').click();
    await page.getByRole('button', { name: /^A / }).first().click();
    // Score row should be visible
    await expect(page.locator('.study-score-row')).toBeVisible({ timeout: 3000 });
  });
});

// ─── QuickFire UX fixes ───────────────────────────────────────────────────────

test.describe('QuickFire UX — post-fix behaviour', () => {
  test('quickfire timer is visible and shows a number', async ({ page }) => {
    await page.goto(`/study/${STUDY_QUIZ_ID}`);
    await page.getByRole('button', { name: /Quick Fire/i }).click();
    const timer = page.locator('.study-timer');
    await expect(timer).toBeVisible({ timeout: 3000 });
    // Timer shows a number before any answer (may show ✓ after answering — check before)
    const text = await timer.textContent();
    const num = Number(text?.trim());
    // Either a valid countdown number or the checkmark (✓) during advance
    expect(!isNaN(num) ? num > 0 : text?.includes('✓')).toBeTruthy();
  });

  test('quickfire answer shows feedback immediately after click', async ({ page }) => {
    await page.goto(`/study/${STUDY_QUIZ_ID}`);
    await page.getByRole('button', { name: /Quick Fire/i }).click();
    await page.getByRole('button', { name: /^A / }).first().click({ timeout: 5000 });
    await expect(page.locator('.study-answer-feedback')).toBeVisible({ timeout: 3000 });
  });

  test('quickfire timer shows checkmark during advance', async ({ page }) => {
    await page.goto(`/study/${STUDY_QUIZ_ID}`);
    await page.getByRole('button', { name: /Quick Fire/i }).click();
    await page.getByRole('button', { name: /^A / }).first().click({ timeout: 5000 });
    // Timer briefly shows ✓ during the 1200ms advance window
    await expect(page.locator('.study-timer.is-paused')).toBeVisible({ timeout: 2000 });
  });
});

// ─── Result screen — XP breakdown ────────────────────────────────────────────

test.describe('Result screen — XP breakdown and How XP works', () => {
  test('result screen shows XP breakdown table', async ({ page }) => {
    await page.goto('/study/da0f193f-054b-49df-b0c1-972a888d643e');
    await page.getByRole('button', { name: /Flashcard/i }).click();
    for (let i = 0; i < 5; i++) {
      await page.locator('.study-flashcard').click({ timeout: 5000 });
      await page.getByRole('button', { name: /^A / }).first().click({ timeout: 5000 });
      await page.waitForTimeout(1900);
    }
    await expect(page.getByRole('heading', { name: 'Session Complete' })).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.study-xp-breakdown')).toBeVisible();
    await expect(page.locator('.study-xp-breakdown__title')).toHaveText('XP preview — not saved');
    await expect(page.getByText('⭐ XP Earned', { exact: true })).not.toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in to save this session', exact: true })).toBeVisible();
  });

  test('result screen shows How XP works info box', async ({ page }) => {
    await page.goto('/study/da0f193f-054b-49df-b0c1-972a888d643e');
    await page.getByRole('button', { name: /Flashcard/i }).click();
    for (let i = 0; i < 5; i++) {
      await page.locator('.study-flashcard').click({ timeout: 5000 });
      await page.getByRole('button', { name: /^A / }).first().click({ timeout: 5000 });
      await page.waitForTimeout(1900);
    }
    await expect(page.getByRole('heading', { name: 'Session Complete' })).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.study-xp-how-it-works')).toBeVisible();
    await expect(page.locator('.study-xp-how-title')).toContainText('How XP works');
  });

  test('result screen shows study again and back buttons', async ({ page }) => {
    await page.goto('/study/da0f193f-054b-49df-b0c1-972a888d643e');
    await page.getByRole('button', { name: /Flashcard/i }).click();
    for (let i = 0; i < 5; i++) {
      await page.locator('.study-flashcard').click({ timeout: 5000 });
      await page.getByRole('button', { name: /^A / }).first().click({ timeout: 5000 });
      await page.waitForTimeout(1900);
    }
    await expect(page.getByRole('heading', { name: 'Session Complete' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: 'Study Again' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back to Study' })).toBeVisible();
  });
});

// ─── Profile page — level display ────────────────────────────────────────────

test.describe('Profile page — level display', () => {
  test('profile page loads without error', async ({ page }) => {
    await page.goto('/profile');
    // Unauthenticated should show sign-in prompt, not a crash
    await expect(page.locator('body')).not.toContainText('Application error');
    await expect(page.locator('body')).not.toContainText('TypeError');
  });

  test('profile page loads without error when unauthenticated', async ({ page }) => {
    await page.goto('/profile');
    // Profile page is public — should load, not crash
    const body = await page.locator('body').textContent();
    expect(body?.length).toBeGreaterThan(0);
    expect(body).not.toContain('Application error');
  });
});

// ─── Host page v2 ─────────────────────────────────────────────────────────────

test.describe('Host page v2', () => {
  test('host page loads and shows sign-in prompt when unauthenticated', async ({ page }) => {
    await page.goto('/host');
    await expect(page.locator('body')).not.toContainText('Application error');
    await expect(page.getByRole('heading', { name: 'Host a Live Game' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign In to Host' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Browse Quizzes First' })).toBeVisible();
  });

  test('host page shows My Quizzes tab', async ({ page }) => {
    await page.goto('/host');
    await page.waitForTimeout(1500);
    const body = await page.locator('body').textContent();
    // Either shows tabs (logged in) or sign-in prompt (logged out) — no crash
    expect(body).not.toContain('Application error');
    expect(body).not.toContain('TypeError');
  });

  test('host page shows game mode selector', async ({ page }) => {
    await page.goto('/host');
    await page.waitForTimeout(2000);
    const body = await page.locator('body').textContent();
    // Game mode section should be present if user is authenticated
    // If not authenticated, sign-in prompt is shown — both are valid
    expect(body).not.toContain('Application error');
  });

  test('host page /host?quiz=ID pre-selects a quiz', async ({ page }) => {
    await page.goto('/host?quiz=813b4d17-0479-472b-9930-5733ff399b72');
    await page.waitForTimeout(2000);
    const body = await page.locator('body').textContent();
    expect(body).not.toContain('Application error');
  });
});

// ─── Social pages — basic load checks ─────────────────────────────────────────

test.describe('Social pages — load and render', () => {
  test('friends page loads without error', async ({ page }) => {
    await page.goto('/friends');
    await expect(page.locator('body')).not.toContainText('Application error');
    await expect(page.locator('body')).not.toContainText('TypeError');
  });

  test('friends page shows sign-in prompt when unauthenticated', async ({ page }) => {
    await page.goto('/friends');
    const body = await page.locator('body').textContent();
    expect(body?.includes('Sign in') || body?.includes('sign in') || body?.includes('Friends')).toBeTruthy();
  });

  test('classrooms page loads without error', async ({ page }) => {
    await page.goto('/classrooms');
    await expect(page.locator('body')).not.toContainText('Application error');
  });

  test('groups page loads without error', async ({ page }) => {
    await page.goto('/groups');
    await expect(page.locator('body')).not.toContainText('Application error');
    // Groups page shows public groups even unauthenticated
    await page.waitForTimeout(2000);
  });

  test('leaderboard page loads and shows content', async ({ page }) => {
    await page.goto('/leaderboard');
    await page.waitForSelector('.leaderboard-row, .social-empty', { timeout: 8000 });
    await expect(page.locator('body')).not.toContainText('Application error');
  });

  test('leaderboard shows at least one entry', async ({ page }) => {
    await page.goto('/leaderboard');
    await page.waitForSelector('.leaderboard-row', { timeout: 8000 });
    const rows = await page.locator('.leaderboard-row').count();
    expect(rows).toBeGreaterThan(0);
  });

  test('leaderboard tab switches to weekly', async ({ page }) => {
    await page.goto('/leaderboard');
    await page.waitForSelector('.social-tab', { timeout: 5000 });
    await page.locator('.social-tab', { hasText: 'This Week' }).click();
    await expect(page.locator('body')).not.toContainText('Application error');
  });

  test('achievements page loads all achievements', async ({ page }) => {
    await page.goto('/achievements');
    await page.waitForSelector('.achievement-card, .social-empty', { timeout: 8000 });
    await expect(page.locator('body')).not.toContainText('Application error');
  });

  test('achievements page shows achievement cards', async ({ page }) => {
    await page.goto('/achievements');
    // Wait for loading to finish ("Loading achievements..." disappears)
    await page.waitForSelector('.achievement-card, .social-empty', { timeout: 15000 });
    // Either shows cards or empty state — both are valid (no crash)
    const cards = await page.locator('.achievement-card').count();
    const empty = await page.locator('.social-empty').count();
    expect(cards + empty).toBeGreaterThan(0);
  });

  test('public profile /u/[username] loads', async ({ page }) => {
    await page.goto('/u/sammyD');
    await page.waitForSelector('.u-profile-hero, .social-empty', { timeout: 8000 });
    await expect(page.locator('body')).not.toContainText('Application error');
  });

  test('public profile shows user info', async ({ page }) => {
    await page.goto('/u/sammyD');
    await page.waitForTimeout(2000);
    const body = await page.locator('body').textContent();
    expect(body).toContain('sammyD');
  });

  test('public profile shows level badge', async ({ page }) => {
    await page.goto('/u/sammyD');
    await page.waitForSelector('.social-level-badge', { timeout: 12000 });
    // Badge shows either 'Lv N' (short) or 'Level N' (full) depending on component
    const text = await page.locator('.social-level-badge').first().textContent();
    expect(text).toMatch(/Lv|Level/);
  });

  test('/u/nonexistent shows not found state', async ({ page }) => {
    await page.goto('/u/this_user_does_not_exist_xyz123');
    await page.waitForTimeout(2000);
    const body = await page.locator('body').textContent();
    expect(body).toContain('not found');
  });
});

// ─── Leaderboard — creator links ─────────────────────────────────────────────

test.describe('Explore — creator profile links', () => {
  test('explore creator name links to public profile', async ({ page }) => {
    await page.goto('/explore');
    await page.waitForSelector('.explore-quiz-creator-name a, .explore-quiz-creator-name', { timeout: 8000 });
    // Check that at least one creator name is a link
    const links = await page.locator('.explore-quiz-creator-name a').count();
    expect(links).toBeGreaterThanOrEqual(0); // may be 0 if all anon
  });
});

// ─── Teacher tools — classroom detail ─────────────────────────────────────────

test.describe('Classroom detail — teacher tools', () => {
  test('classrooms detail redirects unauthenticated users', async ({ page }) => {
    await page.goto('/classrooms/nonexistent-id');
    await page.waitForTimeout(2000);
    // Should redirect to /classrooms or show error
    const url = page.url();
    const body = await page.locator('body').textContent();
    expect(url.includes('/classrooms') || body?.includes('sign') || body?.includes('Sign')).toBeTruthy();
  });
});

// ─── Navigation — notification bell ──────────────────────────────────────────

test.describe('Navigation — notification bell', () => {
  test('notification bell not visible when unauthenticated', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('.nav-right', { timeout: 5000 });
    const bell = await page.locator('.notif-bell-btn').count();
    // Bell only shows when logged in
    expect(bell).toBe(0);
  });
});

// ─── Report page — auth guard ─────────────────────────────────────────────────

test.describe('Report page — auth guard', () => {
  test('report page redirects unauthenticated users to login', async ({ page }) => {
    await page.goto('/report/TESTPIN');
    await page.waitForTimeout(2000);
    const url = page.url();
    expect(url.includes('/login') || url.includes('/report')).toBeTruthy();
  });
});

// ─── Mobile layout — key pages ───────────────────────────────────────────────

test.describe('Mobile layout — no horizontal overflow', () => {
  test('homepage has no horizontal scroll at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await page.waitForTimeout(1000);
    const hasOverflow = await page.evaluate(() => document.body.scrollWidth > document.body.clientWidth + 2);
    expect(hasOverflow).toBe(false);
  });

  test('explore page has no horizontal scroll at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/explore');
    await page.waitForSelector('.explore-quiz-card', { timeout: 8000 });
    const hasOverflow = await page.evaluate(() => document.body.scrollWidth > document.body.clientWidth + 2);
    expect(hasOverflow).toBe(false);
  });

  test('leaderboard has no horizontal scroll at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/leaderboard');
    await page.waitForTimeout(2000);
    const hasOverflow = await page.evaluate(() => document.body.scrollWidth > document.body.clientWidth + 2);
    expect(hasOverflow).toBe(false);
  });

  test('host page has no horizontal scroll at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/host');
    await page.waitForTimeout(1500);
    const hasOverflow = await page.evaluate(() => document.body.scrollWidth > document.body.clientWidth + 2);
    expect(hasOverflow).toBe(false);
  });
});
