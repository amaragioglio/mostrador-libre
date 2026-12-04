import { assertCurrencyCode, type CurrencyCode } from "./currency";
import { assertSafeInteger, divideRounded, toSafeInteger } from "./decimal";
import { MoneyError } from "./errors";
import { MILLI_PER_UNIT, type Quantity } from "./quantity";

/**
 * Dinero como entero en la unidad mínima de su moneda (ADR 0003).
 * USD 12,50 → `{ minor: 1250, currency: "USD" }`. Nunca coma flotante.
 */
export interface Money {
  readonly minor: number;
  readonly currency: CurrencyCode;
}

export function money(minor: number, currency: CurrencyCode): Money {
  assertSafeInteger(minor, "El monto");
  return Object.freeze({ minor, currency: assertCurrencyCode(currency) });
}

export function zero(currency: CurrencyCode): Money {
  return money(0, currency);
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new MoneyError(
      "CURRENCY_MISMATCH",
      `No se pueden combinar ${a.currency} y ${b.currency} sin convertir con una tasa`,
    );
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(toSafeInteger(BigInt(a.minor) + BigInt(b.minor)), a.currency);
}

export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(toSafeInteger(BigInt(a.minor) - BigInt(b.minor)), a.currency);
}

export function negate(a: Money): Money {
  return money(a.minor === 0 ? 0 : -a.minor, a.currency);
}

/** Suma una lista; con lista vacía devuelve cero en `currency`. */
export function sum(items: readonly Money[], currency: CurrencyCode): Money {
  return items.reduce((total, item) => add(total, item), zero(currency));
}

/**
 * Precio por unidad (o por kg, o por litro) × cantidad, redondeado al centavo
 * con la mitad alejándose de cero. Ej.: 3,99 USD/kg × 0,750 kg = 2,99 USD.
 */
export function multiplyByQuantity(unitPrice: Money, qty: Quantity): Money {
  const total = divideRounded(BigInt(unitPrice.minor) * BigInt(qty.milli), BigInt(MILLI_PER_UNIT));
  return money(toSafeInteger(total), unitPrice.currency);
}

/**
 * Cantidad en milésimas que corresponde a un importe a un precio por unidad.
 * Es la inversa de `multiplyByQuantity`: `amountToMilli($1.251, $3.680/kg)`
 * devuelve 340 milésimas (0,340 kg), redondeando la mitad alejándose de cero.
 * El precio debe ser mayor que cero; si no, la división lanza.
 */
export function amountToMilli(amount: Money, unitPrice: Money): number {
  assertSameCurrency(amount, unitPrice);
  return toSafeInteger(
    divideRounded(BigInt(amount.minor) * BigInt(MILLI_PER_UNIT), BigInt(unitPrice.minor)),
  );
}

export function compare(a: Money, b: Money): -1 | 0 | 1 {
  assertSameCurrency(a, b);
  return a.minor === b.minor ? 0 : a.minor < b.minor ? -1 : 1;
}

export function equals(a: Money, b: Money): boolean {
  return a.currency === b.currency && a.minor === b.minor;
}

export function isZero(a: Money): boolean {
  return a.minor === 0;
}

export function isNegative(a: Money): boolean {
  return a.minor < 0;
}

export function isPositive(a: Money): boolean {
  return a.minor > 0;
}
