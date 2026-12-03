import { z } from "zod";

/** Largo máximo del motivo de una anulación: alcanza para una frase, no para un texto. */
export const VOID_REASON_MAX_LENGTH = 200;

/**
 * Motivo para anular una venta (regla 6 de AGENTS.md: una venta no se borra,
 * se anula diciendo quién y por qué). Sin motivo no hay anulación.
 */
export const voidReasonSchema = z
  .string()
  .trim()
  .min(1, "Anular una venta exige un motivo")
  .max(VOID_REASON_MAX_LENGTH, `El motivo no puede pasar de ${VOID_REASON_MAX_LENGTH} caracteres`);
