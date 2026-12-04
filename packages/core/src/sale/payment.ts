import { z } from "zod";
import type { CurrencyCode } from "../money/currency";
import { MoneyError } from "../money/errors";
import { convert, type ExchangeRate } from "../money/exchange-rate";
import type { Money } from "../money/money";
import { exchangeRateSchema, moneySchema } from "../money/schemas";
import { SaleError } from "./errors";
import { PAYMENT_METHODS, type PaymentMethod, paymentMethodSchema } from "./payment-method";
import {
  findPaymentMethod,
  type PaymentMethodCatalog,
  type PaymentMethodSnapshot,
  paymentMethodSnapshotSchema,
} from "./payment-method-catalog";

export { PAYMENT_METHODS, type PaymentMethod, paymentMethodSchema } from "./payment-method";

/**
 * Un pago: medio, monto en la moneda en que se pagó y, si esa moneda no es la
 * de la venta, la tasa usada para convertirlo (se guarda con la venta).
 */
export interface Payment {
  readonly method: PaymentMethod;
  readonly amount: Money;
  /** `null` si se pagó en la moneda de la venta. */
  readonly exchangeRate: ExchangeRate | null;
  /** Copia histórica del catálogo. Ausente en pagos anteriores al catálogo. */
  readonly paymentMethod?: PaymentMethodSnapshot | undefined;
  readonly reference?: string | undefined;
}

export interface PaymentInput {
  readonly method: PaymentMethod;
  readonly amount: Money;
  readonly exchangeRate?: ExchangeRate | null | undefined;
  readonly paymentMethod?: PaymentMethodSnapshot | undefined;
  readonly reference?: string | undefined;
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
  const snapshot = input.paymentMethod
    ? Object.freeze(paymentMethodSnapshotSchema.parse(input.paymentMethod))
    : undefined;
  const reference =
    input.reference === undefined ? undefined : paymentReferenceSchema.parse(input.reference);
  if (snapshot) {
    if (snapshot.legacyMethod !== input.method || snapshot.currency !== input.amount.currency) {
      throw new SaleError("INVALID_PAYMENT", "El pago no corresponde al medio y su moneda");
    }
    if (snapshot.requiresReference && !reference) {
      throw new SaleError("INVALID_PAYMENT", "El medio de pago necesita una referencia");
    }
  }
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
    ...(snapshot ? { paymentMethod: snapshot } : {}),
    ...(reference ? { reference } : {}),
  });
}

export interface CatalogPaymentInput {
  readonly paymentMethodId: string;
  readonly amount: Money;
  readonly exchangeRate?: ExchangeRate | null | undefined;
  readonly reference?: string | undefined;
}

/** Cobro nuevo: exige un medio activo. La lectura histórica usa paymentSchema sin catálogo. */
export function catalogPayment(catalog: PaymentMethodCatalog, input: CatalogPaymentInput): Payment {
  const method = findPaymentMethod(catalog, input.paymentMethodId);
  if (!method?.active) {
    throw new SaleError("INVALID_PAYMENT", "El medio de pago no existe o está desactivado");
  }
  return paymentSchema.parse({
    method: method.legacyMethod,
    paymentMethod: method,
    amount: input.amount,
    exchangeRate: input.exchangeRate,
    reference: input.reference,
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

const paymentReferenceSchema = z.string().trim().min(1).max(120);

/** Pago que llega de la pantalla de cobro o de la base. */
export const paymentSchema = z
  .object({
    method: paymentMethodSchema,
    amount: moneySchema,
    exchangeRate: exchangeRateSchema.nullish(),
    paymentMethod: paymentMethodSnapshotSchema.optional(),
    reference: paymentReferenceSchema.optional(),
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
