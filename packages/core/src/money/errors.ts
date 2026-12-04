/**
 * Códigos de error del módulo de dinero. La interfaz traduce el código a un
 * texto para el usuario; el mensaje en español es para quien programa.
 */
export type MoneyErrorCode =
  | "INVALID_AMOUNT"
  | "TOO_MANY_DECIMALS"
  | "UNSAFE_INTEGER"
  | "UNSUPPORTED_CURRENCY"
  | "CURRENCY_MISMATCH"
  | "UNIT_MISMATCH"
  | "INVALID_RATE"
  | "ZERO_PRICE";

export class MoneyError extends Error {
  readonly code: MoneyErrorCode;

  constructor(code: MoneyErrorCode, message: string) {
    super(message);
    this.name = "MoneyError";
    this.code = code;
  }
}
