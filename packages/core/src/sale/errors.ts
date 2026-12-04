/**
 * Códigos de error del carrito y la venta. La interfaz traduce el código a un
 * texto para el usuario; el mensaje en español es para quien programa.
 * Los errores de monedas o unidades que no coinciden siguen siendo `MoneyError`.
 */
export type SaleErrorCode =
  | "INVALID_LINE_ID"
  | "DUPLICATE_LINE"
  | "LINE_NOT_FOUND"
  | "INVALID_QUANTITY"
  | "INVALID_PRICE"
  | "INVALID_PAYMENT"
  | "MISSING_RATE"
  | "UNEXPECTED_RATE"
  | "RATE_MISMATCH"
  | "EMPTY_CART"
  | "INSUFFICIENT_PAYMENT"
  | "CHANGE_WITHOUT_CASH"
  | "SCALE_WEIGHT_UNIT_MISMATCH"
  | "SCALE_AMOUNT_NO_PRICE"
  | "FIXED_TOTAL_LINE";

export class SaleError extends Error {
  readonly code: SaleErrorCode;

  constructor(code: SaleErrorCode, message: string) {
    super(message);
    this.name = "SaleError";
    this.code = code;
  }
}
