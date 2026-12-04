import {
  type CurrencyCode,
  computePriceChanges,
  formatMoney,
  minorUnits,
  money,
  type PriceChange,
  type PriceRounding,
  type Product,
  parsePercentage,
} from "@mostrador-libre/core";
import { messages } from "@/i18n";

export interface RoundingOption {
  value: PriceRounding;
  label: string;
}

/**
 * Opciones de redondeo para la pantalla: sin redondeo (al centavo) o múltiplos
 * expresados en la moneda base del comercio (ej. $10 o $50). El múltiplo viaja
 * en la unidad mínima de la moneda: en una moneda de 2 decimales $10 = 1000.
 */
export function roundingOptions(baseCurrency: CurrencyCode, locale: string): RoundingOption[] {
  const t = messages.priceChanges;
  const unit = 10 ** minorUnits(baseCurrency);
  const options: RoundingOption[] = [{ value: { mode: "none" }, label: t.roundingNone }];
  for (const amount of [10, 50, 100, 500, 1000]) {
    const minor = amount * unit;
    options.push({
      value: { mode: "multiple", minor },
      label: t.roundingTo.replace("{amount}", formatMoney(money(minor, baseCurrency), locale)),
    });
  }
  return options;
}

/**
 * Texto de una fila de la vista previa: "precio viejo → precio nuevo", o
 * "precio · sin cambio" si no cambia (por ejemplo, un producto con precio 0,
 * que queda fuera del cálculo).
 */
export function previewPrice(change: PriceChange, locale: string): string {
  const from = formatMoney(change.from, locale);
  if (change.from.minor === change.to.minor) {
    return `${from} · ${messages.priceChanges.unchanged}`;
  }
  return `${from} → ${formatMoney(change.to, locale)}`;
}

export type PercentageFieldResult = { data: number } | { error: string };

/** Pasa el texto del campo a centésimas de punto porcentual, con su error. */
export function parsePercentageField(text: string, locale: string): PercentageFieldResult {
  try {
    return { data: parsePercentage(text, locale) };
  } catch {
    return { error: messages.priceChanges.errors.percentage };
  }
}

/**
 * Calcula la vista previa de precios. Devuelve los cambios o el texto de error
 * para mostrar, traduciendo los errores de `core` (negativo, desborde…).
 */
export function priceChangesFor(
  products: readonly Product[],
  percentage: number,
  rounding: PriceRounding,
): { changes: PriceChange[] } | { error: string } {
  const t = messages.priceChanges.errors;
  try {
    return { changes: computePriceChanges(products, percentage, rounding) };
  } catch (cause) {
    if (cause instanceof Error && "code" in cause) {
      if (cause.code === "UNSAFE_INTEGER") return { error: t.overflow };
      if (cause.code === "INVALID_AMOUNT") return { error: t.negativePrice };
      if (cause.code === "ZERO_PRICE") return { error: t.zeroPrice };
    }
    return { error: t.invalid };
  }
}
