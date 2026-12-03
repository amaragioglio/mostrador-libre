import type { CurrencyCode } from "../money/currency";
import type { ExchangeRate } from "../money/exchange-rate";
import { convert } from "../money/exchange-rate";
import { add, compare, type Money, money, subtract, sum, zero } from "../money/money";
import { type Cart, cartTotal } from "./cart";
import { SaleError } from "./errors";
import { type Payment, payment, paymentValue } from "./payment";

export function paymentBalance(cart: Cart, payments: readonly Payment[]) {
  const total = cartTotal(cart);
  const paid = sum(
    payments.map((item) => paymentValue(item, cart.currency)),
    cart.currency,
  );
  const difference = subtract(total, paid);
  return {
    total,
    paid,
    due: compare(difference, zero(cart.currency)) > 0 ? difference : zero(cart.currency),
  };
}

/** Monto para cubrir el saldo en otra moneda, incluso con redondeo. */
export function remainingPaymentAmount(
  cart: Cart,
  payments: readonly Payment[],
  currency: CurrencyCode,
  rate: ExchangeRate | null,
): Money {
  const { due } = paymentBalance(cart, payments);
  if (currency === cart.currency) return due;
  if (!rate)
    throw new SaleError("MISSING_RATE", "Hace falta la tasa para calcular el pago en otra moneda");
  // paymentValue valida que la tasa conecte las dos monedas, aun con saldo cero.
  paymentValue(
    payment({ method: "cash", amount: money(1, currency), exchangeRate: rate }),
    cart.currency,
  );
  const converted = convert(due, rate);
  if (converted.minor === 0 && due.minor === 0) return converted;
  if (converted.minor === 0) return money(1, currency);
  const valued = paymentValue(
    payment({ method: "cash", amount: converted, exchangeRate: rate }),
    cart.currency,
  );
  return compare(valued, due) < 0 ? add(converted, money(1, currency)) : converted;
}
