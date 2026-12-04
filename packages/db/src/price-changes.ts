import type { PriceChange } from "@mostrador-libre/core";
import type { Database } from "./client";

/**
 * Aplica los precios nuevos que calculó `computePriceChanges` de `core`.
 *
 * TODO #47: guardar todos los cambios en una sola transacción atómica con
 * `db_transaction` (ADR 0007). No escribirlos de a uno: un `UPDATE` por
 * producto no es atómico y una actualización a medias no puede quedar así.
 */
export async function applyPriceChanges(
  _database: Database,
  _changes: readonly PriceChange[],
  _now: Date = new Date(),
): Promise<{ persisted: false }> {
  return { persisted: false };
}
