import { z } from "zod";
import { currencyCodeSchema } from "../money/schemas";
import { type PaymentMethod, paymentMethodSchema } from "./payment-method";

export const PAYMENT_METHOD_TYPES = ["cash", "card", "transfer", "wallet", "other"] as const;
export const paymentMethodTypeSchema = z.enum(PAYMENT_METHOD_TYPES);
export type PaymentMethodType = z.infer<typeof paymentMethodTypeSchema>;

const LEGACY_METHOD_TYPES = {
  cash: "cash",
  card: "card",
  transfer: "transfer",
  mobile_payment: "transfer",
  zelle: "transfer",
  other: "other",
} as const satisfies Record<PaymentMethod, PaymentMethodType>;

/** El llamador aporta el UUID v7; core no genera IDs ni consulta el reloj. */
export const customPaymentMethodInputSchema = z
  .object({
    id: z.uuidv7(),
    name: z.string().trim().min(1).max(120),
    type: paymentMethodTypeSchema,
    currency: currencyCodeSchema,
    allowsChange: z.boolean(),
    requiresReference: z.boolean(),
  })
  // closeSale solo permite devolver efectivo; un medio en efectivo puede no admitir vuelto.
  .refine((value) => !value.allowsChange || value.type === "cash", {
    path: ["allowsChange"],
    message: "Solo los medios en efectivo admiten vuelto",
  });
export type CustomPaymentMethodInput = z.input<typeof customPaymentMethodInputSchema>;

/** Datos que acompañan al pago: no dependen del catálogo actual ni de su estado activo. */
export const paymentMethodSnapshotSchema = customPaymentMethodInputSchema
  .safeExtend({ legacyMethod: paymentMethodSchema })
  .superRefine((value, ctx) => {
    const expectedType = LEGACY_METHOD_TYPES[value.legacyMethod];
    if (
      value.type !== expectedType &&
      !(value.type === "wallet" && value.legacyMethod === "other")
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["legacyMethod"],
        message: "La clasificación del pago debe corresponder al tipo del medio",
      });
    }
  });

export type PaymentMethodSnapshot = Readonly<z.infer<typeof paymentMethodSnapshotSchema>>;
export const catalogPaymentMethodSchema = paymentMethodSnapshotSchema
  .safeExtend({ active: z.boolean() })
  .readonly();
export type CatalogPaymentMethod = z.infer<typeof catalogPaymentMethodSchema>;

export const paymentMethodCatalogSchema = z
  .array(catalogPaymentMethodSchema)
  .superRefine((methods, ctx) => {
    const ids = new Set<string>();
    methods.forEach((method, index) => {
      if (ids.has(method.id)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "id"],
          message: "El identificador del medio de pago ya existe",
        });
      }
      ids.add(method.id);
    });
  })
  .readonly();
export type PaymentMethodCatalog = z.infer<typeof paymentMethodCatalogSchema>;

/** Agrega un medio activo sin modificar el catálogo recibido. No reemplaza IDs existentes. */
export function addPaymentMethod(
  catalog: PaymentMethodCatalog,
  input: CustomPaymentMethodInput,
): PaymentMethodCatalog {
  const parsed = customPaymentMethodInputSchema.parse(input);
  const legacyMethod = parsed.type === "wallet" ? "other" : parsed.type;
  return paymentMethodCatalogSchema.parse([...catalog, { ...parsed, legacyMethod, active: true }]);
}

function setPaymentMethodActive(
  catalog: PaymentMethodCatalog,
  id: string,
  active: boolean,
): PaymentMethodCatalog {
  const parsed = paymentMethodCatalogSchema.parse(catalog);
  const methodId = z.uuidv7().parse(id);
  const target = parsed.find((method) => method.id === methodId);
  if (!target) throw new Error("El medio de pago no existe en el catálogo");
  return paymentMethodCatalogSchema.parse(
    parsed.map((method) => (method.id === methodId ? { ...method, active } : method)),
  );
}

export function activatePaymentMethod(
  catalog: PaymentMethodCatalog,
  id: string,
): PaymentMethodCatalog {
  return setPaymentMethodActive(catalog, id, true);
}

/** Desactiva sin borrar: la búsqueda histórica sigue encontrando el mismo medio. */
export function deactivatePaymentMethod(
  catalog: PaymentMethodCatalog,
  id: string,
): PaymentMethodCatalog {
  return setPaymentMethodActive(catalog, id, false);
}

/** Incluye los desactivados, para resolver referencias de ventas anteriores. */
export function findPaymentMethod(
  catalog: PaymentMethodCatalog,
  id: string,
): CatalogPaymentMethod | undefined {
  const methodId = z.uuidv7().parse(id);
  return paymentMethodCatalogSchema.parse(catalog).find((method) => method.id === methodId);
}

/** Lista para ofrecer en cobros nuevos; no sirve para resolver ventas históricas. */
export function activePaymentMethods(catalog: PaymentMethodCatalog): PaymentMethodCatalog {
  return Object.freeze(paymentMethodCatalogSchema.parse(catalog).filter((method) => method.active));
}
