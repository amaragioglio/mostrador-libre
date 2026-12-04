import { money, type Product } from "@mostrador-libre/core";
import { describe, expect, it } from "vitest";
import { parseSaleSearch, resolveSaleProduct, saleMatches } from "./search";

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
