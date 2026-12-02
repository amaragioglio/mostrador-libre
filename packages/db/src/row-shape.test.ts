import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DuplicateColumnError, selectedColumnCount } from "./row-shape";
import { products, settings } from "./schema";
import { createTestDatabase, type TestDatabase } from "./sqlite.test-helper";

describe("selectedColumnCount", () => {
  it.each([
    ['select "id", "name" from "products"', 2],
    ['select "products"."id", "settings"."id" from "products" inner join "settings"', 2],
    ["select count(*), max(a, b) from t", 2],
    ["SELECT DISTINCT a, 'x, y' AS b, (select c, d from u) FROM t", 3],
    ["select 1", 1],
  ])("%s → %i", (query, expected) => {
    expect(selectedColumnCount(query)).toBe(expected);
  });

  it.each([
    "select * from t",
    'select "t".* from t',
    'insert into t values (1) returning "id"',
    "PRAGMA journal_mode",
  ])("no cuenta: %s", (query) => {
    expect(selectedColumnCount(query)).toBeUndefined();
  });
});

describe("columnas con el mismo nombre en un JOIN", () => {
  let t: TestDatabase;
  const now = new Date("2026-12-02T12:00:00.000Z");

  beforeEach(async () => {
    t = createTestDatabase();
    await t.db.insert(products).values({
      id: "p1",
      name: "Arroz",
      barcode: null,
      saleUnit: "unit",
      priceMinor: 1250,
      currency: "USD",
      createdAt: now,
      updatedAt: now,
    });
    await t.db
      .insert(settings)
      .values({ id: "s1", key: "featured", value: "p1", createdAt: now, updatedAt: now });
  });
  afterEach(() => t.close());

  it("el driver junta las dos columnas `id` en una sola clave (el problema)", () => {
    const row = t.sqlite
      .prepare('select "products"."id", "settings"."id" from products join settings')
      .get();
    expect(Object.keys(row ?? {})).toEqual(["id"]);
  });

  it("falla con un error claro en vez de correr los valores de lugar", async () => {
    const query = t.db.select().from(products).innerJoin(settings, eq(settings.value, products.id));
    // Drizzle envuelve el error del driver; el nuestro queda en `cause`.
    const error = await query.then(
      () => undefined,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(Error);
    const cause = (error as Error).cause;
    expect(cause).toBeInstanceOf(DuplicateColumnError);
    expect((cause as Error).message).toMatch(/alias/);
  });

  it("con alias distintos funciona", async () => {
    const rows = await t.db
      .select({
        productId: products.id,
        settingId: sql<string>`${settings.id}`.as("setting_id"),
        priceMinor: products.priceMinor,
      })
      .from(products)
      .innerJoin(settings, eq(settings.value, products.id));
    expect(rows).toEqual([{ productId: "p1", settingId: "s1", priceMinor: 1250 }]);
  });
});
