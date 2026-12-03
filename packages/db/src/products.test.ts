import { money } from "@mostrador-libre/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDatabase } from "./client";
import {
  createProduct,
  DuplicateBarcodeError,
  deactivateProduct,
  findActiveProductByBarcode,
  getProduct,
  importProducts,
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

describe("código de barras único entre productos activos", () => {
  it("createProduct falla con un error claro si otro activo ya tiene el código", async () => {
    const existing = await createProduct(t.db, rice, created);

    const error = await createProduct(t.db, { ...rice, name: "Arroz otro" }, later).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(DuplicateBarcodeError);
    expect(error).toMatchObject({
      barcode: rice.barcode,
      existingProductId: existing.id,
      message: `Ya hay un producto activo con el código de barras ${rice.barcode}`,
    });
    expect(await listActiveProducts(t.db)).toEqual([existing]);
  });

  it("compara el código ya sin espacios al borde", async () => {
    await createProduct(t.db, rice, created);
    await expect(
      createProduct(t.db, { ...rice, barcode: ` ${rice.barcode} ` }, later),
    ).rejects.toThrow(DuplicateBarcodeError);
  });

  it("permite un activo y uno desactivado con el mismo código", async () => {
    const old = await createProduct(t.db, rice, created);
    await deactivateProduct(t.db, old.id, later);
    const replacement = await createProduct(t.db, { ...rice, name: "Arroz nuevo" }, later);

    expect(replacement.barcode).toBe(rice.barcode);
    expect(await getProduct(t.db, old.id)).toMatchObject({ barcode: rice.barcode, active: false });
  });

  it("permite varios productos sin código", async () => {
    await createProduct(t.db, tomato, created);
    await createProduct(t.db, { ...tomato, name: "Cebolla" }, created);
    expect(await listActiveProducts(t.db)).toHaveLength(2);
  });

  it("updateProduct falla con un error claro si pone el código de otro activo", async () => {
    const existing = await createProduct(t.db, rice, created);
    const product = await createProduct(t.db, tomato, created);

    await expect(
      updateProduct(t.db, product.id, { barcode: rice.barcode }, later),
    ).rejects.toMatchObject({ name: "DuplicateBarcodeError", existingProductId: existing.id });
    expect(await getProduct(t.db, product.id)).toEqual(product);
  });

  it("updateProduct deja guardar el producto con su propio código", async () => {
    const product = await createProduct(t.db, rice, created);
    const updated = await updateProduct(
      t.db,
      product.id,
      { name: "Arroz largo fino", barcode: rice.barcode },
      later,
    );
    expect(updated.name).toBe("Arroz largo fino");
  });

  it("si la base rechaza el código (escritura en el medio), da el mismo error", async () => {
    // Tauri rechaza `invoke` con el mensaje de sqlx como texto, no como Error.
    const db = createDatabase({
      select: t.driver.select,
      async transaction(statements) {
        if (statements.some(({ sql }) => sql.startsWith("insert into"))) {
          throw "error returned from database: (code: 2067) UNIQUE constraint failed: products.barcode";
        }
        return t.driver.transaction(statements);
      },
    });
    await expect(createProduct(db, rice, created)).rejects.toThrow(DuplicateBarcodeError);
  });

  it("otros errores de la base no se disfrazan de código repetido", async () => {
    const db = createDatabase({
      select: t.driver.select,
      async transaction() {
        throw new Error("database is locked");
      },
    });
    await expect(createProduct(db, rice, created)).rejects.not.toThrow(DuplicateBarcodeError);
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

describe("importProducts", () => {
  it("importa las filas válidas y devuelve los productos", async () => {
    const result = await importProducts(t.db, [tomato, rice], created);
    expect(result.imported).toHaveLength(2);
    expect(result.skipped).toEqual([]);
    expect(await listActiveProducts(t.db)).toHaveLength(2);
  });

  it("salta la fila cuyo código de barras ya usa otro activo", async () => {
    await createProduct(t.db, rice, created);
    const result = await importProducts(t.db, [tomato, rice], later);

    expect(result.imported).toEqual([expect.objectContaining({ name: "Tomate perita" })]);
    expect(result.skipped).toEqual([{ input: rice, reason: "duplicate_barcode" }]);
  });

  it("salta la 2.ª fila con el mismo código de barras del mismo archivo", async () => {
    const copy = { ...rice, name: "Arroz otra marca" };
    const result = await importProducts(t.db, [rice, tomato, copy], created);

    expect(result.imported.map((p) => p.name)).toEqual(["Arroz 1 kg", "Tomate perita"]);
    expect(result.skipped).toEqual([{ input: copy, reason: "duplicate_barcode" }]);
  });

  it("guarda todas las filas en una sola transacción", async () => {
    const transaction = vi.fn(t.driver.transaction);
    const db = createDatabase({ select: t.driver.select, transaction });
    await importProducts(db, [tomato, rice, { ...tomato, name: "Papa" }], created);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0]?.[0]).toHaveLength(3);
    expect(await listActiveProducts(t.db)).toHaveLength(3);
  });

  it("si se corta a la mitad, no queda ningún producto de la importación", async () => {
    // Entre la revisión de códigos y la escritura, alguien carga el arroz:
    // la 2.ª sentencia choca con el índice único y la importación entera se deshace.
    const db = createDatabase({
      select: t.driver.select,
      async transaction(statements) {
        await createProduct(t.db, rice, created);
        return t.driver.transaction(statements);
      },
    });
    await expect(importProducts(db, [tomato, rice], later)).rejects.toThrow();

    const names = (await listActiveProducts(t.db)).map((p) => p.name);
    expect(names).toEqual(["Arroz 1 kg"]);
  });

  it("salta la fila que falla por otra razón y la informa", async () => {
    const invalid = { ...tomato, price: money(-1, "USD") };
    const result = await importProducts(t.db, [invalid, rice], created);

    expect(result.imported).toEqual([expect.objectContaining({ name: "Arroz 1 kg" })]);
    expect(result.skipped).toEqual([{ input: invalid, reason: "error" }]);
  });
});
