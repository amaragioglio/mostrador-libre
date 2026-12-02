import { assertSafeInteger } from "./decimal";
import { MoneyError } from "./errors";

/**
 * Cantidades en milésimas (ADR 0003): 1 unidad = 1000; 0,750 kg = 750.
 * Sirve igual para unidades, kilos y litros.
 */
export const QUANTITY_SCALE = 3;
export const MILLI_PER_UNIT = 1000;

export const QUANTITY_UNITS = ["unit", "kg", "l"] as const;
export type QuantityUnit = (typeof QUANTITY_UNITS)[number];

export interface Quantity {
  readonly milli: number;
  readonly unit: QuantityUnit;
}

export function isQuantityUnit(value: string): value is QuantityUnit {
  return (QUANTITY_UNITS as readonly string[]).includes(value);
}

/** Crea una cantidad a partir de milésimas. `quantity(750, "kg")` = 0,750 kg. */
export function quantity(milli: number, unit: QuantityUnit): Quantity {
  assertSafeInteger(milli, "La cantidad en milésimas");
  if (!isQuantityUnit(unit)) {
    throw new MoneyError("UNIT_MISMATCH", `Unidad desconocida: "${String(unit)}"`);
  }
  return Object.freeze({ milli, unit });
}

/** Cantidad entera: `wholeQuantity(3, "unit")` = 3 unidades. */
export function wholeQuantity(count: number, unit: QuantityUnit): Quantity {
  assertSafeInteger(count, "La cantidad");
  return quantity(count * MILLI_PER_UNIT, unit);
}

function assertSameUnit(a: Quantity, b: Quantity): void {
  if (a.unit !== b.unit) {
    throw new MoneyError("UNIT_MISMATCH", `No se pueden combinar ${a.unit} con ${b.unit}`);
  }
}

export function addQuantities(a: Quantity, b: Quantity): Quantity {
  assertSameUnit(a, b);
  return quantity(a.milli + b.milli, a.unit);
}

export function subtractQuantities(a: Quantity, b: Quantity): Quantity {
  assertSameUnit(a, b);
  return quantity(a.milli - b.milli, a.unit);
}

export function compareQuantities(a: Quantity, b: Quantity): -1 | 0 | 1 {
  assertSameUnit(a, b);
  return a.milli === b.milli ? 0 : a.milli < b.milli ? -1 : 1;
}

export function isZeroQuantity(q: Quantity): boolean {
  return q.milli === 0;
}

export function isNegativeQuantity(q: Quantity): boolean {
  return q.milli < 0;
}
