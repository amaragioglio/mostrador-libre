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

function roundToMultiple(value: bigint, minor: number): bigint {
  return divideRounded(value, BigInt(minor)) * BigInt(minor);
}

/**
 * Calcula el precio nuevo de cada producto con la regla de redondeo de `core`
 * (mitad alejándose de cero).
 *
 * `percentage` es un entero con signo en centésimas de punto porcentual:
 * positivo sube, negativo baja. Con `{ mode: "multiple", minor }` redondea al
 * múltiplo de `minor` centavos más cercano (1000 = $10 en una moneda de 2
 * decimales); con `none` solo redondea al centavo. Falla si un precio nuevo
 * quedaría negativo o no entra en un entero seguro.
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
    const scaled = divideRounded(BigInt(product.price.minor) * numerator, PERCENT_DENOMINATOR);
    const rounded = rounding.mode === "multiple" ? roundToMultiple(scaled, rounding.minor) : scaled;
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
