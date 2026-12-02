import { describe, expect, it } from "vitest";
import {
  add,
  compare,
  equals,
  isNegative,
  isPositive,
  isZero,
  money,
  multiplyByQuantity,
  negate,
  subtract,
  sum,
  zero,
} from "./money";
import { quantity, wholeQuantity } from "./quantity";

describe("money", () => {
  it("guarda el monto como entero en centavos", () => {
    expect(money(1250, "USD")).toEqual({ minor: 1250, currency: "USD" });
  });

  it("es inmutable", () => {
    expect(Object.isFrozen(money(1, "USD"))).toBe(true);
  });

  it.each([12.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    "rechaza %s",
    (minor) => {
      expect(() => money(minor, "USD")).toThrow(
        expect.objectContaining({ code: "UNSAFE_INTEGER" }),
      );
    },
  );

  it("rechaza monedas no soportadas", () => {
    // @ts-expect-error: la prueba fuerza un código inválido
    expect(() => money(1, "XXX")).toThrow(
      expect.objectContaining({ code: "UNSUPPORTED_CURRENCY" }),
    );
  });
});

describe("operaciones", () => {
  it("suma y resta en la misma moneda", () => {
    expect(add(money(1050, "USD"), money(250, "USD"))).toEqual(money(1300, "USD"));
    expect(subtract(money(1050, "USD"), money(1100, "USD"))).toEqual(money(-50, "USD"));
  });

  it("nunca mezcla monedas sin una tasa", () => {
    expect(() => add(money(100, "USD"), money(100, "VES"))).toThrow(
      expect.objectContaining({ code: "CURRENCY_MISMATCH" }),
    );
    expect(() => compare(money(100, "USD"), money(100, "ARS"))).toThrow(
      expect.objectContaining({ code: "CURRENCY_MISMATCH" }),
    );
  });

  it("no produce -0", () => {
    expect(Object.is(negate(zero("USD")).minor, 0)).toBe(true);
    expect(negate(money(500, "USD"))).toEqual(money(-500, "USD"));
  });

  it("suma listas y devuelve cero si está vacía", () => {
    expect(sum([], "ARS")).toEqual(money(0, "ARS"));
    expect(sum([money(1, "ARS"), money(2, "ARS"), money(3, "ARS")], "ARS")).toEqual(
      money(6, "ARS"),
    );
  });

  it("detecta desbordes en vez de perder precisión", () => {
    expect(() => add(money(Number.MAX_SAFE_INTEGER, "VES"), money(1, "VES"))).toThrow(
      expect.objectContaining({ code: "UNSAFE_INTEGER" }),
    );
  });

  it("compara y consulta el signo", () => {
    expect(compare(money(1, "USD"), money(2, "USD"))).toBe(-1);
    expect(compare(money(2, "USD"), money(2, "USD"))).toBe(0);
    expect(equals(money(2, "USD"), money(2, "VES"))).toBe(false);
    expect(isZero(zero("USD"))).toBe(true);
    expect(isNegative(money(-1, "USD"))).toBe(true);
    expect(isPositive(money(1, "USD"))).toBe(true);
  });
});

describe("multiplyByQuantity: precio × cantidad", () => {
  it("3,99 USD/kg × 0,750 kg = 2,99 USD (2,9925 redondea abajo)", () => {
    expect(multiplyByQuantity(money(399, "USD"), quantity(750, "kg"))).toEqual(money(299, "USD"));
  });

  it("la mitad de un centavo redondea hacia arriba", () => {
    expect(multiplyByQuantity(money(1, "USD"), quantity(500, "kg"))).toEqual(money(1, "USD"));
    expect(multiplyByQuantity(money(5, "USD"), quantity(500, "kg"))).toEqual(money(3, "USD"));
  });

  it("en devoluciones redondea simétrico (mitad alejándose de cero)", () => {
    expect(multiplyByQuantity(money(-5, "USD"), quantity(500, "kg"))).toEqual(money(-3, "USD"));
  });

  it("unidades enteras multiplican exacto", () => {
    expect(multiplyByQuantity(money(250, "ARS"), wholeQuantity(12, "unit"))).toEqual(
      money(3000, "ARS"),
    );
  });

  it("monedas sin decimales (CLP)", () => {
    expect(multiplyByQuantity(money(1990, "CLP"), quantity(1500, "kg"))).toEqual(
      money(2985, "CLP"),
    );
  });
});
