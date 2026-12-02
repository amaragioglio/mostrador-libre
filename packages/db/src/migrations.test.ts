import type { DatabaseSync } from "node:sqlite";
import { SUPPORTED_CURRENCIES } from "@mostrador-libre/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, migrations, type TestDatabase } from "./sqlite.test-helper";

let t: TestDatabase;
beforeEach(() => {
  t = createTestDatabase();
});
afterEach(() => t.close());

function columns(sqlite: DatabaseSync, table: string) {
  return sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string; type: string }[];
}

const NOW = 1_764_676_800_000;

function insertProduct(sqlite: DatabaseSync, overrides: Record<string, string> = {}) {
  const values = {
    id: "'p1'",
    name: "'Arroz'",
    sale_unit: "'unit'",
    price_minor: "1250",
    currency: "'USD'",
    created_at: String(NOW),
    updated_at: String(NOW),
    ...overrides,
  };
  sqlite.exec(
    `INSERT INTO products (${Object.keys(values).join(", ")}) VALUES (${Object.values(values).join(", ")})`,
  );
}

describe("migraciones", () => {
  it("la primera migración crea settings y products", () => {
    expect(migrations()[0]).toMatchObject({ version: 1, tag: "0000_esquema_base" });
    const tables = t.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row.name);
    expect(tables).toEqual(["products", "settings"]);
  });

  it("products tiene las columnas del issue", () => {
    expect(columns(t.sqlite, "products")).toEqual([
      expect.objectContaining({ name: "id", type: "TEXT" }),
      expect.objectContaining({ name: "name", type: "TEXT" }),
      expect.objectContaining({ name: "barcode", type: "TEXT" }),
      expect.objectContaining({ name: "sale_unit", type: "TEXT" }),
      expect.objectContaining({ name: "price_minor", type: "INTEGER" }),
      expect.objectContaining({ name: "currency", type: "TEXT" }),
      expect.objectContaining({ name: "active", type: "INTEGER" }),
      expect.objectContaining({ name: "created_at", type: "INTEGER" }),
      expect.objectContaining({ name: "updated_at", type: "INTEGER" }),
    ]);
  });

  it("ninguna migración usa REAL, FLOAT, DOUBLE ni NUMERIC", () => {
    for (const migration of migrations()) {
      expect(migration.sql).not.toMatch(/\b(real|float|double|numeric|decimal)\b/i);
    }
    for (const table of ["products", "settings"]) {
      for (const column of columns(t.sqlite, table)) {
        expect(["TEXT", "INTEGER"]).toContain(column.type);
      }
    }
  });

  describe("la base rechaza datos inválidos aunque se salten la validación", () => {
    it("precio con decimales, de texto o negativo", () => {
      for (const price of ["12.5", "'abc'", "'12,50'", "-1"]) {
        expect(() => insertProduct(t.sqlite, { price_minor: price })).toThrow(/CHECK/);
      }
    });

    it("un REAL sin decimales se guarda como entero (el plugin de Tauri envía números como REAL)", () => {
      insertProduct(t.sqlite, { price_minor: "1250.0" });
      expect(
        t.sqlite.prepare("SELECT typeof(price_minor) AS type, price_minor FROM products").get(),
      ).toEqual({ type: "integer", price_minor: 1250 });
    });

    it("un texto con un entero exacto se convierte en entero, como hace SQLite", () => {
      insertProduct(t.sqlite, { price_minor: "'1250'" });
      expect(t.sqlite.prepare("SELECT typeof(price_minor) AS type FROM products").get()).toEqual({
        type: "integer",
      });
    });

    it("moneda que core no soporta", () => {
      for (const currency of ["'XYZ'", "'usd'", "''"]) {
        expect(() => insertProduct(t.sqlite, { currency })).toThrow(/CHECK/);
      }
    });

    it("acepta todas las monedas de core (si sumas una, genera la migración)", () => {
      for (const [i, currency] of SUPPORTED_CURRENCIES.entries()) {
        insertProduct(t.sqlite, { id: `'p${i}'`, currency: `'${currency}'` });
      }
      expect(t.sqlite.prepare("SELECT count(*) AS n FROM products").get()).toEqual({
        n: SUPPORTED_CURRENCIES.length,
      });
    });

    it("unidad de venta desconocida", () => {
      expect(() => insertProduct(t.sqlite, { sale_unit: "'caja'" })).toThrow(/CHECK/);
    });

    it("activo distinto de 0 o 1", () => {
      expect(() => insertProduct(t.sqlite, { active: "2" })).toThrow(/CHECK/);
    });

    it("fechas que no son enteros", () => {
      expect(() => insertProduct(t.sqlite, { created_at: "'2026-12-02'" })).toThrow(/CHECK/);
    });

    it("dos configuraciones con la misma clave", () => {
      const insert = (id: string) =>
        t.sqlite.exec(
          `INSERT INTO settings (id, key, value, created_at, updated_at) VALUES ('${id}', 'country', 'VE', ${NOW}, ${NOW})`,
        );
      insert("s1");
      expect(() => insert("s2")).toThrow(/UNIQUE/);
    });
  });
});
