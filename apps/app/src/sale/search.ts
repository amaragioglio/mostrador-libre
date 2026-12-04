import {
  isScaleBarcode,
  type Product,
  parseScaleBarcode,
  type ScaleBarcode,
  type ScaleBarcodeFormat,
  wholeQuantity,
} from "@mostrador-libre/core";
import { filterProducts } from "../catalog/product-form";

// TODO #56: reemplazar por la configuración de balanza de cada comercio
// (posición y largo del PLU, y si la medida es peso o importe).
export const DEFAULT_SCALE_BARCODE_FORMAT: ScaleBarcodeFormat = {
  pluStart: 2,
  pluLength: 5,
  measure: "weight",
};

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

/** Producto activo cuyo código de barras es el PLU de la balanza. */
export function findProductByPlu(products: Product[], plu: string) {
  return products.find((product) => product.active && product.barcode === plu);
}

export type ScaleSaleResult =
  | { status: "ok"; product: Product; scale: ScaleBarcode }
  | { status: "invalid" }
  | { status: "missing"; plu: string }
  | { status: "not-scale" };

/**
 * Resuelve una etiqueta de balanza contra el catálogo: devuelve el producto por
 * su PLU cuando la etiqueta es válida, o indica si está mal formada, si el PLU
 * no existe o si directamente no es una etiqueta de balanza.
 */
export function resolveScaleSale(
  products: Product[],
  input: string,
  format: ScaleBarcodeFormat = DEFAULT_SCALE_BARCODE_FORMAT,
): ScaleSaleResult {
  const scale = parseScaleBarcode(input.trim(), format);
  if (scale) {
    const product = findProductByPlu(products, scale.plu);
    return product ? { status: "ok", product, scale } : { status: "missing", plu: scale.plu };
  }
  if (isScaleBarcode(input.trim())) return { status: "invalid" };
  return { status: "not-scale" };
}
