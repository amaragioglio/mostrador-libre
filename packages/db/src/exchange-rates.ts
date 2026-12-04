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

/** Datos para guardar una tasa. `effectiveAt` es un día ISO 8601 (`YYYY-MM-DD`). */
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

/** Lo que sale de la base también se valida con los esquemas de `core` (ADR 0003). */
function toSavedExchangeRate(row: ExchangeRateRow): SavedExchangeRate {
  return {
    id: row.id,
    exchangeRate: exchangeRateSchema.parse({
      from: row.from,
      to: row.to,
      rate: row.rate,
      effectiveAt: row.effectiveAt,
    }),
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Día calendario local (`YYYY-MM-DD`) de un instante, sin pasar por UTC. */
export function toLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Guarda una tasa nueva. Valida con `exchangeRateSchema` y guarda la tasa como
 * texto decimal canónico, nunca como float (regla 1), con la vigencia como día
 * calendario local (`YYYY-MM-DD`).
 */
export async function saveExchangeRate(
  db: Database,
  input: ExchangeRateInput,
  options: SaveExchangeRateOptions = {},
  now: Date = new Date(),
): Promise<SavedExchangeRate> {
  const valid = exchangeRateSchema.parse(input);
  const id = uuidv7(now.getTime());
  // Escribe y devuelve la fila en una sola llamada a `db_transaction` (ADR 0007).
  const row = await db
    .insert(exchangeRates)
    .values({
      id,
      from: valid.from,
      to: valid.to,
      rate: valid.rate,
      effectiveAt: valid.effectiveAt,
      createdBy: options.createdBy ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();
  if (!row) throw new Error(`No se pudo leer la tasa guardada ${id}`);
  return toSavedExchangeRate(row);
}

/**
 * Tasa vigente en `date` (la más reciente con vigencia menor o igual al día
 * local de esa fecha), o `undefined` si no hay ninguna. Sirve para que la venta
 * use la tasa que corresponde a la fecha, no la de hoy por accidente (ADR 0003).
 */
export async function getExchangeRateForDate(
  db: Database,
  from: string,
  to: string,
  date: Date,
): Promise<SavedExchangeRate | undefined> {
  const fromCurrency: CurrencyCode = currencyCodeSchema.parse(from);
  const toCurrency: CurrencyCode = currencyCodeSchema.parse(to);
  const dateText = toLocalIsoDate(date);
  const row = await db
    .select()
    .from(exchangeRates)
    .where(
      and(
        eq(exchangeRates.from, fromCurrency),
        eq(exchangeRates.to, toCurrency),
        lte(exchangeRates.effectiveAt, dateText),
      ),
    )
    .orderBy(desc(exchangeRates.effectiveAt), desc(exchangeRates.id))
    .get();
  return row && toSavedExchangeRate(row);
}
