import { describe, expect, it } from "vitest";
import { isScaleBarcode, parseScaleBarcode, type ScaleBarcodeFormat } from "./scale-barcode";

const weightFormat: ScaleBarcodeFormat = { pluStart: 2, pluLength: 5, measure: "weight" };
const amountFormat: ScaleBarcodeFormat = { pluStart: 2, pluLength: 5, measure: "amount" };

describe("códigos de balanza EAN-13 (prefijo 20/21)", () => {
  it("lee el PLU y el peso en milésimas de kg", () => {
    expect(parseScaleBarcode("2100123007509", weightFormat)).toEqual({
      kind: "weight",
      plu: "00123",
      weight: { milli: 750, unit: "kg" },
    });
  });

  it("lee el PLU y el importe en centavos", () => {
    expect(parseScaleBarcode("2000456012501", amountFormat)).toEqual({
      kind: "amount",
      plu: "00456",
      amountMinor: 1250,
    });
  });

  it("conserva los ceros del comienzo del PLU", () => {
    expect(parseScaleBarcode("2100000700004", weightFormat)?.plu).toBe("00000");
    expect(parseScaleBarcode("2100000700004", weightFormat)).toMatchObject({
      weight: { milli: 70000, unit: "kg" },
    });
  });

  it("rechaza un dígito verificador incorrecto", () => {
    expect(parseScaleBarcode("2100123007500", weightFormat)).toBeUndefined();
    expect(isScaleBarcode("2100123007500")).toBe(true);
  });

  it("solo acepta el prefijo 20 o 21", () => {
    expect(parseScaleBarcode("2200123007509", weightFormat)).toBeUndefined();
    expect(parseScaleBarcode("1900123007509", weightFormat)).toBeUndefined();
  });

  it("rechaza largos que no son 13 dígitos", () => {
    expect(parseScaleBarcode("21001230075", weightFormat)).toBeUndefined();
    expect(parseScaleBarcode("21001230075099", weightFormat)).toBeUndefined();
  });

  it("respeta posiciones y largo de PLU configurables", () => {
    const sixDigits: ScaleBarcodeFormat = { pluStart: 2, pluLength: 6, measure: "weight" };
    expect(parseScaleBarcode("2100012307505", sixDigits)).toEqual({
      kind: "weight",
      plu: "000123",
      weight: { milli: 750, unit: "kg" },
    });

    const fourDigits: ScaleBarcodeFormat = { pluStart: 2, pluLength: 4, measure: "amount" };
    expect(parseScaleBarcode("2001230012342", fourDigits)).toEqual({
      kind: "amount",
      plu: "0123",
      amountMinor: 1234,
    });
  });

  it("lanza si el formato no describe una etiqueta válida", () => {
    expect(() =>
      parseScaleBarcode("2100123007509", { pluStart: 1, pluLength: 5, measure: "weight" }),
    ).toThrow();
    expect(() =>
      parseScaleBarcode("2100123007509", { pluStart: 2, pluLength: 0, measure: "weight" }),
    ).toThrow();
    expect(() =>
      parseScaleBarcode("2100123007509", { pluStart: 2, pluLength: 11, measure: "weight" }),
    ).toThrow();
  });
});
