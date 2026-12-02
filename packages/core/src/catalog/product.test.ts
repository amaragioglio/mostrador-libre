import { describe, expect, it } from "vitest";
import { money } from "../money/money";
import { productChangesSchema, productInputSchema } from "./product";

const valid = {
  name: "  Tomate perita ",
  barcode: null,
  saleUnit: "kg",
  price: { minor: 399, currency: "USD" },
} as const;

describe("productInputSchema", () => {
  it("acepta un producto válido y limpia los espacios del nombre", () => {
    expect(productInputSchema.parse(valid)).toEqual({
      name: "Tomate perita",
      barcode: null,
      saleUnit: "kg",
      price: money(399, "USD"),
    });
  });

  it.each([undefined, null, "", "   "])("sin código de barras (%j) queda en null", (barcode) => {
    expect(productInputSchema.parse({ ...valid, barcode }).barcode).toBeNull();
  });

  it("conserva el código de barras sin espacios al borde", () => {
    expect(productInputSchema.parse({ ...valid, barcode: " 7790001 " }).barcode).toBe("7790001");
  });

  it("rechaza un nombre vacío", () => {
    expect(() => productInputSchema.parse({ ...valid, name: "   " })).toThrow(/nombre/);
  });

  it("rechaza una unidad de venta desconocida", () => {
    expect(() => productInputSchema.parse({ ...valid, saleUnit: "caja" })).toThrow();
  });

  it("rechaza precios negativos, con decimales o de texto", () => {
    for (const minor of [-1, 12.5, "abc"]) {
      expect(() =>
        productInputSchema.parse({ ...valid, price: { minor, currency: "USD" } }),
      ).toThrow();
    }
  });

  it("rechaza una moneda no soportada", () => {
    expect(() =>
      productInputSchema.parse({ ...valid, price: { minor: 100, currency: "XYZ" } }),
    ).toThrow();
  });

  it("acepta precio cero", () => {
    expect(
      productInputSchema.parse({ ...valid, price: { minor: 0, currency: "VES" } }).price,
    ).toEqual(money(0, "VES"));
  });
});

describe("productChangesSchema", () => {
  it("acepta cambios parciales y valida lo que llega", () => {
    expect(productChangesSchema.parse({ name: " Papa " })).toEqual({ name: "Papa" });
    expect(() => productChangesSchema.parse({ name: "" })).toThrow();
  });
});
