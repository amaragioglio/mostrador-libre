import type { Product } from "../catalog/product";
import { amountToMilli, money } from "../money/money";
import { quantity, wholeQuantity } from "../money/quantity";
import type { ScaleBarcode } from "../scale-barcode/scale-barcode";
import { addLine, type Cart } from "./cart";
import { SaleError } from "./errors";

export interface AddScaleLineInput {
  readonly id: string;
  readonly product: Pick<Product, "id" | "name" | "saleUnit" | "price">;
  readonly scale: ScaleBarcode;
}

/**
 * Agrega una línea desde una etiqueta de balanza.
 *
 * - Peso: solo sirve para productos que se venden por kg. Para un producto por
 *   unidad (o por litro) no se puede pesar la etiqueta y se rechaza.
 * - Importe: para un producto por kg se deriva el peso (`importe ÷ precio por
 *   kg`, redondeado a la milésima) y se fija el total exacto de la etiqueta.
 *   Para los demás productos se agrega una unidad con ese total.
 */
export function addScaleLine(cart: Cart, input: AddScaleLineInput): Cart {
  const { id, product, scale } = input;

  if (scale.kind === "weight") {
    if (product.saleUnit !== "kg") {
      throw new SaleError(
        "SCALE_WEIGHT_UNIT_MISMATCH",
        `"${product.name}" se vende por ${product.saleUnit}; una etiqueta de peso solo sirve para productos por kg`,
      );
    }
    return addLine(cart, { id, product, quantity: scale.weight });
  }

  const total = money(scale.amountMinor, product.price.currency);
  if (product.saleUnit === "kg") {
    if (product.price.minor <= 0) {
      throw new SaleError(
        "SCALE_AMOUNT_NO_PRICE",
        `"${product.name}" no tiene precio por kg; no se puede calcular el peso de una etiqueta con importe`,
      );
    }
    const weight = quantity(amountToMilli(total, product.price), "kg");
    return addLine(cart, { id, product, quantity: weight, fixedTotal: total });
  }

  return addLine(cart, {
    id,
    product,
    quantity: wholeQuantity(1, product.saleUnit),
    fixedTotal: total,
  });
}
