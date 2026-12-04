import { formatMoney, money, type Product } from "@mostrador-libre/core";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n";
import {
  parsePercentageField,
  previewPrice,
  priceChangesFor,
  roundingOptions,
} from "./price-change-form";

const product = (minor: number, currency: "ARS" | "USD" = "ARS", name = "Producto"): Product => ({
  id: `${name}-${minor}`,
  name,
  barcode: null,
  saleUnit: "unit",
  price: money(minor, currency),
  active: true,
  createdAt: new Date("2026-12-02T12:00:00.000Z"),
  updatedAt: new Date("2026-12-02T12:00:00.000Z"),
});

describe("parsePercentageField", () => {
  it("lee un porcentaje válido en centésimas de punto", () => {
    expect(parsePercentageField("10", "es-AR")).toEqual({ data: 1000 });
    expect(parsePercentageField("-12,5", "es-AR")).toEqual({ data: -1250 });
  });

  it("devuelve el mensaje de error con texto inválido o vacío", () => {
    const error = messages.priceChanges.errors.percentage;
    expect(parsePercentageField("", "es-AR")).toEqual({ error });
    expect(parsePercentageField("abc", "es-AR")).toEqual({ error });
  });
});

describe("roundingOptions", () => {
  it("ofrece sin redondeo primero y múltiplos en la moneda base", () => {
    const options = roundingOptions("ARS", "es-AR");
    expect(options[0]).toMatchObject({ value: { mode: "none" } });
    expect(options[1]).toMatchObject({ value: { mode: "multiple", minor: 1000 } });
    expect(options[5]).toMatchObject({ value: { mode: "multiple", minor: 100000 } });
    expect(options).toHaveLength(6);
  });

  it("una moneda sin decimales expresa los múltiplos sin centavos", () => {
    const options = roundingOptions("CLP", "es-CL");
    expect(options[1]).toMatchObject({ value: { mode: "multiple", minor: 10 } });
  });
});

describe("priceChangesFor", () => {
  it("calcula el precio nuevo de cada producto", () => {
    const result = priceChangesFor([product(1000)], 1000, { mode: "none" });
    expect(result).toMatchObject({ changes: [{ to: money(1100, "ARS") }] });
  });

  it("traduce el desborde a un mensaje de la pantalla", () => {
    const result = priceChangesFor([product(Number.MAX_SAFE_INTEGER, "ARS", "Caro")], 100, {
      mode: "none",
    });
    expect(result).toEqual({ error: messages.priceChanges.errors.overflow });
  });

  it("traduce el precio negativo a un mensaje de la pantalla", () => {
    const result = priceChangesFor([product(1000)], -15000, { mode: "none" });
    expect(result).toEqual({ error: messages.priceChanges.errors.negativePrice });
  });

  it("un producto con precio 0 no frena el lote y la vista previa dice sin cambio", () => {
    const result = priceChangesFor([product(0, "ARS", "Variable"), product(1000)], 1000, {
      mode: "none",
    });
    if (!("changes" in result)) throw new Error("debía calcular los cambios");
    const [variable, other] = result.changes;
    if (!variable || !other) throw new Error("faltan filas");
    expect(previewPrice(variable, "es-AR")).toBe(
      `${formatMoney(money(0, "ARS"), "es-AR")} · ${messages.priceChanges.unchanged}`,
    );
    expect(previewPrice(other, "es-AR")).toBe(
      `${formatMoney(money(1000, "ARS"), "es-AR")} → ${formatMoney(money(1100, "ARS"), "es-AR")}`,
    );
  });

  it("traduce el precio en cero a un mensaje de la pantalla", () => {
    const result = priceChangesFor([product(400)], -1000, { mode: "multiple", minor: 1000 });
    expect(result).toEqual({ error: messages.priceChanges.errors.zeroPrice });
  });
});
