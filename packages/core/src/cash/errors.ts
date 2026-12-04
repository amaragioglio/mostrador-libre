/**
 * Códigos de error de la caja (`cashSession`). La interfaz traduce el código a
 * un texto para el usuario; el mensaje en español es para quien programa.
 */
export type CashSessionErrorCode =
  | "SESSION_CLOSED"
  | "SESSION_MISMATCH"
  | "DUPLICATE_CURRENCY"
  | "DUPLICATE_COUNT"
  | "INVALID_CLOSE_TIME";

export class CashSessionError extends Error {
  readonly code: CashSessionErrorCode;

  constructor(code: CashSessionErrorCode, message: string) {
    super(message);
    this.name = "CashSessionError";
    this.code = code;
  }
}
