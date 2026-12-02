import { describe, expect, it } from "vitest";
import {
  addQuantities,
  compareQuantities,
  isNegativeQuantity,
  isZeroQuantity,
  quantity,
  subtractQuantities,
  wholeQuantity,
} from "./quantity";

describe("quantity", () => {
  it("guarda milésimas: 0,750 kg = 750", () => {
    expect(quantity(750, "kg")).toEqual({ milli: 750, unit: "kg" });
  });

  it("wholeQuantity convierte unidades enteras", () => {
    expect(wholeQuantity(3, "unit")).toEqual(quantity(3000, "unit"));
  });

  it("rechaza decimales en milésimas", () => {
    expect(() => quantity(0.5, "kg")).toThrow(expect.objectContaining({ code: "UNSAFE_INTEGER" }));
  });

  it("rechaza unidades desconocidas", () => {
    // @ts-expect-error: la prueba fuerza una unidad inválida
    expect(() => quantity(1, "caja")).toThrow(expect.objectContaining({ code: "UNIT_MISMATCH" }));
  });

  it("suma y resta en la misma unidad", () => {
    expect(addQuantities(quantity(750, "kg"), quantity(250, "kg"))).toEqual(quantity(1000, "kg"));
    expect(subtractQuantities(quantity(750, "kg"), quantity(1000, "kg"))).toEqual(
      quantity(-250, "kg"),
    );
  });

  it("no mezcla kilos con unidades", () => {
    expect(() => addQuantities(quantity(1, "kg"), quantity(1, "unit"))).toThrow(
      expect.objectContaining({ code: "UNIT_MISMATCH" }),
    );
  });

  it("compara y consulta el signo", () => {
    expect(compareQuantities(quantity(1, "l"), quantity(2, "l"))).toBe(-1);
    expect(isZeroQuantity(quantity(0, "l"))).toBe(true);
    expect(isNegativeQuantity(quantity(-1, "l"))).toBe(true);
  });
});
