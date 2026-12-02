import { describe, expect, it } from "vitest";
import { convert, exchangeRate } from "./exchange-rate";
import { money } from "./money";

const usdVes = exchangeRate({ from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-01" });

describe("exchangeRate", () => {
  it("normaliza la tasa", () => {
    expect(
      exchangeRate({ from: "USD", to: "VES", rate: "36.50000", effectiveAt: "2026-12-01" }).rate,
    ).toBe("36.5");
    expect(
      exchangeRate({ from: "USD", to: "ARS", rate: "1450", effectiveAt: "2026-12-01" }).rate,
    ).toBe("1450");
  });

  it("acepta fecha con hora", () => {
    expect(() =>
      exchangeRate({ from: "USD", to: "VES", rate: "1", effectiveAt: "2026-12-01T09:00:00-04:00" }),
    ).not.toThrow();
  });

  it.each([
    [{ from: "USD", to: "USD", rate: "1", effectiveAt: "2026-12-01" }],
    [{ from: "USD", to: "VES", rate: "0", effectiveAt: "2026-12-01" }],
    [{ from: "USD", to: "VES", rate: "-1", effectiveAt: "2026-12-01" }],
    [{ from: "USD", to: "VES", rate: "36,5", effectiveAt: "2026-12-01" }],
    [{ from: "USD", to: "VES", rate: "1.123456789", effectiveAt: "2026-12-01" }],
    [{ from: "USD", to: "VES", rate: "36.5", effectiveAt: "ayer" }],
    [{ from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-13-45" }],
  ])("rechaza %j", (input) => {
    expect(() => exchangeRate(input)).toThrow(expect.objectContaining({ code: "INVALID_RATE" }));
  });

  it("rechaza monedas no soportadas", () => {
    expect(() =>
      exchangeRate({ from: "USD", to: "XXX", rate: "1", effectiveAt: "2026-12-01" }),
    ).toThrow(expect.objectContaining({ code: "UNSUPPORTED_CURRENCY" }));
  });
});

describe("convert", () => {
  it("10,00 USD → 365,00 VES", () => {
    expect(convert(money(1000, "USD"), usdVes)).toEqual(money(36500, "VES"));
  });

  it("100,00 VES → 2,74 USD (2,7397 redondea arriba)", () => {
    expect(convert(money(10000, "VES"), usdVes)).toEqual(money(274, "USD"));
  });

  it("tasas con muchos decimales", () => {
    const rate = exchangeRate({
      from: "USD",
      to: "VES",
      rate: "245.12345678",
      effectiveAt: "2026-12-01",
    });
    expect(convert(money(1, "USD"), rate)).toEqual(money(245, "VES"));
    expect(convert(money(100, "USD"), rate)).toEqual(money(24512, "VES"));
  });

  it("respeta monedas sin decimales (USD → CLP)", () => {
    const usdClp = exchangeRate({ from: "USD", to: "CLP", rate: "950", effectiveAt: "2026-12-01" });
    expect(convert(money(1050, "USD"), usdClp)).toEqual(money(9975, "CLP"));
    expect(convert(money(1000, "CLP"), usdClp)).toEqual(money(105, "USD"));
  });

  it("montos grandes en bolívares sin perder precisión", () => {
    expect(convert(money(1_000_000_000_00, "USD"), usdVes)).toEqual(
      money(3_650_000_000_000, "VES"),
    );
  });

  it("rechaza una tasa que no corresponde a la moneda", () => {
    expect(() => convert(money(100, "ARS"), usdVes)).toThrow(
      expect.objectContaining({ code: "CURRENCY_MISMATCH" }),
    );
  });
});

describe("fechas de la tasa (regresión de la revisión de Codex, PR #15)", () => {
  const withDate = (effectiveAt: string) => () =>
    exchangeRate({ from: "USD", to: "VES", rate: "36.5", effectiveAt });

  it.each([
    "2026-02-30",
    "2026-02-29",
    "2026-04-31",
    "2026-00-10",
    "2026-12-01T25:00",
    "2026-12-01T10:60",
  ])("rechaza %s", (date) => {
    expect(withDate(date)).toThrow(expect.objectContaining({ code: "INVALID_RATE" }));
  });

  it.each([
    "2028-02-29",
    "2000-02-29",
    "2026-12-31",
    "2026-12-01T23:59:59.123Z",
    "2026-12-01T09:00-04:00",
  ])("acepta %s", (date) => {
    expect(withDate(date)).not.toThrow();
  });

  it("1900 no es bisiesto", () => {
    expect(withDate("1900-02-29")).toThrow(expect.objectContaining({ code: "INVALID_RATE" }));
  });
});
