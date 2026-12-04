import type { CurrencyCode } from "../money/currency";
import { MoneyError } from "../money/errors";
import { convert, type ExchangeRate } from "../money/exchange-rate";
import { compare, type Money, money, subtract, sum } from "../money/money";
import { type Cart, type CartLine, cartTotal } from "./cart";
import { SaleError } from "./errors";
import { type Payment, paymentValue, rateLinks, sameRate } from "./payment";

/** Vuelto: siempre en efectivo, en la moneda que eligió el cajero. */
export interface Change {
  /** Mayor que cero. */
  readonly amount: Money;
  /** Tasa usada si el vuelto va en otra moneda que la venta; si no, `null`. */
  readonly exchangeRate: ExchangeRate | null;
}

/** Venta cerrada: todo lo necesario para guardarla y para que un cierre viejo dé igual. */
export interface Sale {
  readonly currency: CurrencyCode;
  readonly lines: readonly CartLine[];
  readonly total: Money;
  readonly payments: readonly Payment[];
  /** Suma de los pagos convertidos a la moneda de la venta. */
  readonly paid: Money;
  /** `null` si se pagó justo. */
  readonly change: Change | null;
}

export interface CloseSaleOptions {
  /** Moneda del vuelto. Por defecto, la de la venta. */
  readonly changeCurrency?: CurrencyCode;
  /** Tasa entre la moneda de la venta y la del vuelto, si son distintas. */
  readonly changeExchangeRate?: ExchangeRate | null;
}

/**
 * Vuelto en otra moneda. Los pagos que ya vinieron en esa moneda se cuentan
 * tal cual, para no perder centavos convirtiendo de ida y de vuelta:
 * total 10 USD, paga 400 Bs a 36,5 → vuelto 400 − 365 = 35,00 Bs (no 35,04).
 */
function changeInOtherCurrency(
  total: Money,
  payments: readonly Payment[],
  rate: ExchangeRate,
  changeCurrency: CurrencyCode,
): Money {
  const native = payments.filter((p) => p.amount.currency === changeCurrency);
  const others = payments.filter((p) => p.amount.currency !== changeCurrency);
  const nativePaid = sum(
    native.map((p) => p.amount),
    changeCurrency,
  );
  const othersPaid = sum(
    others.map((p) => paymentValue(p, total.currency)),
    total.currency,
  );
  const raw = subtract(
    sum([nativePaid, convert(othersPaid, rate)], changeCurrency),
    convert(total, rate),
  );
  // Nunca negativo: el redondeo de la conversión no puede pedirle plata al cliente.
  return raw.minor < 0 ? money(0, changeCurrency) : raw;
}

function computeChange(
  total: Money,
  payments: readonly Payment[],
  overpaid: Money,
  options: CloseSaleOptions,
): Change | null {
  const changeCurrency = options.changeCurrency ?? total.currency;
  const rate = options.changeExchangeRate ?? null;

  if (changeCurrency === total.currency) {
    if (rate) {
      throw new SaleError(
        "UNEXPECTED_RATE",
        `El vuelto en ${changeCurrency} no lleva tasa en una venta en ${changeCurrency}`,
      );
    }
    return overpaid.minor > 0 ? Object.freeze({ amount: overpaid, exchangeRate: null }) : null;
  }
  if (overpaid.minor === 0) return null;
  if (!rate) {
    throw new SaleError(
      "MISSING_RATE",
      `Para dar vuelto en ${changeCurrency} hace falta la tasa a ${total.currency}`,
    );
  }
  if (!rateLinks(rate, total.currency, changeCurrency)) {
    throw new MoneyError(
      "CURRENCY_MISMATCH",
      `La tasa ${rate.from}→${rate.to} no convierte ${total.currency} a ${changeCurrency}`,
    );
  }
  // Los pagos en la moneda del vuelto se cuentan tal cual; eso solo es justo si
  // se valoraron con la misma tasa que el vuelto. Con otra tasa, el cliente
  // podría llevarse más de lo que pagó de más.
  const mismatch = payments.find(
    (p) =>
      p.amount.currency === changeCurrency && p.exchangeRate && !sameRate(p.exchangeRate, rate),
  );
  if (mismatch) {
    throw new SaleError(
      "RATE_MISMATCH",
      `El vuelto en ${changeCurrency} usa una tasa distinta a la del pago en ${changeCurrency}`,
    );
  }
  const amount = changeInOtherCurrency(total, payments, rate, changeCurrency);
  return amount.minor > 0
    ? Object.freeze({ amount, exchangeRate: Object.freeze({ ...rate }) })
    : null;
}

/**
 * Cierra la venta: calcula el total, convierte los pagos, comprueba que cubran
 * el total y calcula el vuelto.
 *
 * - Lo pagado de más solo puede devolverse en efectivo: si sobra más de lo que
 *   se pagó en efectivo (p. ej. tarjeta por más del total), no cierra.
 * - Si lo pagado (convertido) no cubre el total, no cierra.
 */
export function closeSale(
  cart: Cart,
  payments: readonly Payment[],
  options: CloseSaleOptions = {},
): Sale {
  if (cart.lines.length === 0) {
    throw new SaleError("EMPTY_CART", "No se puede cerrar una venta sin productos");
  }
  const total = cartTotal(cart);
  const values = payments.map((p) => paymentValue(p, cart.currency));
  const paid = sum(values, cart.currency);

  if (compare(paid, total) < 0) {
    const missing = subtract(total, paid);
    throw new SaleError(
      "INSUFFICIENT_PAYMENT",
      `Falta cobrar ${missing.minor} (unidad mínima de ${cart.currency})`,
    );
  }

  const overpaid = subtract(paid, total);
  const cashPaid = sum(
    values.filter((_, i) => {
      const p = payments[i];
      return p?.method === "cash" && (p.paymentMethod?.allowsChange ?? true);
    }),
    cart.currency,
  );
  if (compare(overpaid, cashPaid) > 0) {
    throw new SaleError(
      "CHANGE_WITHOUT_CASH",
      "Sobra más de lo pagado en efectivo: el vuelto solo se da en efectivo",
    );
  }

  return Object.freeze({
    currency: cart.currency,
    lines: cart.lines,
    total,
    payments: Object.freeze([...payments]),
    paid,
    change: computeChange(total, payments, overpaid, options),
  });
}
