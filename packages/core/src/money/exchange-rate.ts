import { type CurrencyCode, assertCurrencyCode, minorUnits } from "./currency";
import {
  divideRounded,
  formatCanonicalDecimal,
  parseCanonicalDecimal,
  pow10,
  toSafeInteger,
} from "./decimal";
import { MoneyError } from "./errors";
import { type Money, money } from "./money";

/** Decimales que guarda una tasa: 1 USD = 245,12345678 VES. */
export const RATE_SCALE = 8;

const ISO_DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-](\d{2}):(\d{2}))?)?$/;

function daysInMonth(year: number, month: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
}

/** Valida la fecha de verdad en el calendario: 2026-02-30 no existe. */
function isValidIsoDate(text: string): boolean {
  const match = ISO_DATE_TIME.exec(text);
  if (!match) return false;
  const [, y, mo, d, h = "0", mi = "0", sec = "0", offH = "0", offM = "0"] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month) &&
    Number(h) <= 23 &&
    Number(mi) <= 59 &&
    Number(sec) <= 59 &&
    Number(offH) <= 14 &&
    Number(offM) <= 59
  );
}

/**
 * Tasa del día: cuánto vale 1 `from` en `to`. Se guarda en cada venta para que
 * un cierre de caja viejo dé siempre lo mismo (ADR 0003).
 */
export interface ExchangeRate {
  readonly from: CurrencyCode;
  readonly to: CurrencyCode;
  /** Decimal canónico con punto, hasta 8 decimales, mayor que cero. Ej.: "245.5". */
  readonly rate: string;
  /** Fecha (o fecha y hora) ISO 8601 desde la que vale la tasa. */
  readonly effectiveAt: string;
}

export interface ExchangeRateInput {
  from: string;
  to: string;
  rate: string;
  effectiveAt: string;
}

export function exchangeRate(input: ExchangeRateInput): ExchangeRate {
  const from = assertCurrencyCode(input.from);
  const to = assertCurrencyCode(input.to);
  if (from === to) {
    throw new MoneyError("INVALID_RATE", "Una tasa necesita dos monedas distintas");
  }
  let scaled: bigint;
  try {
    scaled = parseCanonicalDecimal(input.rate, RATE_SCALE);
  } catch {
    throw new MoneyError(
      "INVALID_RATE",
      `Tasa inválida: "${input.rate}" (decimal con punto, hasta ${RATE_SCALE} decimales)`,
    );
  }
  if (scaled <= 0n) {
    throw new MoneyError("INVALID_RATE", "La tasa debe ser mayor que cero");
  }
  if (!isValidIsoDate(input.effectiveAt)) {
    throw new MoneyError("INVALID_RATE", `Fecha de la tasa inválida: "${input.effectiveAt}"`);
  }
  return Object.freeze({
    from,
    to,
    rate: normalizeRate(scaled),
    effectiveAt: input.effectiveAt,
  });
}

function normalizeRate(scaled: bigint): string {
  return formatCanonicalDecimal(scaled, RATE_SCALE).replace(/0+$/, "").replace(/\.$/, "");
}

/**
 * Convierte con la tasa en cualquiera de los dos sentidos y redondea a la
 * unidad mínima de la moneda destino (mitad alejándose de cero).
 * Ej.: con 1 USD = 36,5 VES, 10,00 USD → 365,00 VES y 100,00 VES → 2,74 USD.
 */
export function convert(amount: Money, rate: ExchangeRate): Money {
  const scaledRate = parseCanonicalDecimal(rate.rate, RATE_SCALE);
  const rateDenominator = pow10(RATE_SCALE);

  if (amount.currency === rate.from) {
    const numerator = BigInt(amount.minor) * scaledRate * pow10(minorUnits(rate.to));
    const denominator = rateDenominator * pow10(minorUnits(rate.from));
    return money(toSafeInteger(divideRounded(numerator, denominator)), rate.to);
  }
  if (amount.currency === rate.to) {
    const numerator = BigInt(amount.minor) * rateDenominator * pow10(minorUnits(rate.from));
    const denominator = scaledRate * pow10(minorUnits(rate.to));
    return money(toSafeInteger(divideRounded(numerator, denominator)), rate.from);
  }
  throw new MoneyError(
    "CURRENCY_MISMATCH",
    `La tasa ${rate.from}→${rate.to} no sirve para un monto en ${amount.currency}`,
  );
}
