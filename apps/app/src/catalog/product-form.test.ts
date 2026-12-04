import { money, type Product, SUPPORTED_CURRENCIES } from "@mostrador-libre/core";
import { describe, expect, it } from "vitest";
import { venezuelaConfiguration } from "../store/test-fixtures";
import { filterProducts, productFormValues, validateProductForm } from "./product-form";

const configuration = { locale: "es-AR", baseCurrency: "ARS" } as const;

const product: Product = {
  id: "test-product",
  name: "Arroz",
  barcode: "00123",
  saleUnit: "unit",
  price: money(1250, "ARS"),
  active: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("adaptador del formulario de productos", () => {
  it("usa la moneda base y el formato de Venezuela, y conserva la moneda al editar", () => {
    const values = {
      ...productFormValues(venezuelaConfiguration),
      name: "Harina",
      price: "1.234,56",
    };
    expect(values.currency).toBe("USD");
    expect(validateProductForm(values, venezuelaConfiguration.locale).data?.price).toEqual(
      money(123456, "USD"),
    );
    expect(productFormValues(venezuelaConfiguration, product).currency).toBe("ARS");
  });
  it("usa core para leer centavos exactos y preservar códigos con ceros", () => {
    const result = validateProductForm(
      { ...productFormValues(configuration, product), name: " Arroz " },
      "es-AR",
    );
    expect(result.data).toEqual({
      name: "Arroz",
      barcode: "00123",
      saleUnit: "unit",
      price: money(1250, "ARS"),
    });
  });

  it("acepta precio cero y código vacío para productos por peso", () => {
    const result = validateProductForm(
      {
        ...productFormValues(configuration),
        name: "Tomate",
        price: "0",
        saleUnit: "kg",
      },
      "es-AR",
    );
    expect(result.data).toEqual({
      name: "Tomate",
      barcode: null,
      saleUnit: "kg",
      price: money(0, "ARS"),
    });
  });

  it.each(["", "-1", "1,234", "abc", "1.5", "90.071.992.547.409,92"])(
    "rechaza precio inválido: %s",
    (price) => {
      expect(
        validateProductForm({ ...productFormValues(configuration, product), price }, "es-AR").errors
          ?.price,
      ).toBeTruthy();
    },
  );

  it("traduce los errores de nombre, unidad y moneda", () => {
    const result = validateProductForm(
      {
        ...productFormValues(configuration),
        name: "  ",
        saleUnit: "ton",
        currency: "XXX",
      },
      "es-AR",
    );
    expect(result.errors).toMatchObject({
      name: expect.any(String),
      saleUnit: expect.any(String),
      currency: expect.any(String),
    });
  });

  it("respeta las monedas sin decimales", () => {
    expect(
      validateProductForm(
        { ...productFormValues(configuration, product), currency: "CLP", price: "1,50" },
        "es-AR",
      ).errors?.price,
    ).toBeTruthy();
    expect(
      validateProductForm(
        { ...productFormValues(configuration, product), currency: "CLP", price: "1.500" },
        "es-AR",
      ).data?.price,
    ).toEqual(money(1500, "CLP"));
  });

  it.each(SUPPORTED_CURRENCIES)(
    "editar y guardar en %s conserva el entero seguro máximo",
    (currency) => {
      const original = { ...product, price: money(Number.MAX_SAFE_INTEGER, currency) };
      expect(
        validateProductForm(productFormValues(configuration, original), "es-AR").data?.price,
      ).toEqual(original.price);
    },
  );

  it("permite cambiar moneda sin arrastrar un símbolo de la anterior", () => {
    expect(
      validateProductForm(
        { ...productFormValues(configuration, product), currency: "USD" },
        "es-AR",
      ).data?.price,
    ).toEqual(money(1250, "USD"));
  });
});

describe("búsqueda de productos activos", () => {
  const other = { ...product, id: "other", name: "Leche", barcode: null };
  it("busca por nombre sin distinguir mayúsculas y por código completo o parcial", () => {
    expect(filterProducts([product, other], " ARROZ ", "es-AR")).toEqual([product]);
    expect(filterProducts([product, other], "001", "es-AR")).toEqual([product]);
    expect(filterProducts([product, other], "leche", "es-AR")).toEqual([other]);
    expect(filterProducts([product, other], "", "es-AR")).toEqual([product, other]);
    expect(filterProducts([product, other], "inexistente", "es-AR")).toEqual([]);
  });
});
