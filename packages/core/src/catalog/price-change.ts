import {
  assertSafeInteger,
  divideRounded,
  parseCanonicalDecimal,
  toSafeInteger,
} from "../money/decimal";
import { MoneyError } from "../money/errors";
import { parseDecimalInput } from "../money/locale";
import { type Money, money } from "../money/money";
import type { Product } from "./product";

/**
 * Actualización masiva de precios (modo inflación). Lógica pura: calcula el
 * precio nuevo de cada producto a partir de un porcentaje (aumento o descuento)
 * y una regla de redondeo, y lo devuelve junto al viejo, en centavos. La
 * escritura atómica en la base vive en `packages/db` (ADR 0007).
 */

/**
 * El porcentaje se guarda en centésimas de punto porcentual para no usar coma
 * flotante: 1 % = 100, 10 % = 1000, −10 % = −1000, 0 = sin cambio.
 */
export const PERCENT_SCALE = 2;

/** Regla de redondeo del precio nuevo. `none` lo deja en centavos (sin redondeo extra). */
export type PriceRounding =
  | { readonly mode: "none" }
  | { readonly mode: "multiple"; readonly minor: number };

/** Precio viejo → nuevo de un producto. `from` y `to` están en la unidad mínima (centavos). */
export interface PriceChange {
  readonly productId: string;
  readonly from: Money;
  readonly to: Money;
}

const PERCENT_DENOMINATOR = 100n * 10n ** BigInt(PERCENT_SCALE);

/** División entera hacia −∞ (BigInt trunca hacia cero). */
function floorDiv(value: bigint, divisor: bigint): bigint {
  const quotient = value / divisor;
  return value % divisor !== 0n && value < 0n ? quotient - 1n : quotient;
}

/**
 * Lleva `value` a un múltiplo de `minor` sin ir nunca en contra del cambio:
 * en un aumento redondea hacia arriba y en un descuento hacia abajo. Así, en
 * modo inflación ningún producto termina más barato por el redondeo. Con 0 %
 * no hay dirección: va al múltiplo más cercano (mitad alejándose de cero).
 */
function roundToMultiple(value: bigint, minor: number, percentage: number): bigint {
  const step = BigInt(minor);
  if (percentage > 0) return -floorDiv(-value, step) * step;
  if (percentage < 0) return floorDiv(value, step) * step;
  return divideRounded(value, step) * step;
}

/**
 * Calcula el precio nuevo de cada producto. Primero lo lleva al centavo con la
 * regla de redondeo de `core` (mitad alejándose de cero).
 *
 * `percentage` es un entero con signo en centésimas de punto porcentual:
 * positivo sube, negativo baja. Con `{ mode: "multiple", minor }` lleva además
 * el precio a un múltiplo de `minor` centavos (1000 = $10 en una moneda de 2
 * decimales): **hacia arriba en un aumento y hacia abajo en un descuento**, para
 * que el redondeo nunca mueva el precio en contra del cambio. Con `none` solo
 * redondea al centavo.
 *
 * Un producto con precio 0 queda fuera del cálculo: se devuelve sin cambio
 * (`from` = `to`). Falla si un precio nuevo quedaría negativo, en cero o no
 * entra en un entero seguro.
 */
export function computePriceChanges(
  products: readonly Product[],
  percentage: number,
  rounding: PriceRounding,
): PriceChange[] {
  assertSafeInteger(percentage, "El porcentaje en centésimas");
  if (rounding.mode === "multiple") {
    assertSafeInteger(rounding.minor, "El múltiplo de redondeo");
    if (rounding.minor <= 0) {
      throw new MoneyError("INVALID_AMOUNT", "El múltiplo de redondeo debe ser mayor que cero");
    }
  }
  const numerator = PERCENT_DENOMINATOR + BigInt(percentage);
  return products.map((product) => {
    if (product.price.minor === 0) {
      return Object.freeze({ productId: product.id, from: product.price, to: product.price });
    }
    const scaled = divideRounded(BigInt(product.price.minor) * numerator, PERCENT_DENOMINATOR);
    const rounded =
      rounding.mode === "multiple" ? roundToMultiple(scaled, rounding.minor, percentage) : scaled;
    if (rounded < 0n) {
      throw new MoneyError(
        "INVALID_AMOUNT",
        `El nuevo precio de "${product.name}" quedaría negativo`,
      );
    }
    if (rounded === 0n) {
      throw new MoneyError("ZERO_PRICE", `El nuevo precio de "${product.name}" quedaría en cero`);
    }
    return Object.freeze({
      productId: product.id,
      from: product.price,
      to: money(toSafeInteger(rounded), product.price.currency),
    });
  });
}

/**
 * Lee un porcentaje escrito por una persona ("10", "12,5", "-10") y lo devuelve
 * en centésimas de punto porcentual: "12,5" → 1250, "10" → 1000, "-10" → -1000.
 */
export function parsePercentage(input: string, locale: string): number {
  const canonical = parseDecimalInput(input, locale, PERCENT_SCALE);
  return toSafeInteger(parseCanonicalDecimal(canonical, PERCENT_SCALE));
}
