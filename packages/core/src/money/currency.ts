import { MoneyError } from "./errors";

/**
 * Monedas soportadas y su cantidad de decimales (unidad mínima, ISO 4217).
 * Para agregar una moneda: sumarla aquí con sus decimales y una prueba.
 */
const MINOR_UNITS = {
  ARS: 2,
  BOB: 2,
  BRL: 2,
  CLP: 0,
  COP: 2,
  CRC: 2,
  DOP: 2,
  EUR: 2,
  GTQ: 2,
  HNL: 2,
  MXN: 2,
  NIO: 2,
  PAB: 2,
  PEN: 2,
  PYG: 0,
  USD: 2,
  UYU: 2,
  VES: 2,
} as const satisfies Record<string, number>;

export type CurrencyCode = keyof typeof MINOR_UNITS;

export const SUPPORTED_CURRENCIES = Object.keys(MINOR_UNITS) as [CurrencyCode, ...CurrencyCode[]];

export function isCurrencyCode(value: string): value is CurrencyCode {
  return Object.hasOwn(MINOR_UNITS, value);
}

export function assertCurrencyCode(value: string): CurrencyCode {
  if (!isCurrencyCode(value)) {
    throw new MoneyError("UNSUPPORTED_CURRENCY", `La moneda "${value}" no está soportada`);
  }
  return value;
}

/** Cantidad de decimales de la moneda. USD → 2, CLP → 0. */
export function minorUnits(currency: CurrencyCode): number {
  return MINOR_UNITS[currency];
}
