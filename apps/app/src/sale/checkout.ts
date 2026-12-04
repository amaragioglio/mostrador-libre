import {
  type Cart,
  type CloseSaleOptions,
  type CurrencyCode,
  closeSale,
  type ExchangeRate,
  formatMoney,
  moneyInputSchema,
  type Payment,
  paymentSchema,
  type Sale,
} from "@mostrador-libre/core";
import { messages } from "@/i18n";
import { saveSale } from "./save-sale";

export function parsePayment(
  method: string,
  amount: string,
  currency: CurrencyCode,
  saleCurrency: CurrencyCode,
  rate: ExchangeRate | null,
  catalogLocale: string,
) {
  const parsed = moneyInputSchema(currency, catalogLocale).safeParse(amount);
  return paymentSchema.safeParse({
    method,
    amount: parsed.success ? parsed.data : undefined,
    exchangeRate: currency === saleCurrency ? null : rate,
  });
}

export function amountInput(amount: Parameters<typeof formatMoney>[0], catalogLocale: string) {
  const symbol =
    new Intl.NumberFormat(catalogLocale, { style: "currency", currency: amount.currency })
      .formatToParts(0)
      .find((part) => part.type === "currency")?.value ?? "";
  return formatMoney(amount, catalogLocale).replace(symbol, "").trim();
}

const notes: Partial<Record<CurrencyCode, readonly string[]>> = {
  ARS: ["100", "500", "1000", "2000", "10000", "20000"],
  VES: ["5", "10", "20", "50", "100", "200"],
};
export function quickAmounts(currency: CurrencyCode, catalogLocale: string) {
  return (notes[currency] ?? ["1", "5", "10", "20", "50", "100"]).map((text) =>
    moneyInputSchema(currency, catalogLocale).parse(text),
  );
}

export function checkoutError(error: unknown): string {
  const errors = messages.checkout.errors;
  if (error instanceof Error && "code" in error) {
    if (error.code === "INSUFFICIENT_PAYMENT") return errors.insufficient;
    if (error.code === "CHANGE_WITHOUT_CASH") return errors.cash;
    if (
      error.code === "MISSING_RATE" ||
      error.code === "RATE_MISMATCH" ||
      error.code === "CURRENCY_MISMATCH"
    )
      return errors.rate;
  }
  return errors.invalid;
}

/** El adaptador recibe una venta ya cerrada por core. Un fallo conserva el carrito. */
export async function submitCheckout(
  cart: Cart,
  payments: readonly Payment[],
  options: CloseSaleOptions,
  save: (sale: Sale) => Promise<{ persisted: boolean }> = saveSale,
) {
  const sale = closeSale(cart, payments, options);
  const result = await save(sale);
  return { sale, persisted: result.persisted };
}
