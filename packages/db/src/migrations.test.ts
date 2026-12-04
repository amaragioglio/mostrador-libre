import { DatabaseSync } from "node:sqlite";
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

const EXCHANGE_RATE_COLUMNS = [
  "id",
  "from",
  "to",
  "rate",
  "effective_at",
  "created_at",
  "updated_at",
];

function insertExchangeRate(sqlite: DatabaseSync, overrides: Record<string, string> = {}) {
  const row: Record<string, string> = {
    id: "'r1'",
    from: "'USD'",
    to: "'VES'",
    rate: "'36.5'",
    effective_at: "'2026-12-01'",
    created_at: String(NOW),
    updated_at: String(NOW),
    ...overrides,
  };
  // `from` y `to` son palabras reservadas de SQLite: se escriben entre comillas.
  const columns = EXCHANGE_RATE_COLUMNS.map((name) => `"${name}"`).join(", ");
  const placeholders = EXCHANGE_RATE_COLUMNS.map((name) => row[name]).join(", ");
  sqlite.exec(`INSERT INTO exchange_rates (${columns}) VALUES (${placeholders})`);
}

describe("migraciones", () => {
  it("aplica el esquema base y las migraciones posteriores", () => {
    expect(migrations()[0]).toMatchObject({ version: 1, tag: "0000_esquema_base" });
    const tables = t.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row.name);
    expect(tables).toEqual([
      "exchange_rates",
      "products",
      "sale_lines",
      "sale_payments",
      "sales",
      "settings",
      "store_configuration",
      "users",
    ]);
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
    for (const table of [
      "exchange_rates",
      "products",
      "sale_lines",
      "sale_payments",
      "sales",
      "settings",
      "users",
    ]) {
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

    it("precio entero que JavaScript no lee exacto (mayor que 2^53 - 1)", () => {
      // Literal en el SQL, como lo escribiría alguien que se salta Zod y la revisión de Rust.
      expect(() => insertProduct(t.sqlite, { price_minor: "9007199254740993" })).toThrow(
        /CHECK constraint failed: products_price_minor_is_cents/,
      );
      insertProduct(t.sqlite, { price_minor: String(Number.MAX_SAFE_INTEGER) });
      expect(
        t.sqlite.prepare("SELECT CAST(price_minor AS TEXT) AS price FROM products").get(),
      ).toEqual({ price: "9007199254740991" });
    });

    it("un REAL sin decimales se guarda como entero (SQLite lo convierte al guardar)", () => {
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

  describe("tasa del día (migración 0004)", () => {
    it("exchange_rates tiene las columnas del issue", () => {
      expect(columns(t.sqlite, "exchange_rates")).toEqual([
        expect.objectContaining({ name: "id", type: "TEXT" }),
        expect.objectContaining({ name: "from", type: "TEXT" }),
        expect.objectContaining({ name: "to", type: "TEXT" }),
        expect.objectContaining({ name: "rate", type: "TEXT" }),
        expect.objectContaining({ name: "effective_at", type: "TEXT" }),
        expect.objectContaining({ name: "created_by", type: "TEXT" }),
        expect.objectContaining({ name: "created_at", type: "INTEGER" }),
        expect.objectContaining({ name: "updated_at", type: "INTEGER" }),
      ]);
    });

    it("la tasa tiene que ser texto decimal, nunca un float ni otro formato", () => {
      for (const rate of [
        "'36,5'",
        "'abc'",
        "'-1'",
        "'1e5'",
        "'.5'",
        "'36.'",
        "''",
        "'1.2.3'",
        "'0'",
        "'0.0'",
      ]) {
        expect(() => insertExchangeRate(t.sqlite, { rate })).toThrow(/CHECK/);
      }
      insertExchangeRate(t.sqlite, { rate: "'36.5'" });
      expect(
        t.sqlite.prepare("SELECT typeof(rate) AS type, rate FROM exchange_rates").get(),
      ).toEqual({ type: "text", rate: "36.5" });
      // Un número sin comillas cae a la afinidad TEXT y queda como "36.5", texto.
      insertExchangeRate(t.sqlite, { id: "'r2'", rate: "36.5" });
      expect(
        t.sqlite
          .prepare("SELECT typeof(rate) AS type, rate FROM exchange_rates WHERE id = 'r2'")
          .get(),
      ).toEqual({ type: "text", rate: "36.5" });
    });

    it("rechaza monedas no soportadas, iguales o vacías", () => {
      for (const [from, to] of [
        ["'XXX'", "'VES'"],
        ["'USD'", "'xxx'"],
        ["'USD'", "'USD'"],
        ["''", "'VES'"],
      ] as const) {
        expect(() => insertExchangeRate(t.sqlite, { from, to })).toThrow(/CHECK/);
      }
    });

    it("rechaza una vigencia que no es una fecha YYYY-MM-DD", () => {
      for (const date of ["'2026-12-1'", "'2026/12/01'", "'20261201'", "''"]) {
        expect(() => insertExchangeRate(t.sqlite, { effective_at: date })).toThrow(/CHECK/);
      }
      insertExchangeRate(t.sqlite, { effective_at: "'2026-12-01'" });
      expect(
        t.sqlite.prepare("SELECT typeof(effective_at) AS type FROM exchange_rates").get(),
      ).toEqual({ type: "text" });
    });

    it("la migración aplica sobre una base con datos de las versiones anteriores", () => {
      const sqlite = new DatabaseSync(":memory:");
      try {
        const all = migrations();
        const rateMigrationIndex = all.findIndex(
          (migration) => migration.tag === "0004_tasa_del_dia",
        );
        const last = all[rateMigrationIndex];
        for (const migration of all.slice(0, rateMigrationIndex)) sqlite.exec(migration.sql);
        insertProduct(sqlite, { barcode: "'7790070012345'" });
        sqlite.exec(last?.sql ?? "");
        expect(
          sqlite
            .prepare(
              "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'exchange_rates'",
            )
            .get(),
        ).toEqual({ name: "exchange_rates" });
      } finally {
        sqlite.close();
      }
    });
  });

  describe("código de barras único entre productos activos (migración 0001)", () => {
    const withBarcode = (id: string, barcode: string, active = "1") =>
      insertProduct(t.sqlite, { id: `'${id}'`, barcode: `'${barcode}'`, active });

    it("dos productos activos con el mismo código: la base lo rechaza", () => {
      withBarcode("p1", "7790070012345");
      expect(() => withBarcode("p2", "7790070012345")).toThrow(
        /UNIQUE constraint failed: products\.barcode/,
      );
    });

    it("uno activo y uno desactivado con el mismo código: se permite", () => {
      withBarcode("p1", "7790070012345", "0");
      withBarcode("p2", "7790070012345");
      withBarcode("p3", "7790070012345", "0");
      expect(t.sqlite.prepare("SELECT count(*) AS n FROM products").get()).toEqual({ n: 3 });
    });

    it("reactivar un producto cuyo código ya usa otro activo: la base lo rechaza", () => {
      withBarcode("p1", "7790070012345", "0");
      withBarcode("p2", "7790070012345");
      expect(() => t.sqlite.exec("UPDATE products SET active = 1 WHERE id = 'p1'")).toThrow(
        /UNIQUE/,
      );
    });

    it("muchos productos sin código: se permite", () => {
      insertProduct(t.sqlite, { id: "'p1'" });
      insertProduct(t.sqlite, { id: "'p2'" });
      expect(t.sqlite.prepare("SELECT count(*) AS n FROM products").get()).toEqual({ n: 2 });
    });

    it("las migraciones siguientes aplican sobre una base con la versión 1 y datos", () => {
      const sqlite = new DatabaseSync(":memory:");
      try {
        const [first, ...rest] = migrations();
        sqlite.exec(first?.sql ?? "");
        insertProduct(sqlite, { barcode: "'7790070012345'" });
        for (const migration of rest) sqlite.exec(migration.sql);
        expect(sqlite.prepare("SELECT id, barcode FROM products").all()).toEqual([
          { id: "p1", barcode: "7790070012345" },
        ]);
        const indexes = sqlite
          .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'products'")
          .all()
          .map((row) => row.name);
        expect(indexes).toContain("products_active_barcode_unique");
        expect(indexes).not.toContain("products_barcode_idx");
      } finally {
        sqlite.close();
      }
    });
  });
});
