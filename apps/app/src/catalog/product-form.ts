import {
  currencyCodeSchema,
  formatMoney,
  moneyInputSchema,
  type Product,
  type ProductInput,
  productInputSchema,
  type StoreConfigurationInput,
} from "@mostrador-libre/core";
import { messages } from "@/i18n";

export interface ProductFormValues {
  name: string;
  barcode: string;
  saleUnit: string;
  price: string;
  currency: string;
}

export type ProductFormErrors = Partial<Record<keyof ProductFormValues, string>>;

export function productFormValues(
  configuration: Pick<StoreConfigurationInput, "locale" | "baseCurrency">,
  product?: Product,
): ProductFormValues {
  const catalogLocale = configuration.locale;
  const currencyText = product
    ? new Intl.NumberFormat(catalogLocale, { style: "currency", currency: product.price.currency })
        .formatToParts(0)
        .find((part) => part.type === "currency")?.value
    : undefined;
  return {
    name: product?.name ?? "",
    barcode: product?.barcode ?? "",
    saleUnit: product?.saleUnit ?? "unit",
    // El formateador de core conserva hasta el último centavo, incluso en montos grandes.
    price: product
      ? formatMoney(product.price, catalogLocale)
          .replace(currencyText ?? "", "")
          .trim()
      : "",
    currency: product?.price.currency ?? configuration.baseCurrency,
  };
}

/** Adapta el formulario a los esquemas existentes; no duplica reglas de negocio. */
export function validateProductForm(
  values: ProductFormValues,
  catalogLocale: string,
): { data: ProductInput; errors?: never } | { data?: never; errors: ProductFormErrors } {
  const t = messages.catalog.errors;
  const errors: ProductFormErrors = {};
  const currency = currencyCodeSchema.safeParse(values.currency);
  if (!currency.success) errors.currency = t.currency;
  const price = currency.success
    ? moneyInputSchema(currency.data, catalogLocale).safeParse(values.price)
    : undefined;
  if (price && !price.success) errors.price = t.price;

  const product = productInputSchema.safeParse({
    name: values.name,
    barcode: values.barcode,
    saleUnit: values.saleUnit,
    price: price?.success ? price.data : undefined,
  });
  if (!product.success) {
    for (const issue of product.error.issues) {
      const field = issue.path[0];
      if (field === "name") errors.name = t.name;
      if (field === "saleUnit") errors.saleUnit = t.saleUnit;
      if (field === "price" && currency.success) errors.price = t.price;
    }
  }
  if (Object.keys(errors).length > 0 || !product.success) return { errors };
  return { data: product.data };
}

export function filterProducts(
  products: Product[],
  search: string,
  catalogLocale: string,
): Product[] {
  const query = search.trim().toLocaleLowerCase(catalogLocale);
  return products.filter(
    (product) =>
      product.name.toLocaleLowerCase(catalogLocale).includes(query) ||
      product.barcode?.toLocaleLowerCase(catalogLocale).includes(query),
  );
}
