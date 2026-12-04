import {
  type BusinessType,
  businessTypeSchema,
  type StoreFeature,
  storeFeatureSchema,
} from "@mostrador-libre/core";
import { asc, eq } from "drizzle-orm";
import type { Database } from "./client";
import { uuidv7 } from "./id";
import { storeConfiguration, storeFeatures } from "./schema";

export class StoreConfigurationMissingError extends Error {
  override name = "StoreConfigurationMissingError";
  constructor() {
    super("El comercio todavía no está configurado");
  }
}

/**
 * Lo que el dueño eligió, por id de función (ADR 0008). Incluye ids que el
 * catálogo actual no conoce (p. ej. de un módulo que se quitó): `core` los ignora.
 */
export async function listStoreFeatures(db: Database): Promise<Record<string, boolean>> {
  const rows = await db
    .select({ featureId: storeFeatures.featureId, enabled: storeFeatures.enabled })
    .from(storeFeatures)
    .orderBy(asc(storeFeatures.featureId));
  return Object.fromEntries(
    rows.map((row) => {
      const valid = storeFeatureSchema.parse(row);
      return [valid.featureId, valid.enabled];
    }),
  );
}

/**
 * Prende o apaga una función. Solo cambia `enabled` de su fila: ningún otro
 * dato se borra ni se modifica. Quien llama comprueba que el usuario es dueño
 * y que el id está en el catálogo de la app.
 */
export async function setStoreFeature(
  db: Database,
  input: StoreFeature,
  now: Date = new Date(),
): Promise<void> {
  const { featureId, enabled } = storeFeatureSchema.parse(input);
  await db
    .insert(storeFeatures)
    .values({ id: uuidv7(now.getTime()), featureId, enabled, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: storeFeatures.featureId, set: { enabled, updatedAt: now } });
}

/** Cambia el rubro. Las funciones que el dueño ya tocó no cambian. */
export async function setStoreBusinessType(
  db: Database,
  businessType: BusinessType,
  now: Date = new Date(),
): Promise<void> {
  const value = businessTypeSchema.parse(businessType);
  // Sin `returning`: con el ADR 0007 las lecturas van por una conexión de solo lectura.
  const current = await db.select({ id: storeConfiguration.id }).from(storeConfiguration).get();
  if (!current) throw new StoreConfigurationMissingError();
  await db
    .update(storeConfiguration)
    .set({ businessType: value, updatedAt: now })
    .where(eq(storeConfiguration.id, current.id));
}
