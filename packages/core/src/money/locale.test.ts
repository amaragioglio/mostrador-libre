import { describe, expect, it } from "vitest";
import { formatMoney, formatQuantityValue, parseMoney, parseQuantity } from "./locale";
import { money } from "./money";
import { quantity } from "./quantity";

// Intl usa espacios especiales (NBSP); se normalizan para comparar.
const plain = (text: string) => text.replace(/[\u00A0\u202F]/g, " ");

describe("parseMoney", () => {
  it.each([
    ["1.234,56", "es-VE", "VES", 123456],
    ["1.234,56", "es-AR", "ARS", 123456],
    ["1.234", "es-AR", "ARS", 123400],
    ["1234,5", "es-AR", "ARS", 123450],
    ["1,234.56", "es-MX", "MXN", 123456],
    ["1,234.56", "en-US", "USD", 123456],
    ["12", "en-US", "USD", 1200],
    ["0,05", "es-VE", "VES", 5],
    ["$ 12,50", "es-AR", "ARS", 1250],
    ["Bs. 36,5", "es-VE", "VES", 3650],
    ["36,50 Bs", "es-VE", "VES", 3650],
    ["US$12.50", "en-US", "USD", 1250],
    ["-12,50", "es-AR", "ARS", -1250],
    ["  7,00  ", "es-AR", "ARS", 700],
    ["1.990", "es-CL", "CLP", 1990],
  ] as const)("%j en %s (%s) = %s", (input, locale, currency, minor) => {
    expect(parseMoney(input, currency, locale)).toEqual(money(minor, currency));
  });

  it.each([
    ["1.5", "es-AR"],
    ["1,5", "en-US"],
    ["12 50", "en-US"],
    ["1.23.456", "es-VE"],
    ["1,2,3", "es-AR"],
    ["", "es-AR"],
    ["abc", "es-AR"],
    ["12abc34", "es-AR"],
    ["12#", "es-AR"],
  ])("rechaza %j en %s", (input, locale) => {
    expect(() => parseMoney(input, "ARS", locale)).toThrow(
      expect.objectContaining({ code: "INVALID_AMOUNT" }),
    );
  });

  it("no redondea en silencio: 12,505 con 2 decimales es error", () => {
    expect(() => parseMoney("12,505", "ARS", "es-AR")).toThrow(
      expect.objectContaining({ code: "TOO_MANY_DECIMALS" }),
    );
  });

  it("CLP no acepta decimales", () => {
    expect(() => parseMoney("1.990,5", "CLP", "es-CL")).toThrow(
      expect.objectContaining({ code: "TOO_MANY_DECIMALS" }),
    );
  });
});

describe("parseQuantity", () => {
  it("0,750 kg en es-VE = 750 milésimas", () => {
    expect(parseQuantity("0,750", "kg", "es-VE")).toEqual(quantity(750, "kg"));
  });

  it("1.5 kg en en-US = 1500 milésimas", () => {
    expect(parseQuantity("1.5", "kg", "en-US")).toEqual(quantity(1500, "kg"));
  });

  it("rechaza más de 3 decimales", () => {
    expect(() => parseQuantity("0,7505", "kg", "es-AR")).toThrow(
      expect.objectContaining({ code: "TOO_MANY_DECIMALS" }),
    );
  });
});

describe("formatMoney", () => {
  it("usa los separadores del país", () => {
    expect(plain(formatMoney(money(123456, "ARS"), "es-AR"))).toBe("$ 1.234,56");
    expect(plain(formatMoney(money(123456, "USD"), "en-US"))).toBe("$1,234.56");
  });

  it("formatea exacto montos enormes (no pasa por coma flotante)", () => {
    expect(plain(formatMoney(money(Number.MAX_SAFE_INTEGER, "USD"), "en-US"))).toBe(
      "$90,071,992,547,409.91",
    );
  });

  it("monedas sin decimales", () => {
    expect(plain(formatMoney(money(1990, "CLP"), "es-CL"))).toBe("$1.990");
  });

  it("negativos", () => {
    expect(plain(formatMoney(money(-1250, "USD"), "en-US"))).toBe("-$12.50");
  });
});

describe("formatQuantityValue", () => {
  it.each([
    [750, "es-AR", "0,75"],
    [1500, "en-US", "1.5"],
    [3000, "es-VE", "3"],
    [1234567, "es-AR", "1.234,567"],
  ])("%s milésimas en %s → %s", (milli, locale, expected) => {
    expect(formatQuantityValue(quantity(milli, "kg"), locale)).toBe(expected);
  });
});
