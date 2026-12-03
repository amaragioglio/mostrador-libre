import { z } from "zod";
import type { CurrencyCode } from "../money/currency";
import { MoneyError } from "../money/errors";
import { convert, type ExchangeRate } from "../money/exchange-rate";
import type { Money } from "../money/money";
import { exchangeRateSchema, moneySchema } from "../money/schemas";
import { SaleError } from "./errors";

/** Medios de pago (`paymentMethod`). Cada pago de una venta se guarda por separado. */
export const PAYMENT_METHODS = [
  "cash",
  "mobile_payment",
  "transfer",
  "card",
  "zelle",
  "other",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * Un pago: medio, monto en la moneda en que se pagó y, si esa moneda no es la
 * de la venta, la tasa usada para convertirlo (se guarda con la venta).
 */
export interface Payment {
  readonly method: PaymentMethod;
  readonly amount: Money;
  /** `null` si se pagó en la moneda de la venta. */
  readonly exchangeRate: ExchangeRate | null;
}

export interface PaymentInput {
  readonly method: PaymentMethod;
  readonly amount: Money;
  readonly exchangeRate?: ExchangeRate | null | undefined;
}

/** ¿Son la misma tasa? Mismo sentido y mismo valor (la fecha puede variar). */
export function sameRate(a: ExchangeRate, b: ExchangeRate): boolean {
  return a.from === b.from && a.to === b.to && a.rate === b.rate;
}

/** ¿La tasa une exactamente estas dos monedas (en cualquier sentido)? */
export function rateLinks(rate: ExchangeRate, a: CurrencyCode, b: CurrencyCode): boolean {
  return (rate.from === a && rate.to === b) || (rate.from === b && rate.to === a);
}

export function payment(input: PaymentInput): Payment {
  if (!(PAYMENT_METHODS as readonly string[]).includes(input.method)) {
    throw new SaleError("INVALID_PAYMENT", `Medio de pago desconocido: "${String(input.method)}"`);
  }
  if (input.amount.minor <= 0) {
    throw new SaleError("INVALID_PAYMENT", "El monto de un pago debe ser mayor que cero");
  }
  const rate = input.exchangeRate ?? null;
  if (rate && rate.from !== input.amount.currency && rate.to !== input.amount.currency) {
    throw new MoneyError(
      "CURRENCY_MISMATCH",
      `La tasa ${rate.from}→${rate.to} no sirve para un pago en ${input.amount.currency}`,
    );
  }
  return Object.freeze({
    method: input.method,
    amount: Object.freeze({ ...input.amount }),
    exchangeRate: rate ? Object.freeze({ ...rate }) : null,
  });
}

/**
 * Cuánto vale el pago en la moneda de la venta. Si la moneda es otra, exige la
 * tasa entre las dos y convierte con `convert` (redondeo al centavo).
 */
export function paymentValue(p: Payment, saleCurrency: CurrencyCode): Money {
  if (p.amount.currency === saleCurrency) {
    if (p.exchangeRate) {
      throw new SaleError(
        "UNEXPECTED_RATE",
        `Un pago en ${saleCurrency} no lleva tasa en una venta en ${saleCurrency}`,
      );
    }
    return p.amount;
  }
  if (!p.exchangeRate) {
    throw new SaleError(
      "MISSING_RATE",
      `Un pago en ${p.amount.currency} necesita la tasa a ${saleCurrency}`,
    );
  }
  if (!rateLinks(p.exchangeRate, p.amount.currency, saleCurrency)) {
    throw new MoneyError(
      "CURRENCY_MISMATCH",
      `La tasa ${p.exchangeRate.from}→${p.exchangeRate.to} no convierte ${p.amount.currency} a ${saleCurrency}`,
    );
  }
  return convert(p.amount, p.exchangeRate);
}

export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

/** Pago que llega de la pantalla de cobro o de la base. */
export const paymentSchema = z
  .object({
    method: paymentMethodSchema,
    amount: moneySchema,
    exchangeRate: exchangeRateSchema.nullish(),
  })
  .transform((value, ctx) => {
    try {
      return payment(value);
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        message: error instanceof Error ? error.message : "Pago inválido",
      });
      return z.NEVER;
    }
  });

export type PaymentSchemaInput = z.input<typeof paymentSchema>;
