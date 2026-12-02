import { describe, expect, it } from "vitest";
import {
  divideRounded,
  formatCanonicalDecimal,
  parseCanonicalDecimal,
  toSafeInteger,
} from "./decimal";
import { MoneyError } from "./errors";

describe("divideRounded (mitad alejándose de cero)", () => {
  it.each([
    [5n, 2n, 3n],
    [-5n, 2n, -3n],
    [4n, 3n, 1n],
    [2n, 3n, 1n],
    [1n, 3n, 0n],
    [-1n, 3n, 0n],
    [7n, -2n, -4n],
    [0n, 5n, 0n],
  ])("%s / %s = %s", (n, d, expected) => {
    expect(divideRounded(n, d)).toBe(expected);
  });

  it("no divide por cero", () => {
    expect(() => divideRounded(1n, 0n)).toThrow(RangeError);
  });
});

describe("decimal canónico", () => {
  it.each([
    ["12.5", 2, 1250n],
    ["12", 2, 1200n],
    ["0.05", 2, 5n],
    ["-3.1", 2, -310n],
    ["0", 0, 0n],
    ["0.750", 3, 750n],
  ])("parse %s con %s decimales", (text, scale, expected) => {
    expect(parseCanonicalDecimal(text, scale)).toBe(expected);
  });

  it("rechaza más decimales de los permitidos sin redondear", () => {
    expect(() => parseCanonicalDecimal("1.234", 2)).toThrow(
      expect.objectContaining({ code: "TOO_MANY_DECIMALS" }),
    );
  });

  it.each(["", "abc", "1,5", "1.", ".5", "--1", "1e3", " 1"])("rechaza %j", (text) => {
    expect(() => parseCanonicalDecimal(text, 2)).toThrow(MoneyError);
  });

  it.each([
    [1250n, 2, "12.50"],
    [5n, 2, "0.05"],
    [-310n, 2, "-3.10"],
    [7n, 0, "7"],
    [750n, 3, "0.750"],
  ])("format %s con %s decimales", (value, scale, expected) => {
    expect(formatCanonicalDecimal(value, scale)).toBe(expected);
  });
});

describe("toSafeInteger", () => {
  it("acepta el máximo entero seguro", () => {
    expect(toSafeInteger(BigInt(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("rechaza lo que no cabe exacto en un number", () => {
    expect(() => toSafeInteger(BigInt(Number.MAX_SAFE_INTEGER) + 1n)).toThrow(
      expect.objectContaining({ code: "UNSAFE_INTEGER" }),
    );
  });
});
