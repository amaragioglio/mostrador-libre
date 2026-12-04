import {
  type StoreConfiguration,
  type StoreConfigurationInput,
  storeConfigurationInputSchema,
  storeConfigurationSchema,
} from "@mostrador-libre/core";
import type { Database } from "./client";
import { uuidv7 } from "./id";
import { storeConfiguration } from "./schema";

export async function getStoreConfiguration(db: Database): Promise<StoreConfiguration | undefined> {
  const row = await db.select().from(storeConfiguration).get();
  return row ? storeConfigurationSchema.parse(row) : undefined;
}

/** Solo se crea en el asistente; el índice único protege también entre ventanas. */
export async function createStoreConfiguration(
  db: Database,
  input: StoreConfigurationInput,
  now = new Date(),
): Promise<StoreConfiguration> {
  const valid = storeConfigurationInputSchema.parse(input);
  // El asistente no pregunta el rubro: arranca en `general` y se cambia en Ajustes (ADR 0008).
  const value = storeConfigurationSchema.parse({
    ...valid,
    id: uuidv7(now.getTime()),
    businessType: "general",
  });
  await db.insert(storeConfiguration).values({ ...value, createdAt: now, updatedAt: now });
  return value;
}
