import { z } from "zod";
import { currencyCodeSchema } from "../money/schemas";

export const STORE_COUNTRIES = ["AR", "VE"] as const;
export const STORE_LOCALES = ["es-AR", "es-VE"] as const;
/**
 * Rubro del comercio: decide qué funciones vienen prendidas (ADR 0008).
 * `general` agrupa almacén, minimarket, bodega y abasto. Sumar uno exige migración.
 */
export const BUSINESS_TYPES = ["general", "greengrocer", "butcher"] as const;
export const businessTypeSchema = z.enum(BUSINESS_TYPES);
export type BusinessType = z.infer<typeof businessTypeSchema>;

export const storeConfigurationInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    country: z.enum(STORE_COUNTRIES),
    baseCurrency: currencyCodeSchema,
    secondaryCurrency: currencyCodeSchema.nullable(),
    locale: z.enum(STORE_LOCALES),
  })
  .superRefine((value, context) => {
    if (value.secondaryCurrency === value.baseCurrency) {
      context.addIssue({
        code: "custom",
        path: ["secondaryCurrency"],
        message: "Las monedas deben ser distintas",
      });
    }
    if (value.locale !== `es-${value.country}`) {
      context.addIssue({
        code: "custom",
        path: ["locale"],
        message: "El formato regional debe corresponder al país",
      });
    }
  });

export type StoreConfigurationInput = z.infer<typeof storeConfigurationInputSchema>;
export const storeConfigurationSchema = storeConfigurationInputSchema
  .safeExtend({ id: z.uuidv7(), businessType: businessTypeSchema })
  .readonly();
export type StoreConfiguration = z.infer<typeof storeConfigurationSchema>;
