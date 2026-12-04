import { DatabaseSync } from "node:sqlite";
import type { StoreConfigurationInput } from "@mostrador-libre/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDatabase } from "./client";
import {
  createTempDatabaseFile,
  createTestDatabase,
  driverFor,
  migrations,
  type TestDatabase,
} from "./sqlite.test-helper";
import { createStoreConfiguration, getStoreConfiguration } from "./store-configuration";

const input: StoreConfigurationInput = {
  name: "Abasto Norte",
  country: "VE",
  baseCurrency: "USD",
  secondaryCurrency: "VES",
  locale: "es-VE",
};
let storage: TestDatabase;
beforeEach(() => {
  storage = createTestDatabase();
});
afterEach(() => storage.close());

describe("configuración persistida", () => {
  it("no inventa datos antes del asistente y guarda una fila con UUID v7", async () => {
    expect(await getStoreConfiguration(storage.db)).toBeUndefined();
    const saved = await createStoreConfiguration(storage.db, input);
    expect(saved.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(await getStoreConfiguration(storage.db)).toEqual(saved);
    await expect(createStoreConfiguration(storage.db, input)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/UNIQUE/) }),
    });
  });
  it("valida antes de escribir", async () => {
    await expect(
      createStoreConfiguration(storage.db, { ...input, secondaryCurrency: "USD" }),
    ).rejects.toThrow();
    expect(await getStoreConfiguration(storage.db)).toBeUndefined();
  });
  it("SQLite protege la fila única, las monedas y el país aunque se omita Zod", () => {
    const insert = storage.sqlite.prepare(
      "INSERT INTO store_configuration (id, name, country, base_currency, secondary_currency, locale, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, 0)",
    );
    for (const values of [
      ["a", "Tienda", "US", "USD", null, "es-AR"],
      ["a", "Tienda", "VE", "USD", null, "es-AR"],
      ["a", "Tienda", "VE", "XYZ", null, "es-VE"],
      ["a", "Tienda", "VE", "USD", "USD", "es-VE"],
      ["a", "Tienda", "VE", "USD", "XYZ", "es-VE"],
      ["a", " ", "VE", "USD", null, "es-VE"],
    ])
      expect(() => insert.run(...values)).toThrow(/CHECK/);
    insert.run("a", "Abasto", "VE", "USD", "VES", "es-VE");
    expect(() => insert.run("b", "Otro", "AR", "ARS", null, "es-AR")).toThrow(/UNIQUE/);
  });
  it("dos ventanas no crean dos configuraciones", async () => {
    const results = await Promise.allSettled([
      createStoreConfiguration(storage.db, input),
      createStoreConfiguration(createDatabase(storage.driver), { ...input, name: "Otra ventana" }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(storage.sqlite.prepare("SELECT count(*) AS n FROM store_configuration").get()).toEqual({
      n: 1,
    });
  });
  it("migra una instalación con datos y conserva la configuración al reabrir el archivo", async () => {
    const file = createTempDatabaseFile();
    let sqlite = new DatabaseSync(file.path);
    try {
      const all = migrations();
      const index = all.findIndex(({ tag }) => tag === "0005_configuracion_del_comercio");
      expect(index).toBeGreaterThan(0);
      for (const migration of all.slice(0, index)) sqlite.exec(migration.sql);
      sqlite.exec(
        "INSERT INTO products (id, name, sale_unit, price_minor, currency, created_at, updated_at) VALUES ('p1', 'Arroz', 'unit', 1250, 'ARS', 0, 0)",
      );
      sqlite.exec(all[index]?.sql ?? "");
      const saved = await createStoreConfiguration(createDatabase(driverFor(sqlite)), input);
      // Las migraciones que vienen después (ventas, #31) parten de esta base con
      // configuración y datos, y no los tocan.
      for (const migration of all.slice(index + 1)) sqlite.exec(migration.sql);
      sqlite.close();
      sqlite = new DatabaseSync(file.path);
      expect(await getStoreConfiguration(createDatabase(driverFor(sqlite)))).toEqual(saved);
      expect(sqlite.prepare("SELECT name, price_minor, currency FROM products").get()).toEqual({
        name: "Arroz",
        price_minor: 1250,
        currency: "ARS",
      });
    } finally {
      sqlite.close();
      file.remove();
    }
  });
});
