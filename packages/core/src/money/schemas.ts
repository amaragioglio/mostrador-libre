import { z } from "zod";
import { type CurrencyCode, SUPPORTED_CURRENCIES, minorUnits } from "./currency";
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

/**
 * Convierte un número que llega de Excel a texto canónico sin aceptar
 * decimales de más: 12.5 → "12.5"; 12.345 con 2 decimales → error.
 */
function numberToCanonical(value: number, scale: number): string {
  if (!Number.isFinite(value)) {
    throw new MoneyError("INVALID_AMOUNT", `${value} no es un número válido`);
  }
  const fixed = value.toFixed(scale);
  if (Math.abs(Number(fixed) - value) > 1e-9) {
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
