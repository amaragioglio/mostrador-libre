import { DatabaseSync } from "node:sqlite";
import {
  CORE_FEATURES,
  defineFeatureCatalog,
  FEATURES,
  resolveFeatures,
  type StoreConfigurationInput,
} from "@mostrador-libre/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDatabase } from "./client";
import { createProduct } from "./products";
import { createTestDatabase, driverFor, migrations, type TestDatabase } from "./sqlite.test-helper";
import { createStoreConfiguration, getStoreConfiguration } from "./store-configuration";
import {
  listStoreFeatures,
  StoreConfigurationMissingError,
  setStoreBusinessType,
  setStoreFeature,
} from "./store-features";

const input: StoreConfigurationInput = {
  name: "Verdulería Sol",
  country: "AR",
  baseCurrency: "ARS",
  secondaryCurrency: null,
  locale: "es-AR",
};
const catalog = defineFeatureCatalog(CORE_FEATURES);

let storage: TestDatabase;
beforeEach(() => {
  storage = createTestDatabase();
});
afterEach(() => storage.close());

describe("funciones del comercio", () => {
  it("sin cambios del dueño no hay filas: todo sigue el valor por defecto", async () => {
    expect(await listStoreFeatures(storage.db)).toEqual({});
  });

  it("guarda solo lo que el dueño tocó y reemplaza el valor en la misma fila", async () => {
    await setStoreFeature(storage.db, { featureId: FEATURES.credit, enabled: false });
    await setStoreFeature(storage.db, { featureId: FEATURES.expenses, enabled: true });
    await setStoreFeature(storage.db, { featureId: FEATURES.credit, enabled: true });
    expect(await listStoreFeatures(storage.db)).toEqual({
      [FEATURES.credit]: true,
      [FEATURES.expenses]: true,
    });
    expect(storage.sqlite.prepare("SELECT count(*) AS n FROM store_features").get()).toEqual({
      n: 2,
    });
  });

  it("valida el id antes de escribir", async () => {
    await expect(
      setStoreFeature(storage.db, { featureId: "credit", enabled: true }),
    ).rejects.toThrow();
    expect(await listStoreFeatures(storage.db)).toEqual({});
  });

  it("apagar una función no borra ni cambia otros datos", async () => {
    const product = await createProduct(storage.db, {
      name: "Tomate",
      barcode: null,
      saleUnit: "kg",
      price: { minor: 250000, currency: "ARS" },
    });
    await setStoreFeature(storage.db, { featureId: FEATURES.saleByWeight, enabled: false });
    const rows = storage.sqlite.prepare("SELECT id, sale_unit, active FROM products").all();
    expect(rows).toEqual([{ id: product.id, sale_unit: "kg", active: 1 }]);
    await setStoreFeature(storage.db, { featureId: FEATURES.saleByWeight, enabled: true });
    expect(storage.sqlite.prepare("SELECT id, sale_unit, active FROM products").all()).toEqual(
      rows,
    );
  });

  it("conserva elecciones de funciones que el catálogo ya no tiene", async () => {
    await setStoreFeature(storage.db, { featureId: "butcher.cuts", enabled: true });
    const overrides = await listStoreFeatures(storage.db);
    expect(overrides).toEqual({ "butcher.cuts": true });
    expect(() =>
      resolveFeatures(catalog, { businessType: "general", overrides }).isEnabled(FEATURES.credit),
    ).not.toThrow();
  });

  it("SQLite protege la tabla aunque se omita Zod", () => {
    const insert = storage.sqlite.prepare(
      "INSERT INTO store_features (id, feature_id, enabled, created_at, updated_at) VALUES (?, ?, ?, 0, 0)",
    );
    for (const values of [
      ["a", "credit", 1],
      ["a", "Credit.accounts", 1],
      ["a", "credit.accounts; drop", 1],
      ["a", "credit.accounts", 2],
      ["a", "credit.accounts", "yes"],
    ])
      expect(() => insert.run(...values)).toThrow(/CHECK/);
    insert.run("a", "credit.accounts", 0);
    expect(() => insert.run("b", "credit.accounts", 1)).toThrow(/UNIQUE/);
  });
});

describe("rubro del comercio", () => {
  it("una configuración nueva arranca en general y el dueño lo cambia", async () => {
    const saved = await createStoreConfiguration(storage.db, input);
    expect(saved.businessType).toBe("general");
    await setStoreBusinessType(storage.db, "greengrocer");
    expect(await getStoreConfiguration(storage.db)).toEqual({
      ...saved,
      businessType: "greengrocer",
    });
  });

  it("no inventa una configuración si todavía no existe", async () => {
    await expect(setStoreBusinessType(storage.db, "butcher")).rejects.toThrow(
      StoreConfigurationMissingError,
    );
    expect(await getStoreConfiguration(storage.db)).toBeUndefined();
  });

  it("rechaza un rubro desconocido, también en SQLite", async () => {
    await createStoreConfiguration(storage.db, input);
    await expect(
      setStoreBusinessType(storage.db, "bakery" as unknown as "general"),
    ).rejects.toThrow();
    expect(() =>
      storage.sqlite.exec("UPDATE store_configuration SET business_type = 'bakery'"),
    ).toThrow(/CHECK constraint failed: store_configuration_business_type_is_known/);
  });

  it("la migración conserva la configuración anterior y la deja en general", async () => {
    const sqlite = new DatabaseSync(":memory:");
    try {
      const all = migrations();
      const index = all.findIndex((migration) => migration.tag === "0006_funciones_activables");
      expect(index).toBeGreaterThan(0);
      for (const migration of all.slice(0, index)) sqlite.exec(migration.sql);
      sqlite.exec(
        "INSERT INTO store_configuration (id, name, country, base_currency, secondary_currency, locale, created_at, updated_at) VALUES ('019b1b9e-2000-7000-8000-000000000001', 'Abasto Norte', 'VE', 'USD', 'VES', 'es-VE', 0, 0)",
      );
      for (const migration of all.slice(index)) sqlite.exec(migration.sql);
      expect(await getStoreConfiguration(createDatabase(driverFor(sqlite)))).toEqual({
        id: "019b1b9e-2000-7000-8000-000000000001",
        name: "Abasto Norte",
        country: "VE",
        baseCurrency: "USD",
        secondaryCurrency: "VES",
        locale: "es-VE",
        businessType: "general",
      });
    } finally {
      sqlite.close();
    }
  });
});
