import { z } from "zod";
import type { Money } from "../money/money";
import type { QuantityUnit } from "../money/quantity";
import { moneySchema, quantityUnitSchema } from "../money/schemas";

/**
 * Producto del catálogo. El precio es por unidad de venta: por unidad, por kg
 * o por litro (`saleUnit`). Nunca se borra: se desactiva (`active: false`).
 */
export interface Product {
  readonly id: string;
  readonly name: string;
  readonly barcode: string | null;
  readonly saleUnit: QuantityUnit;
  readonly price: Money;
  readonly active: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

const productFields = {
  name: z.string().trim().min(1, "El nombre del producto no puede estar vacío"),
  // Sin código de barras: `null`, `undefined` o texto vacío (p. ej. fruta por peso).
  barcode: z
    .string()
    .trim()
    .nullish()
    .transform((value) => value || null),
  saleUnit: quantityUnitSchema,
  price: moneySchema.refine((price) => price.minor >= 0, "El precio no puede ser negativo"),
};

/** Datos para crear un producto. Ningún producto entra a la base sin pasar por aquí. */
export const productInputSchema = z.object(productFields);

/** Cambios a un producto existente: solo los campos que se envían. */
export const productChangesSchema = z.object(productFields).partial();

export type ProductInput = z.input<typeof productInputSchema>;
export type ProductChanges = z.input<typeof productChangesSchema>;
