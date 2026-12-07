import { SortOption } from '../../pages';
import { expect, test } from '../fixtures/test';

const byName = (a: string, b: string) => a.localeCompare(b);
const byNumber = (a: number, b: number) => a - b;

test.describe('Product sorting', () => {
  test('name A to Z', async ({ loggedIn }) => {
    await loggedIn.sortBy(SortOption.NameAsc);
    const names = await loggedIn.getNames();
    expect(names).toEqual([...names].sort(byName));
  });

  test('name Z to A', async ({ loggedIn }) => {
    await loggedIn.sortBy(SortOption.NameDesc);
    const names = await loggedIn.getNames();
    expect(names).toEqual([...names].sort(byName).reverse());
  });

  test('price low to high', async ({ loggedIn }) => {
    await loggedIn.sortBy(SortOption.PriceAsc);
    const prices = await loggedIn.getPrices();
    expect(prices).toEqual([...prices].sort(byNumber));
  });

  test('price high to low', async ({ loggedIn }) => {
    await loggedIn.sortBy(SortOption.PriceDesc);
    const prices = await loggedIn.getPrices();
    expect(prices).toEqual([...prices].sort(byNumber).reverse());
  });
});
