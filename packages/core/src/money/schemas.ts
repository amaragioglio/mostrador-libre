import { z } from "zod";
import { type CurrencyCode, minorUnits, SUPPORTED_CURRENCIES } from "./currency";
import { MoneyError } from "./errors";
import { exchangeRate } from "./exchange-rate";
import { parseMoney, parseQuantity } from "./locale";
import { money } from "./money";
import { QUANTITY_SCALE, QUANTITY_UNITS, type QuantityUnit, quantity } from "./quantity";

/**
 * Esquemas Zod: la única puerta de entrada para datos de dinero y cantidades
 * que vienen de formularios, de Excel o de la base (ADR 0003).
 */

const safeInteger = z.number().int().refine(Number.isSafeInteger, "Debe ser un entero seguro");

export const currencyCodeSchema = z.enum(SUPPORTED_CURRENCIES);
export const quantityUnitSchema = z.enum(QUANTITY_UNITS);

/** Dinero ya guardado (entero + moneda), por ejemplo leído de la base. */
export const moneySchema = z
  .object({ minor: safeInteger, currency: currencyCodeSchema })
  .transform((value) => money(value.minor, value.currency));

/** Cantidad ya guardada (milésimas + unidad). */
export const quantitySchema = z
  .object({ milli: safeInteger, unit: quantityUnitSchema })
  .transform((value) => quantity(value.milli, value.unit));

export const exchangeRateSchema = z
  .object({
    from: currencyCodeSchema,
    to: currencyCodeSchema,
    rate: z.string(),
    effectiveAt: z.string(),
  })
  .transform((value, ctx) => {
    try {
      return exchangeRate(value);
    } catch (error) {
      ctx.addIssue({ code: "custom", message: messageOf(error) });
      return z.NEVER;
    }
  });

/** Quién cargó la tasa del día: en fase-1 un nombre libre (todavía no hay usuarios). */
export const exchangeRateCreatedBySchema = z.string().trim().min(1, "Indica quién cargó la tasa");

/**
 * Convierte un número que llega de Excel a texto canónico sin aceptar
 * decimales de más: 12.5 → "12.50"; 12.345 con 2 decimales → error.
 *
 * Un número de coma flotante solo tiene unos 15 dígitos exactos. Si el valor
 * es tan grande que ya no distingue centavos (o milésimas) con margen, se
 * rechaza y hay que enviarlo como texto, que se lee exacto.
 */
function numberToCanonical(value: number, scale: number): string {
  if (!Number.isFinite(value)) {
    throw new MoneyError("INVALID_AMOUNT", `${value} no es un número válido`);
  }
  // Se exigen 2 dígitos de margen por debajo de la unidad mínima.
  if (Math.abs(value) * 10 ** (scale + 2) > Number.MAX_SAFE_INTEGER) {
    throw new MoneyError(
      "UNSAFE_INTEGER",
      `${value} es demasiado grande para leerse exacto como número; envíalo como texto`,
    );
  }
  const fixed = value.toFixed(scale);
  const tolerance = Math.max(Number.EPSILON * Math.abs(value) * 4, 1e-12);
  if (Math.abs(Number(fixed) - value) > tolerance) {
    throw new MoneyError("TOO_MANY_DECIMALS", `${value} tiene más de ${scale} decimales`);
  }
  return fixed;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Valor inválido";
}

/**
 * Monto escrito por una persona o leído de Excel: texto según el país
 * ("1.234,50" en es-AR) o número de celda (1234.5).
 */
export function moneyInputSchema(currency: CurrencyCode, locale: string) {
  return z.union([z.string(), z.number()]).transform((value, ctx) => {
    try {
      const text =
        typeof value === "number" ? numberToCanonical(value, minorUnits(currency)) : value;
      const parseLocale = typeof value === "number" ? "en-US" : locale;
      return parseMoney(text, currency, parseLocale);
    } catch (error) {
      ctx.addIssue({ code: "custom", message: messageOf(error) });
      return z.NEVER;
    }
  });
}

/** Cantidad escrita por una persona o leída de Excel ("0,750" o 0.75). */
export function quantityInputSchema(unit: QuantityUnit, locale: string) {
  return z.union([z.string(), z.number()]).transform((value, ctx) => {
    try {
      const text = typeof value === "number" ? numberToCanonical(value, QUANTITY_SCALE) : value;
      const parseLocale = typeof value === "number" ? "en-US" : locale;
      return parseQuantity(text, unit, parseLocale);
    } catch (error) {
      ctx.addIssue({ code: "custom", message: messageOf(error) });
      return z.NEVER;
    }
  });
}
