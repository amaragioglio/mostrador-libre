import { money } from "@mostrador-libre/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createProduct,
  deactivateProduct,
  findActiveProductByBarcode,
  getProduct,
  listActiveProducts,
  ProductNotFoundError,
  updateProduct,
} from "./products";
import { createTestDatabase, type TestDatabase } from "./sqlite.test-helper";

let t: TestDatabase;
beforeEach(() => {
  t = createTestDatabase();
});
afterEach(() => t.close());

const created = new Date("2026-12-02T12:00:00.000Z");
const later = new Date("2026-12-03T09:30:00.000Z");

const tomato = {
  name: "Tomate perita",
  barcode: null,
  saleUnit: "kg",
  price: { minor: 399, currency: "USD" },
} as const;

const rice = {
  name: "Arroz 1 kg",
  barcode: "7790070012345",
  saleUnit: "unit",
  price: { minor: 125_000, currency: "VES" },
} as const;

describe("createProduct", () => {
  it("guarda el producto y lo devuelve con sus tipos de core", async () => {
    const product = await createProduct(t.db, tomato, created);

    expect(product).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: "Tomate perita",
      barcode: null,
      saleUnit: "kg",
      price: money(399, "USD"),
      active: true,
      createdAt: created,
      updatedAt: created,
    });
    expect(await getProduct(t.db, product.id)).toEqual(product);
  });

  it("el id es un UUID v7 con la hora de creación", async () => {
    const { id } = await createProduct(t.db, tomato, created);
    expect(id[14]).toBe("7");
    expect(Number.parseInt(id.replace(/-/g, "").slice(0, 12), 16)).toBe(created.getTime());
  });

  it("guarda el dinero en centavos enteros y las fechas en milisegundos", async () => {
    await createProduct(t.db, rice, created);
    expect(
      t.sqlite
        .prepare(
          "SELECT typeof(price_minor) AS price_type, price_minor, currency, typeof(created_at) AS date_type, created_at, active FROM products",
        )
        .get(),
    ).toEqual({
      price_type: "integer",
      price_minor: 125_000,
      currency: "VES",
      date_type: "integer",
      created_at: created.getTime(),
      active: 1,
    });
  });

  it("valida con core y no escribe nada si el dato es inválido", async () => {
    await expect(createProduct(t.db, { ...tomato, name: " " })).rejects.toThrow(/nombre/);
    await expect(
      createProduct(t.db, { ...tomato, price: { minor: 3.99, currency: "USD" } }),
    ).rejects.toThrow();
    expect(t.sqlite.prepare("SELECT count(*) AS n FROM products").get()).toEqual({ n: 0 });
  });
});

describe("getProduct", () => {
  it("devuelve undefined si no existe", async () => {
    expect(await getProduct(t.db, "no-existe")).toBeUndefined();
  });
});

describe("findActiveProductByBarcode", () => {
  it("encuentra el producto por su código, sin importar espacios al borde", async () => {
    const product = await createProduct(t.db, rice, created);
    await createProduct(t.db, tomato, created);
    expect(await findActiveProductByBarcode(t.db, " 7790070012345 ")).toEqual(product);
    expect(await findActiveProductByBarcode(t.db, "000")).toBeUndefined();
  });

  it("ignora los productos desactivados", async () => {
    const old = await createProduct(t.db, rice, created);
    await deactivateProduct(t.db, old.id, later);
    expect(await findActiveProductByBarcode(t.db, rice.barcode)).toBeUndefined();

    const replacement = await createProduct(t.db, { ...rice, name: "Arroz nuevo" }, later);
    expect(await findActiveProductByBarcode(t.db, rice.barcode)).toEqual(replacement);
  });
});

describe("listActiveProducts", () => {
  it("lista solo los activos, ordenados por nombre", async () => {
    const b = await createProduct(t.db, tomato, created);
    const a = await createProduct(t.db, rice, created);
    const gone = await createProduct(t.db, { ...tomato, name: "Banana" }, created);
    await deactivateProduct(t.db, gone.id, later);

    expect(await listActiveProducts(t.db)).toEqual([a, b]);
  });

  it("devuelve una lista vacía si no hay productos", async () => {
    expect(await listActiveProducts(t.db)).toEqual([]);
  });
});

describe("updateProduct", () => {
  it("cambia solo los campos enviados y actualiza updatedAt", async () => {
    const product = await createProduct(t.db, tomato, created);
    const updated = await updateProduct(
      t.db,
      product.id,
      { price: { minor: 450, currency: "USD" } },
      later,
    );

    expect(updated).toEqual({
      ...product,
      price: money(450, "USD"),
      updatedAt: later,
    });
  });

  it("permite quitar el código de barras", async () => {
    const product = await createProduct(t.db, rice, created);
    expect((await updateProduct(t.db, product.id, { barcode: "" }, later)).barcode).toBeNull();
  });

  it("valida con core antes de escribir", async () => {
    const product = await createProduct(t.db, tomato, created);
    await expect(updateProduct(t.db, product.id, { saleUnit: "caja" as "kg" })).rejects.toThrow();
    expect(await getProduct(t.db, product.id)).toEqual(product);
  });

  it("falla si el producto no existe", async () => {
    await expect(updateProduct(t.db, "no-existe", { name: "X" })).rejects.toThrow(
      ProductNotFoundError,
    );
  });
});

describe("deactivateProduct", () => {
  it("desactiva sin borrar la fila", async () => {
    const product = await createProduct(t.db, tomato, created);
    const deactivated = await deactivateProduct(t.db, product.id, later);

    expect(deactivated).toEqual({ ...product, active: false, updatedAt: later });
    expect(await getProduct(t.db, product.id)).toEqual(deactivated);
  });

  it("falla si el producto no existe", async () => {
    await expect(deactivateProduct(t.db, "no-existe")).rejects.toThrow(ProductNotFoundError);
  });
});
