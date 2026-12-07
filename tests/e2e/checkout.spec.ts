import type { CustomerInfo } from '../../pages';
import { expect, test } from '../fixtures/test';

const customer: CustomerInfo = { firstName: 'Ada', lastName: 'Lovelace', postalCode: '01000-000' };
const products = ['Sauce Labs Backpack', 'Sauce Labs Fleece Jacket'];

test.describe('Checkout', () => {
  test('completes an order with correct totals', async ({
    loggedIn,
    cartPage,
    checkoutInfoPage,
    checkoutOverviewPage,
    checkoutCompletePage,
  }) => {
    await loggedIn.addToCart(...products);
    await loggedIn.header.openCart();
    await cartPage.checkout();

    await expect(checkoutInfoPage.title).toHaveText('Checkout: Your Information');
    await checkoutInfoPage.submit(customer);

    await expect(checkoutOverviewPage.title).toHaveText('Checkout: Overview');
    await expect(checkoutOverviewPage.itemNames).toHaveText(products);

    const itemSum = (await checkoutOverviewPage.getItemPrices()).reduce((a, b) => a + b, 0);
    const { subtotal, tax, total } = await checkoutOverviewPage.getSummary();
    expect(subtotal).toBeCloseTo(itemSum, 2);
    expect(total).toBeCloseTo(subtotal + tax, 2);

    await checkoutOverviewPage.finish();
    await expect(checkoutCompletePage.title).toHaveText('Checkout: Complete!');
    await expect(checkoutCompletePage.completeHeader).toHaveText('Thank you for your order!');
    await expect(loggedIn.header.cartBadge).toBeHidden();
  });

  test('customer information is required', async ({ loggedIn, cartPage, checkoutInfoPage }) => {
    await loggedIn.addToCart(products[0]!);
    await loggedIn.header.openCart();
    await cartPage.checkout();

    await checkoutInfoPage.submit({ ...customer, postalCode: '' });
    await expect(checkoutInfoPage.errorMessage).toContainText('Postal Code is required');
  });
});
