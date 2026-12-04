import { describe, expect, it } from "vitest";
import { money } from "../money/money";
import { quantity, wholeQuantity } from "../money/quantity";
import type { ScaleBarcode } from "../scale-barcode/scale-barcode";
import { cartTotal, changeLineQuantity, emptyCart, lineTotal } from "./cart";
import { addScaleLine } from "./scale-line";

const tomatoes = {
  id: "p-tomato",
  name: "Tomate perita",
  saleUnit: "kg",
  price: money(3680, "ARS"), // $3.680 por kg
} as const;
const soda = {
  id: "p-soda",
  name: "Gaseosa 2 L",
  saleUnit: "unit",
  price: money(250, "ARS"),
} as const;

const amount: ScaleBarcode = { kind: "amount", plu: "00123", amountMinor: 1251 };
const weight: ScaleBarcode = { kind: "weight", plu: "00123", weight: quantity(340, "kg") };

describe("línea de balanza en el carrito", () => {
  it("deriva el peso de una etiqueta con importe y fija el total", () => {
    const cart = addScaleLine(emptyCart("ARS"), { id: "l1", product: tomatoes, scale: amount });
    // 1.251 ÷ 3.680/kg = 0,340 kg (redondeado a la milésima)
    expect(cart.lines[0]?.quantity).toEqual(quantity(340, "kg"));
    expect(cart.lines[0]?.unitPrice).toEqual(money(3680, "ARS"));
    expect(cart.lines[0] && lineTotal(cart.lines[0])).toEqual(money(1251, "ARS"));
    expect(cartTotal(cart)).toEqual(money(1251, "ARS"));
  });

  it("no deja cambiar el peso de una etiqueta con importe (FIXED_TOTAL_LINE)", () => {
    const cart = addScaleLine(emptyCart("ARS"), { id: "l1", product: tomatoes, scale: amount });
    // 0,340 kg cambiado a 1 kg seguiría cobrando $1.251.
    expect(() => changeLineQuantity(cart, "l1", quantity(1000, "kg"))).toThrow(
      expect.objectContaining({ code: "FIXED_TOTAL_LINE" }),
    );
  });

  it("una etiqueta de peso no fija el total: su cantidad sí se cambia", () => {
    const cart = addScaleLine(emptyCart("ARS"), { id: "l1", product: tomatoes, scale: weight });
    const after = changeLineQuantity(cart, "l1", quantity(1000, "kg"));
    expect(cartTotal(after)).toEqual(money(3680, "ARS"));
  });

  it("rechaza una etiqueta con importe cuando el precio por kg es cero", () => {
    const free = { ...tomatoes, price: money(0, "ARS") };
    expect(() =>
      addScaleLine(emptyCart("ARS"), { id: "l1", product: free, scale: amount }),
    ).toThrow(expect.objectContaining({ code: "SCALE_AMOUNT_NO_PRICE" }));
  });

  it("agrega el peso de una etiqueta de peso a un producto por kg", () => {
    const cart = addScaleLine(emptyCart("ARS"), { id: "l1", product: tomatoes, scale: weight });
    expect(cart.lines[0]?.quantity).toEqual(quantity(340, "kg"));
    expect(cartTotal(cart)).toEqual(money(1251, "ARS")); // 3.680 × 0,340 = 1.251,2 → 1.251
  });

  it("rechaza una etiqueta de peso sobre un producto por unidad", () => {
    expect(() =>
      addScaleLine(emptyCart("ARS"), { id: "l1", product: soda, scale: weight }),
    ).toThrow(expect.objectContaining({ code: "SCALE_WEIGHT_UNIT_MISMATCH" }));
  });

  it("una etiqueta con importe sobre un producto por unidad agrega una unidad", () => {
    const cart = addScaleLine(emptyCart("ARS"), { id: "l1", product: soda, scale: amount });
    expect(cart.lines[0]?.quantity).toEqual(wholeQuantity(1, "unit"));
    expect(cart.lines[0] && lineTotal(cart.lines[0])).toEqual(money(1251, "ARS"));
    expect(cartTotal(cart)).toEqual(money(1251, "ARS"));
  });
});
