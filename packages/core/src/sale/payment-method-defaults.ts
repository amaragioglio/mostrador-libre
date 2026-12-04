import { z } from "zod";
import type { CurrencyCode } from "../money/currency";
import { STORE_COUNTRIES } from "../settings/store-configuration";
import type { PaymentMethod } from "./payment-method";
import {
  type CatalogPaymentMethod,
  type PaymentMethodCatalog,
  type PaymentMethodType,
  paymentMethodCatalogSchema,
} from "./payment-method-catalog";

type PaymentMethodCountry = (typeof STORE_COUNTRIES)[number];

function preset(
  id: string,
  name: string,
  type: PaymentMethodType,
  currency: CurrencyCode,
  legacyMethod: PaymentMethod,
): CatalogPaymentMethod {
  return {
    id,
    name,
    type,
    currency,
    legacyMethod,
    allowsChange: type === "cash",
    requiresReference: type === "transfer" || type === "wallet",
    active: true,
  };
}

/** Única lista por país. Los IDs son estables; no se calculan desde nombres traducidos. */
const DEFAULT_PAYMENT_METHODS = {
  AR: paymentMethodCatalogSchema.parse([
    preset("019b1b9e-2000-7000-8000-000000000001", "Efectivo", "cash", "ARS", "cash"),
    preset("019b1b9e-2000-7000-8000-000000000002", "Débito", "card", "ARS", "card"),
    preset("019b1b9e-2000-7000-8000-000000000003", "Crédito", "card", "ARS", "card"),
    preset("019b1b9e-2000-7000-8000-000000000004", "Transferencia", "transfer", "ARS", "transfer"),
    preset("019b1b9e-2000-7000-8000-000000000005", "Billetera / QR", "wallet", "ARS", "other"),
  ]),
  VE: paymentMethodCatalogSchema.parse([
    preset("019b1b9e-2000-7000-8000-000000000011", "Efectivo en bolívares", "cash", "VES", "cash"),
    preset("019b1b9e-2000-7000-8000-000000000012", "Efectivo en dólares", "cash", "USD", "cash"),
    preset("019b1b9e-2000-7000-8000-000000000013", "Débito", "card", "VES", "card"),
    preset("019b1b9e-2000-7000-8000-000000000014", "Crédito", "card", "VES", "card"),
    preset("019b1b9e-2000-7000-8000-000000000015", "Transferencia", "transfer", "VES", "transfer"),
    preset(
      "019b1b9e-2000-7000-8000-000000000016",
      "Pago móvil",
      "transfer",
      "VES",
      "mobile_payment",
    ),
    preset("019b1b9e-2000-7000-8000-000000000017", "Zelle", "transfer", "USD", "zelle"),
  ]),
} satisfies Record<PaymentMethodCountry, PaymentMethodCatalog>;

/** Inicializa un catálogo independiente. No usar para reemplazar la configuración del comercio. */
export function defaultPaymentMethods(country: PaymentMethodCountry): PaymentMethodCatalog {
  return paymentMethodCatalogSchema.parse(
    DEFAULT_PAYMENT_METHODS[z.enum(STORE_COUNTRIES).parse(country)],
  );
}
