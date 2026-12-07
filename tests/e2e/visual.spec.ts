import { expect, test } from '../fixtures/test';

/**
 * Visual regression. Baselines live in tests/e2e/visual.spec.ts-snapshots/ and are
 * OS-specific (font rendering differs), so each platform keeps its own set.
 * Regenerate with: npx playwright test visual --update-snapshots
 */
test.describe('Visual regression', () => {
  test('login page', async ({ page, loginPage }) => {
    await loginPage.goto();
    await expect(loginPage.loginButton).toBeVisible();
    await expect(page).toHaveScreenshot('login-page.png', { fullPage: true });
  });
});
