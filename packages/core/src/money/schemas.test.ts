import { describe, expect, it } from "vitest";
import { money } from "./money";
import { quantity } from "./quantity";
import {
  exchangeRateSchema,
  moneyInputSchema,
  moneySchema,
  quantityInputSchema,
  quantitySchema,
} from "./schemas";

describe("moneySchema", () => {
  it("acepta dinero guardado", () => {
    expect(moneySchema.parse({ minor: 1250, currency: "USD" })).toEqual(money(1250, "USD"));
  });

  it.each([
    { minor: 12.5, currency: "USD" },
    { minor: "1250", currency: "USD" },
    { minor: 1250, currency: "XXX" },
    { minor: 1250 },
  ])("rechaza %j", (input) => {
    expect(moneySchema.safeParse(input).success).toBe(false);
  });
});

describe("quantitySchema", () => {
  it("acepta cantidades guardadas", () => {
    expect(quantitySchema.parse({ milli: 750, unit: "kg" })).toEqual(quantity(750, "kg"));
  });

  it("rechaza unidades desconocidas", () => {
    expect(quantitySchema.safeParse({ milli: 1, unit: "caja" }).success).toBe(false);
  });
});

describe("moneyInputSchema (formularios y Excel)", () => {
  const ars = moneyInputSchema("ARS", "es-AR");

  it("lee texto según el país", () => {
    expect(ars.parse("1.234,50")).toEqual(money(123450, "ARS"));
  });

  it("lee números de celdas de Excel", () => {
    expect(ars.parse(12.5)).toEqual(money(1250, "ARS"));
    expect(ars.parse(0.1 + 0.2)).toEqual(money(30, "ARS"));
  });

  it("rechaza texto inválido y decimales de más con un mensaje", () => {
    const invalid = ars.safeParse("1.5");
    expect(invalid.success).toBe(false);
    expect(invalid.error?.issues[0]?.message).toContain("no es un número válido");
    expect(ars.safeParse(12.345).success).toBe(false);
    expect(ars.safeParse(Number.NaN).success).toBe(false);
  });
});

describe("quantityInputSchema", () => {
  it("lee texto y números", () => {
    const kg = quantityInputSchema("kg", "es-VE");
    expect(kg.parse("0,750")).toEqual(quantity(750, "kg"));
    expect(kg.parse(1.25)).toEqual(quantity(1250, "kg"));
    expect(kg.safeParse("0,7505").success).toBe(false);
  });
});

describe("exchangeRateSchema", () => {
  it("acepta una tasa válida", () => {
    expect(
      exchangeRateSchema.parse({
        from: "USD",
        to: "VES",
        rate: "36.50",
        effectiveAt: "2026-12-01",
      }),
    ).toMatchObject({ rate: "36.5" });
  });

  it("rechaza una tasa inválida con un mensaje", () => {
    const result = exchangeRateSchema.safeParse({
      from: "USD",
      to: "VES",
      rate: "0",
      effectiveAt: "2026-12-01",
    });
    expect(result.success).toBe(false);
  });
});

describe("regresiones de la revisión de Codex (PR #15)", () => {
  it("números de Excel demasiado grandes se rechazan; el texto se lee exacto", () => {
    const usd = moneyInputSchema("USD", "en-US");
    expect(usd.safeParse(90071992547409.9).success).toBe(false);
    expect(usd.parse("90071992547409.9")).toEqual(money(9007199254740990, "USD"));

    const kg = quantityInputSchema("kg", "en-US");
    expect(kg.safeParse(8796093022208.03).success).toBe(false);
    expect(kg.parse("8796093022208.03")).toEqual(quantity(8796093022208030, "kg"));
  });

  it("números grandes pero exactos de Excel siguen funcionando", () => {
    const usd = moneyInputSchema("USD", "en-US");
    expect(usd.parse(899999999.99)).toEqual(money(89999999999, "USD"));
    expect(usd.parse(0.1 + 0.2)).toEqual(money(30, "USD"));
  });
});
