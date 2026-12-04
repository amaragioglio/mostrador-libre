import { type Product, wholeQuantity } from "@mostrador-libre/core";
import { filterProducts } from "../catalog/product-form";

/** Conserva ceros del código y valida el multiplicador con las cantidades de core. */
export function parseSaleSearch(input: string) {
  const parts = input.trim().split("*");
  const query = (parts.length === 2 ? parts[1] : parts[0])?.trim() ?? "";
  const countText = parts.length === 2 ? (parts[0]?.trim() ?? "") : "1";
  if (parts.length > 2 || !/^\d+$/.test(countText) || !query) return undefined;
  try {
    const quantity = wholeQuantity(Number(countText), "unit");
    return quantity.milli > 0 ? { query, quantity } : undefined;
  } catch {
    return undefined;
  }
}

export function saleMatches(products: Product[], input: string, locale: string) {
  const query = input.includes("*") ? (input.split("*")[1] ?? "") : input;
  return filterProducts(products, query, locale).filter((product) => product.active);
}

/** Enter prefiere el código exacto; nombres ambiguos requieren elegir un resultado. */
export function resolveSaleProduct(products: Product[], query: string, locale: string) {
  const matches = saleMatches(products, query, locale);
  return (
    matches.find((product) => product.barcode === query) ??
    (matches.length === 1 ? matches[0] : undefined)
  );
}
