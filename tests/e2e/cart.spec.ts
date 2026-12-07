import { expect, test } from '../fixtures/test';

const BACKPACK = 'Sauce Labs Backpack';
const BIKE_LIGHT = 'Sauce Labs Bike Light';

test.describe('Cart', () => {
  test('adding products updates the badge and the cart', async ({ loggedIn, cartPage }) => {
    await loggedIn.addToCart(BACKPACK, BIKE_LIGHT);
    await expect(loggedIn.header.cartBadge).toHaveText('2');

    await loggedIn.header.openCart();
    await expect(cartPage.title).toHaveText('Your Cart');
    await expect(cartPage.itemNames).toHaveText([BACKPACK, BIKE_LIGHT]);
  });

  test('removing the last product clears the badge', async ({ loggedIn }) => {
    await loggedIn.addToCart(BACKPACK);
    await expect(loggedIn.header.cartBadge).toHaveText('1');

    await loggedIn.removeFromCart(BACKPACK);
    await expect(loggedIn.header.cartBadge).toBeHidden();
  });
});
