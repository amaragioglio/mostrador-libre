import type { Sale } from "@mostrador-libre/core";

/** TODO #31: reemplazar por el guardado atómico de venta, pagos y stock. */
export async function saveSale(_sale: Sale): Promise<{ persisted: false }> {
  return { persisted: false };
}
