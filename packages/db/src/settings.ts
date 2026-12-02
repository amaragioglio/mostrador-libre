import { type SettingInput, settingKeySchema, settingSchema } from "@mostrador-libre/core";
import { eq } from "drizzle-orm";
import type { Database } from "./client";
import { uuidv7 } from "./id";
import { settings } from "./schema";

/** Valor guardado para `key`, o `undefined` si nunca se configuró. */
export async function getSetting(db: Database, key: string): Promise<string | undefined> {
  const row = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, settingKeySchema.parse(key)))
    .get();
  return row?.value;
}

/** Guarda o reemplaza una configuración. Valida con `settingSchema`. */
export async function setSetting(
  db: Database,
  input: SettingInput,
  now: Date = new Date(),
): Promise<void> {
  const { key, value } = settingSchema.parse(input);
  await db
    .insert(settings)
    .values({ id: uuidv7(now.getTime()), key, value, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: now } });
}
