import { describe, expect, it } from "vitest";
import { money } from "../money/money";
import { computePriceChanges, PERCENT_SCALE, parsePercentage } from "./price-change";
import type { Product } from "./product";

const product = (minor: number, currency: "ARS" | "USD", name = "Producto"): Product => ({
  id: `${name}-${minor}`,
  name,
  barcode: null,
  saleUnit: "unit",
  price: money(minor, currency),
  active: true,
  createdAt: new Date("2026-12-02T12:00:00.000Z"),
  updatedAt: new Date("2026-12-02T12:00:00.000Z"),
});

describe("computePriceChanges", () => {
  it("0 % deja el precio igual", () => {
    expect(computePriceChanges([product(1250, "ARS")], 0, { mode: "none" })).toMatchObject([
      { productId: "Producto-1250", from: money(1250, "ARS"), to: money(1250, "ARS") },
    ]);
  });

  it("un porcentaje positivo sube el precio", () => {
    expect(computePriceChanges([product(1000, "ARS")], 1000, { mode: "none" })).toMatchObject([
      { to: money(1100, "ARS") },
    ]);
  });

  it("un porcentaje negativo baja el precio (descuento)", () => {
    expect(computePriceChanges([product(1000, "ARS")], -1000, { mode: "none" })).toMatchObject([
      { to: money(900, "ARS") },
    ]);
  });

  it("conserva la moneda de cada producto", () => {
    expect(
      computePriceChanges([product(1000, "ARS", "Arroz"), product(2000, "USD", "Café")], 1000, {
        mode: "none",
      }),
    ).toMatchObject([{ to: money(1100, "ARS") }, { to: money(2200, "USD") }]);
  });

  it("redondea la mitad alejándose de cero (5 centavos +10 % → 6)", () => {
    expect(computePriceChanges([product(5, "ARS")], 1000, { mode: "none" })).toMatchObject([
      { to: money(6, "ARS") },
    ]);
  });

  it("redondea a un múltiplo en centavos (1000 = $10)", () => {
    expect(
      computePriceChanges([product(1234, "ARS")], 1000, { mode: "multiple", minor: 1000 }),
    ).toMatchObject([{ to: money(1000, "ARS") }]);
  });

  it("redondea a $1 (múltiplo 100)", () => {
    expect(
      computePriceChanges([product(1234, "ARS")], 1000, { mode: "multiple", minor: 100 }),
    ).toMatchObject([{ to: money(1400, "ARS") }]);
  });

  it("desborda cuando el precio nuevo supera un entero seguro", () => {
    const big = product(Number.MAX_SAFE_INTEGER, "ARS", "Caro");
    expect(() => computePriceChanges([big], 100, { mode: "none" })).toThrow(
      expect.objectContaining({ code: "UNSAFE_INTEGER" }),
    );
  });

  it("rechaza un descuento que deja el precio negativo", () => {
    expect(() => computePriceChanges([product(1000, "ARS")], -15000, { mode: "none" })).toThrow(
      expect.objectContaining({ code: "INVALID_AMOUNT" }),
    );
  });

  it("rechaza un descuento de 100 % que deja el precio en cero", () => {
    expect(() => computePriceChanges([product(1000, "ARS")], -10000, { mode: "none" })).toThrow(
      expect.objectContaining({ code: "ZERO_PRICE" }),
    );
  });

  it("rechaza un redondeo a múltiplo que deja el precio en cero", () => {
    expect(() =>
      computePriceChanges([product(400, "ARS")], 1000, { mode: "multiple", minor: 1000 }),
    ).toThrow(expect.objectContaining({ code: "ZERO_PRICE" }));
  });

  it("rechaza un múltiplo de redondeo no positivo", () => {
    expect(() =>
      computePriceChanges([product(1000, "ARS")], 0, { mode: "multiple", minor: 0 }),
    ).toThrow(expect.objectContaining({ code: "INVALID_AMOUNT" }));
  });

  it("rechaza un porcentaje que no es entero", () => {
    expect(() => computePriceChanges([product(1000, "ARS")], 10.5, { mode: "none" })).toThrow(
      expect.objectContaining({ code: "UNSAFE_INTEGER" }),
    );
  });

  it("devuelve una lista vacía sin productos", () => {
    expect(computePriceChanges([], 1000, { mode: "none" })).toEqual([]);
  });
});

describe("parsePercentage", () => {
  it.each([
    ["10", 1000],
    ["12,5", 1250],
    ["-10", -1000],
    ["0", 0],
    ["10,00", 1000],
  ] as const)("lee %j en es-AR como %s centésimas", (input, expected) => {
    expect(parsePercentage(input, "es-AR")).toBe(expected);
  });

  it("el 1 % son 100 centésimas (PERCENT_SCALE = 2)", () => {
    expect(PERCENT_SCALE).toBe(2);
    expect(parsePercentage("1", "es-AR")).toBe(100);
  });

  it("rechaza texto que no es un porcentaje", () => {
    expect(() => parsePercentage("abc", "es-AR")).toThrow(
      expect.objectContaining({ code: "INVALID_AMOUNT" }),
    );
  });

  it("rechaza más de 2 decimales de porcentaje", () => {
    expect(() => parsePercentage("12,345", "es-AR")).toThrow(
      expect.objectContaining({ code: "TOO_MANY_DECIMALS" }),
    );
  });
});
