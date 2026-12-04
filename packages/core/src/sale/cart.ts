import { z } from "zod";
import type { Product } from "../catalog/product";
import type { CurrencyCode } from "../money/currency";
import { MoneyError } from "../money/errors";
import { type Money, multiplyByQuantity, sum } from "../money/money";
import type { Quantity } from "../money/quantity";
import { currencyCodeSchema, moneySchema, quantitySchema } from "../money/schemas";
import { SaleError } from "./errors";

/**
 * Una línea del carrito: un producto, cuánto se lleva y a qué precio.
 *
 * El precio unitario se **congela** al agregar la línea: si después cambia el
 * precio en el catálogo, esta venta no cambia. El nombre también se copia para
 * que el ticket diga lo que se vendió aunque luego se renombre el producto.
 */
export interface CartLine {
  /** Lo genera quien llama (UUID v7); `core` no inventa IDs. */
  readonly id: string;
  readonly productId: string;
  readonly productName: string;
  /** Su unidad es la unidad de venta del producto (unidad, kg o litro). */
  readonly quantity: Quantity;
  /** Precio por unidad de venta, congelado al agregar la línea. */
  readonly unitPrice: Money;
  /**
   * Total fijo de la línea, en lugar de `precio × cantidad`. Lo usan las
   * etiquetas de balanza con importe, que fijan el total exacto del artículo
   * aunque el peso se derive del precio por kg.
   */
  readonly fixedTotal?: Money;
}

/** Carrito en la moneda de la venta. Inmutable: cada cambio devuelve uno nuevo. */
export interface Cart {
  readonly currency: CurrencyCode;
  readonly lines: readonly CartLine[];
}

export interface AddLineInput {
  readonly id: string;
  readonly product: Pick<Product, "id" | "name" | "saleUnit" | "price">;
  readonly quantity: Quantity;
  /**
   * Total fijo de la línea, en lugar de `precio × cantidad`. El precio unitario
   * sigue siendo el del catálogo. Lo usan las etiquetas de balanza con importe.
   */
  readonly fixedTotal?: Money;
}

function freezeCart(currency: CurrencyCode, lines: readonly CartLine[]): Cart {
  return Object.freeze({ currency, lines: Object.freeze([...lines]) });
}

function assertValidQuantity(qty: Quantity): void {
  if (qty.milli <= 0) {
    throw new SaleError("INVALID_QUANTITY", "La cantidad de una línea debe ser mayor que cero");
  }
}

function assertLineFitsCart(cart: Cart, line: CartLine): void {
  if (line.id.trim() === "") {
    throw new SaleError("INVALID_LINE_ID", "La línea necesita un id");
  }
  if (line.unitPrice.currency !== cart.currency) {
    throw new MoneyError(
      "CURRENCY_MISMATCH",
      `El precio está en ${line.unitPrice.currency} y la venta en ${cart.currency}`,
    );
  }
  if (line.unitPrice.minor < 0) {
    throw new SaleError("INVALID_PRICE", "El precio unitario no puede ser negativo");
  }
  if (line.fixedTotal) {
    if (line.fixedTotal.currency !== cart.currency) {
      throw new MoneyError(
        "CURRENCY_MISMATCH",
        `El total fijo está en ${line.fixedTotal.currency} y la venta en ${cart.currency}`,
      );
    }
    if (line.fixedTotal.minor < 0) {
      throw new SaleError("INVALID_PRICE", "El total fijo de una línea no puede ser negativo");
    }
  }
  assertValidQuantity(line.quantity);
  if (cart.lines.some((existing) => existing.id === line.id)) {
    throw new SaleError("DUPLICATE_LINE", `Ya hay una línea con id "${line.id}"`);
  }
}

function findLineIndex(cart: Cart, lineId: string): number {
  const index = cart.lines.findIndex((line) => line.id === lineId);
  if (index === -1) {
    throw new SaleError("LINE_NOT_FOUND", `No hay una línea con id "${lineId}"`);
  }
  return index;
}

export function emptyCart(currency: CurrencyCode): Cart {
  return freezeCart(currencyCodeSchema.parse(currency), []);
}

/**
 * Agrega una línea nueva congelando el precio actual del producto.
 * Escanear dos veces el mismo producto (o pesar dos bolsas de tomate) agrega
 * dos líneas: no se juntan solas.
 */
export function addLine(cart: Cart, input: AddLineInput): Cart {
  if (input.quantity.unit !== input.product.saleUnit) {
    throw new MoneyError(
      "UNIT_MISMATCH",
      `"${input.product.name}" se vende por ${input.product.saleUnit}, no por ${input.quantity.unit}`,
    );
  }
  const line: CartLine = Object.freeze({
    id: input.id,
    productId: input.product.id,
    productName: input.product.name,
    // Copias congeladas: si quien llama cambia sus objetos después, la línea no cambia.
    quantity: Object.freeze({ ...input.quantity }),
    unitPrice: Object.freeze({ ...input.product.price }),
    ...(input.fixedTotal ? { fixedTotal: Object.freeze({ ...input.fixedTotal }) } : {}),
  });
  assertLineFitsCart(cart, line);
  return freezeCart(cart.currency, [...cart.lines, line]);
}

export function removeLine(cart: Cart, lineId: string): Cart {
  const index = findLineIndex(cart, lineId);
  return freezeCart(
    cart.currency,
    cart.lines.filter((_, i) => i !== index),
  );
}

/** Cambia la cantidad de una línea. El precio congelado no cambia. */
export function changeLineQuantity(cart: Cart, lineId: string, qty: Quantity): Cart {
  const index = findLineIndex(cart, lineId);
  const current = cart.lines[index] as CartLine;
  // El total fijo es el de la etiqueta: con otra cantidad ya no correspondería.
  // Para llevar dos etiquetas iguales se escanean dos veces.
  if (current.fixedTotal) {
    throw new SaleError(
      "FIXED_TOTAL_LINE",
      `La línea ${lineId} tiene un total fijo de etiqueta: su cantidad no se cambia`,
    );
  }
  if (qty.unit !== current.quantity.unit) {
    throw new MoneyError(
      "UNIT_MISMATCH",
      `La línea se vende por ${current.quantity.unit}, no por ${qty.unit}`,
    );
  }
  assertValidQuantity(qty);
  const updated: CartLine = Object.freeze({ ...current, quantity: Object.freeze({ ...qty }) });
  return freezeCart(
    cart.currency,
    cart.lines.map((line, i) => (i === index ? updated : line)),
  );
}

/**
 * Importe de una línea: precio unitario × cantidad, **redondeado por línea**
 * al centavo (mitad alejándose de cero, como `multiplyByQuantity`).
 * Así el ticket muestra cada importe y la suma de lo impreso es el total.
 */
export function lineTotal(line: CartLine): Money {
  return line.fixedTotal ?? multiplyByQuantity(line.unitPrice, line.quantity);
}

/** Total = suma de los importes ya redondeados de cada línea. */
export function cartTotal(cart: Cart): Money {
  return sum(cart.lines.map(lineTotal), cart.currency);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Valor inválido";
}

/** Línea guardada (por ejemplo, un carrito en pausa leído de la base). */
export const cartLineSchema = z.object({
  id: z.string().trim().min(1, "La línea necesita un id"),
  productId: z.string().trim().min(1, "La línea necesita un producto"),
  productName: z.string().trim().min(1, "La línea necesita el nombre del producto"),
  quantity: quantitySchema,
  unitPrice: moneySchema,
  fixedTotal: moneySchema.optional(),
});

/** Carrito guardado: valida cada línea y que todas encajen con la moneda. */
export const cartSchema = z
  .object({ currency: currencyCodeSchema, lines: z.array(cartLineSchema) })
  .transform((value, ctx) => {
    try {
      return value.lines.reduce<Cart>((cart, line) => {
        const frozen: CartLine = Object.freeze({
          id: line.id,
          productId: line.productId,
          productName: line.productName,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          ...(line.fixedTotal ? { fixedTotal: line.fixedTotal } : {}),
        });
        assertLineFitsCart(cart, frozen);
        return freezeCart(cart.currency, [...cart.lines, frozen]);
      }, emptyCart(value.currency));
    } catch (error) {
      ctx.addIssue({ code: "custom", message: messageOf(error) });
      return z.NEVER;
    }
  });

export type CartInput = z.input<typeof cartSchema>;
