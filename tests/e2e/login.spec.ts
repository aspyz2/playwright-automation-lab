import { credentials } from '../fixtures/env';
import { expect, test } from '../fixtures/test';

test.describe('Login', () => {
  test.beforeEach(async ({ loginPage }) => {
    await loginPage.goto();
  });

  test('standard user lands on the product list', async ({ page, loginPage, inventoryPage }) => {
    const { username, password } = credentials.standard;
    await loginPage.login(username, password);

    await expect(page).toHaveURL(/\/inventory\.html$/);
    await expect(inventoryPage.title).toHaveText('Products');
    await expect(inventoryPage.items).toHaveCount(6);
  });

  test('wrong password shows an error and stays on login', async ({ page, loginPage }) => {
    await loginPage.login(credentials.standard.username, 'wrong_password');

    await expect(loginPage.errorMessage).toContainText(
      'Username and password do not match any user in this service',
    );
    await expect(page).not.toHaveURL(/inventory/);
  });

  test('locked out user is rejected', async ({ loginPage }) => {
    const { username, password } = credentials.lockedOut;
    await loginPage.login(username, password);

    await expect(loginPage.errorMessage).toContainText('Sorry, this user has been locked out.');
  });

  test('empty username is required', async ({ loginPage }) => {
    await loginPage.loginButton.click();

    await expect(loginPage.errorMessage).toContainText('Username is required');
  });

  test('inventory is not reachable without a session', async ({ page, inventoryPage, loginPage }) => {
    await inventoryPage.goto();

    await expect(page).toHaveURL(/\/$/);
    await expect(loginPage.errorMessage).toContainText("You can only access '/inventory.html' when you are logged in.");
  });
});
