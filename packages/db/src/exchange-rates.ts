import {
  type CurrencyCode,
  currencyCodeSchema,
  type ExchangeRate,
  exchangeRateSchema,
} from "@mostrador-libre/core";
import { and, desc, eq, lte } from "drizzle-orm";
import type { Database } from "./client";
import { uuidv7 } from "./id";
import { exchangeRates } from "./schema";

/** Una tasa guardada: el `ExchangeRate` de `core` más quién la cargó y cuándo. */
export interface SavedExchangeRate {
  readonly id: string;
  readonly exchangeRate: ExchangeRate;
  readonly createdBy: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Datos para guardar una tasa. `effectiveAt` es un día (o fecha y hora) ISO 8601. */
export interface ExchangeRateInput {
  from: string;
  to: string;
  rate: string;
  effectiveAt: string;
}

export interface SaveExchangeRateOptions {
  /** Quién la cargó. Sin usuarios todavía (issue #38) queda null. */
  createdBy?: string | null;
}

type ExchangeRateRow = typeof exchangeRates.$inferSelect;

/** La fecha efectiva se guarda como milisegundos (UTC), como las demás fechas. */
function toEffectiveAt(effectiveAt: string): Date {
  return new Date(effectiveAt);
}

/** Devuelve el día ISO (`YYYY-MM-DD`) en UTC del instante guardado. */
function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Lo que sale de la base también se valida con los esquemas de `core` (ADR 0003). */
function toSavedExchangeRate(row: ExchangeRateRow): SavedExchangeRate {
  return {
    id: row.id,
    exchangeRate: exchangeRateSchema.parse({
      from: row.from,
      to: row.to,
      rate: row.rate,
      effectiveAt: toIsoDate(row.effectiveAt),
    }),
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Fin del día (UTC) para comparar con la vigencia de las tasas. */
function endOfDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 23, 59, 59, 999),
  );
}

/**
 * Guarda una tasa nueva. Valida con `exchangeRateSchema` y guarda la tasa como
 * texto decimal canónico, nunca como float (regla 1).
 */
export async function saveExchangeRate(
  db: Database,
  input: ExchangeRateInput,
  options: SaveExchangeRateOptions = {},
  now: Date = new Date(),
): Promise<SavedExchangeRate> {
  const valid = exchangeRateSchema.parse(input);
  const id = uuidv7(now.getTime());
  await db.insert(exchangeRates).values({
    id,
    from: valid.from,
    to: valid.to,
    rate: valid.rate,
    effectiveAt: toEffectiveAt(valid.effectiveAt),
    createdBy: options.createdBy ?? null,
    createdAt: now,
    updatedAt: now,
  });
  const row = await db.select().from(exchangeRates).where(eq(exchangeRates.id, id)).get();
  if (!row) throw new Error(`No se pudo leer la tasa guardada ${id}`);
  return toSavedExchangeRate(row);
}

/**
 * Tasa vigente en `date` (la más reciente con vigencia menor o igual al fin de
 * ese día), o `undefined` si no hay ninguna. Sirve para que la venta use la
 * tasa que corresponde a la fecha, no la de hoy por accidente (ADR 0003).
 */
export async function getExchangeRateForDate(
  db: Database,
  from: string,
  to: string,
  date: Date,
): Promise<SavedExchangeRate | undefined> {
  const fromCurrency: CurrencyCode = currencyCodeSchema.parse(from);
  const toCurrency: CurrencyCode = currencyCodeSchema.parse(to);
  const row = await db
    .select()
    .from(exchangeRates)
    .where(
      and(
        eq(exchangeRates.from, fromCurrency),
        eq(exchangeRates.to, toCurrency),
        lte(exchangeRates.effectiveAt, endOfDay(date)),
      ),
    )
    .orderBy(desc(exchangeRates.effectiveAt), desc(exchangeRates.id))
    .get();
  return row && toSavedExchangeRate(row);
}
