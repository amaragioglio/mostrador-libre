import {
  type CurrencyCode,
  type ExchangeRate,
  type ExchangeRateInput,
  exchangeRateCreatedBySchema,
  exchangeRateSchema,
} from "@mostrador-libre/core";
import { and, desc, eq } from "drizzle-orm";
import type { Database } from "./client";
import { uuidv7 } from "./id";
import { exchangeRates } from "./schema";

type ExchangeRateRow = typeof exchangeRates.$inferSelect;

/** Lo que sale de la base también se valida con los esquemas de `core` (ADR 0003). */
function toExchangeRate(row: ExchangeRateRow): ExchangeRate {
  return exchangeRateSchema.parse({
    from: row.fromCurrency,
    to: row.toCurrency,
    rate: row.rate,
    effectiveAt: row.effectiveAt,
  });
}

/**
 * Guarda la tasa del día cargada a mano. Valida la tasa con `exchangeRateSchema`
 * y quién la cargó con `exchangeRateCreatedBySchema` antes de escribir.
 * Devuelve la tasa ya validada y normalizada por `core`.
 */
export async function saveExchangeRate(
  db: Database,
  input: ExchangeRateInput,
  createdBy: string,
  now: Date = new Date(),
): Promise<ExchangeRate> {
  const rate = exchangeRateSchema.parse(input);
  const who = exchangeRateCreatedBySchema.parse(createdBy);
  const id = uuidv7(now.getTime());
  await db.insert(exchangeRates).values({
    id,
    fromCurrency: rate.from,
    toCurrency: rate.to,
    rate: rate.rate,
    effectiveAt: rate.effectiveAt,
    createdBy: who,
    createdAt: now,
    updatedAt: now,
  });
  return rate;
}

/**
 * Tasa vigente para `from` → `to` en una fecha: la más reciente cargada con
 * vigencia en esa fecha o antes. `dateKey` es "YYYY-MM-DD". Devuelve
 * `undefined` si no hay ninguna (hay que cargarla).
 */
export async function getExchangeRateForDate(
  db: Database,
  from: CurrencyCode,
  to: CurrencyCode,
  dateKey: string,
): Promise<ExchangeRate | undefined> {
  const rows = await db
    .select()
    .from(exchangeRates)
    .where(and(eq(exchangeRates.fromCurrency, from), eq(exchangeRates.toCurrency, to)))
    .orderBy(desc(exchangeRates.effectiveAt), desc(exchangeRates.createdAt));
  const row = rows.find((candidate) => candidate.effectiveAt.slice(0, 10) <= dateKey);
  return row && toExchangeRate(row);
}
