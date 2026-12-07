import type { Locator, Page } from '@playwright/test';

/** Checkout step two: order summary with prices. */
export class CheckoutOverviewPage {
  readonly title: Locator;
  readonly itemNames: Locator;
  readonly itemPrices: Locator;
  readonly subtotalLabel: Locator;
  readonly taxLabel: Locator;
  readonly totalLabel: Locator;
  readonly finishButton: Locator;

  constructor(page: Page) {
    this.title = page.getByTestId('title');
    this.itemNames = page.getByTestId('inventory-item-name');
    this.itemPrices = page.getByTestId('inventory-item-price');
    this.subtotalLabel = page.getByTestId('subtotal-label');
    this.taxLabel = page.getByTestId('tax-label');
    this.totalLabel = page.getByTestId('total-label');
    this.finishButton = page.getByRole('button', { name: 'Finish' });
  }

  /** Extracts the dollar amount from labels like "Item total: $39.98". */
  private static amount(text: string): number {
    const match = text.match(/\$(\d+(?:\.\d+)?)/);
    if (!match?.[1]) throw new Error(`No dollar amount found in "${text}"`);
    return Number(match[1]);
  }

  async getItemPrices(): Promise<number[]> {
    const texts = await this.itemPrices.allInnerTexts();
    return texts.map((t) => CheckoutOverviewPage.amount(t));
  }

  async getSummary(): Promise<{ subtotal: number; tax: number; total: number }> {
    return {
      subtotal: CheckoutOverviewPage.amount(await this.subtotalLabel.innerText()),
      tax: CheckoutOverviewPage.amount(await this.taxLabel.innerText()),
      total: CheckoutOverviewPage.amount(await this.totalLabel.innerText()),
    };
  }

  async finish(): Promise<void> {
    await this.finishButton.click();
  }
}
