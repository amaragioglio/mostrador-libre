import { MoneyError } from "./errors";

/**
 * Utilidades internas de aritmética decimal exacta con enteros (bigint).
 * Nunca se usa coma flotante para calcular dinero ni cantidades (ADR 0003).
 */

const CANONICAL_DECIMAL = /^(-)?(\d+)(?:\.(\d+))?$/;

/** Divide y redondea la mitad alejándose de cero (para positivos: mitad hacia arriba). */
export function divideRounded(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) {
    throw new RangeError("División por cero");
  }
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const quotient = n / d;
  const remainder = n % d;
  const rounded = remainder * 2n >= d ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

export function pow10(exponent: number): bigint {
  return 10n ** BigInt(exponent);
}

/**
 * Convierte un decimal canónico ("-1234.5") a entero escalado.
 * Ejemplo: ("12.5", 2) → 1250n. Falla si tiene más decimales que `scale`.
 */
export function parseCanonicalDecimal(text: string, scale: number): bigint {
  const match = CANONICAL_DECIMAL.exec(text);
  if (!match) {
    throw new MoneyError("INVALID_AMOUNT", `"${text}" no es un número decimal válido`);
  }
  const [, sign, integerPart = "0", fractionPart = ""] = match;
  if (fractionPart.length > scale) {
    throw new MoneyError(
      "TOO_MANY_DECIMALS",
      `"${text}" tiene ${fractionPart.length} decimales; el máximo es ${scale}`,
    );
  }
  const scaled = BigInt(integerPart + fractionPart.padEnd(scale, "0"));
  return sign ? -scaled : scaled;
}

/** Convierte un entero escalado a decimal canónico. Ejemplo: (1250n, 2) → "12.50". */
export function formatCanonicalDecimal(value: bigint, scale: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(scale + 1, "0");
  const integerPart = scale === 0 ? digits : digits.slice(0, -scale);
  const fractionPart = scale === 0 ? "" : `.${digits.slice(-scale)}`;
  return `${negative ? "-" : ""}${integerPart}${fractionPart}`;
}

/** Pasa un bigint a number solo si es un entero seguro. */
export function toSafeInteger(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new MoneyError(
      "UNSAFE_INTEGER",
      `${value} es demasiado grande para guardarse con exactitud`,
    );
  }
  return Number(value);
}

export function assertSafeInteger(value: number, what: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(
      "UNSAFE_INTEGER",
      `${what} debe ser un entero seguro; se recibió ${value}`,
    );
  }
}
