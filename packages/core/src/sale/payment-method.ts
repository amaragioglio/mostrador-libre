import { z } from "zod";

/** Clasificación histórica de pagos: conservar sus valores para ventas y consumidores existentes. */
export const PAYMENT_METHODS = [
  "cash",
  "mobile_payment",
  "transfer",
  "card",
  "zelle",
  "other",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);
