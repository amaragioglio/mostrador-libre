import { money, type Product } from "@mostrador-libre/core";
import { describe, expect, it } from "vitest";
import {
  findProductByPlu,
  parseSaleSearch,
  resolveSaleProduct,
  resolveScaleSale,
  saleMatches,
} from "./search";

const rice: Product = {
  id: "rice",
  name: "Arroz",
  barcode: "00123",
  saleUnit: "unit",
  price: money(1250, "ARS"),
  active: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};
describe("entrada del lector y búsqueda de venta", () => {
  it("conserva ceros y convierte el multiplicador a milésimas con core", () => {
    expect(parseSaleSearch(" 3*00123 ")).toEqual({
      query: "00123",
      quantity: { milli: 3000, unit: "unit" },
    });
    expect(parseSaleSearch("00123")?.quantity.milli).toBe(1000);
  });
  it.each(["", "0*00123", "-3*00123", "1,5*00123", "3*", "2*3*00123", "9007199254740991*00123"])(
    "rechaza entrada inválida: %s",
    (value) => {
      expect(parseSaleSearch(value)).toBeUndefined();
    },
  );
  it("busca por nombre y código, excluye inactivos y evita elegir nombres ambiguos", () => {
    const products = [
      rice,
      { ...rice, id: "other", name: "Arroz integral", barcode: "001234" },
      { ...rice, active: false, id: "inactive" },
    ];
    expect(saleMatches(products, " ARROZ ", "es-AR")).toHaveLength(2);
    expect(saleMatches(products, "3*00123", "es-AR")).toHaveLength(2);
    expect(resolveSaleProduct(products, "00123", "es-AR")).toBe(rice);
    expect(resolveSaleProduct(products, "Arroz", "es-AR")).toBeUndefined();
    expect(resolveSaleProduct(products, "integral", "es-AR")?.id).toBe("other");
    expect(resolveSaleProduct(products, "missing", "es-AR")).toBeUndefined();
  });
});

describe("etiqueta de balanza en la venta", () => {
  const weighed = {
    ...rice,
    id: "weighed",
    name: "Tomate perita",
    barcode: "00123",
    saleUnit: "kg" as const,
  };

  it("busca el producto por su PLU y devuelve el peso", () => {
    expect(resolveScaleSale([weighed], "2100123007509")).toEqual({
      status: "ok",
      product: weighed,
      scale: { kind: "weight", plu: "00123", weight: { milli: 750, unit: "kg" } },
    });
  });

  it("indica cuándo el PLU no existe", () => {
    expect(resolveScaleSale([], "2100123007509")).toEqual({ status: "missing", plu: "00123" });
    expect(findProductByPlu([weighed], "99999")).toBeUndefined();
    expect(findProductByPlu([weighed], "00123")).toBe(weighed);
  });

  it("indica cuándo el dígito verificador no coincide", () => {
    expect(resolveScaleSale([weighed], "2100123007500")).toEqual({ status: "invalid" });
  });

  it("deja pasar lo que no es una etiqueta de balanza", () => {
    expect(resolveScaleSale([weighed], "00123")).toEqual({ status: "not-scale" });
    expect(resolveScaleSale([weighed], "tomate")).toEqual({ status: "not-scale" });
  });
});
