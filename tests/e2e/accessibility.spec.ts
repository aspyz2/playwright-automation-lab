import { expect, test } from '../fixtures/test';

/**
 * Basic accessibility checks based on the accessibility tree (roles and
 * accessible names). Not a substitute for a full WCAG audit.
 */
test.describe('Accessibility basics', () => {
  test('login form exposes named controls', async ({ loginPage }) => {
    await loginPage.goto();

    await expect(loginPage.form).toMatchAriaSnapshot(`
      - textbox "Username"
      - textbox "Password"
      - button "Login"
    `);
  });

  test('password field masks input', async ({ loginPage }) => {
    await loginPage.goto();
    await expect(loginPage.passwordInput).toHaveAttribute('type', 'password');
  });

  test('every product image has alternative text', async ({ loggedIn }) => {
    const images = await loggedIn.productImages.all();
    expect(images).toHaveLength(6);
    for (const img of images) {
      await expect(img).toHaveAccessibleName(/\S/);
    }
  });

  test('every product card exposes named buttons', async ({ loggedIn }) => {
    await expect(loggedIn.items.getByRole('button', { name: 'Add to cart' })).toHaveCount(6);
    await expect(loggedIn.items.getByRole('button', { name: /^View details for / })).toHaveCount(12);
    for (const button of await loggedIn.items.getByRole('button').all()) {
      await expect(button).toHaveAccessibleName(/\S/);
    }
  });
});
