import { z } from "zod";

/** Clave de configuración: texto sin espacios al borde, p. ej. `"country"`. */
export const settingKeySchema = z
  .string()
  .trim()
  .min(1, "La clave de configuración no puede estar vacía");

/** Una configuración se guarda como texto; quien la usa decide su formato. */
export const settingSchema = z.object({
  key: settingKeySchema,
  value: z.string(),
});

export type SettingInput = z.input<typeof settingSchema>;
