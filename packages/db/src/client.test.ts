import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDatabase,
  firstKeyword,
  InvalidSqlParamError,
  type SqlDriver,
  type SqlStatement,
} from "./client";
import { products, settings } from "./schema";
import { createTestDatabase, type TestDatabase } from "./sqlite.test-helper";

const now = new Date("2026-12-02T12:00:00.000Z");

function product(id: string, priceMinor: number) {
  return {
    id,
    name: `Producto ${id}`,
    barcode: null,
    saleUnit: "unit" as const,
    priceMinor,
    currency: "USD" as const,
    createdAt: now,
    updatedAt: now,
  };
}

/** Drizzle envuelve el error del driver: el nuestro queda en `cause`. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  return error instanceof Error && error.cause !== undefined ? error.cause : error;
}

/** Registra qué llega al driver, sin base detrás. */
function recordingDriver() {
  const calls: { select: [string, unknown[]][]; transaction: SqlStatement[][] } = {
    select: [],
    transaction: [],
  };
  const driver: SqlDriver = {
    select: vi.fn(async (query, params) => {
      calls.select.push([query, params]);
      return [];
    }),
    transaction: vi.fn(async (statements) => {
      calls.transaction.push(statements);
      return statements.map(() => []);
    }),
  };
  return { driver, calls, db: createDatabase(driver) };
}

describe("createDatabase: qué va por cada comando", () => {
  it("las consultas van por select (solo lectura)", async () => {
    const { db, calls } = recordingDriver();
    await db.select().from(products).where(eq(products.id, "p1"));
    expect(calls.select).toHaveLength(1);
    expect(calls.select[0]?.[1]).toEqual(["p1"]);
    expect(calls.transaction).toHaveLength(0);
  });

  it("cada escritura suelta es una transacción de una sentencia", async () => {
    const { db, calls } = recordingDriver();
    await db.insert(products).values(product("p1", 1250));
    expect(calls.select).toHaveLength(0);
    expect(calls.transaction).toHaveLength(1);
    expect(calls.transaction[0]).toHaveLength(1);
    expect(calls.transaction[0]?.[0]?.sql).toMatch(/^insert into "products"/);
  });

  it("un batch viaja entero en una sola transacción", async () => {
    const { db, calls } = recordingDriver();
    await db.batch([
      db.insert(products).values(product("p1", 1250)),
      db.insert(products).values(product("p2", 500)),
      db.update(products).set({ priceMinor: 600 }).where(eq(products.id, "p2")),
    ]);
    expect(calls.transaction).toHaveLength(1);
    expect(calls.transaction[0]?.map((s) => s.sql.split(" ")[0])).toEqual([
      "insert",
      "insert",
      "update",
    ]);
  });

  it("las fechas y booleanos llegan como enteros", async () => {
    const { db, calls } = recordingDriver();
    await db.insert(products).values({ ...product("p1", 1250), active: true });
    const params = calls.transaction[0]?.[0]?.params ?? [];
    expect(params).toContain(now.getTime());
    expect(params).toContain(1);
    expect(
      params.every((p) => p === null || typeof p !== "number" || Number.isSafeInteger(p)),
    ).toBe(true);
  });

  it.each([
    ["con decimales", 12.5],
    ["NaN", Number.NaN],
    ["infinito", Number.POSITIVE_INFINITY],
    ["mayor que 2^53 - 1", 2 ** 53],
    ["booleano", true],
  ])("rechaza un valor %s antes de llamar al driver", async (_name, value) => {
    const { db, driver } = recordingDriver();
    expect(await rejection(db.run(sql`select ${value}`))).toBeInstanceOf(InvalidSqlParamError);
    expect(
      await rejection(
        db.batch([
          db.insert(products).values(product("p1", 1)),
          db.update(products).set({ priceMinor: value as number }),
        ]),
      ),
    ).toBeInstanceOf(InvalidSqlParamError);
    expect(driver.select).not.toHaveBeenCalled();
    expect(driver.transaction).not.toHaveBeenCalled();
  });
});

describe("createDatabase con SQLite real", () => {
  let t: TestDatabase;
  beforeEach(() => {
    t = createTestDatabase();
  });
  afterEach(() => t.close());

  it("un batch que falla en el medio no deja nada guardado (regla 8)", async () => {
    const batch = (secondPrice: number) =>
      t.db.batch([
        t.db.insert(products).values(product("p1", 1250)),
        t.db.insert(products).values(product("p2", secondPrice)),
        t.db.insert(products).values(product("p3", 500)),
      ]);

    // Precio negativo: Zod lo frenaría antes; aquí se lo salta para probar la base.
    await expect(batch(-1)).rejects.toThrow(/CHECK constraint failed/);
    expect(await t.db.select().from(products)).toEqual([]);

    await batch(2400);
    expect(await t.db.$count(products)).toBe(3);
  });

  it("un batch devuelve lo que pide cada sentencia", async () => {
    const [inserted, all] = await t.db.batch([
      t.db.insert(products).values(product("p1", 1250)).returning({ id: products.id }),
      t.db.select({ id: products.id, price: products.priceMinor }).from(products),
    ]);
    expect(inserted).toEqual([{ id: "p1" }]);
    expect(all).toEqual([{ id: "p1", price: 1250 }]);
  });

  it("insert ... returning suelto devuelve la fila escrita", async () => {
    const row = await t.db
      .insert(products)
      .values(product("p1", 1250))
      .returning({ id: products.id })
      .get();
    expect(row).toEqual({ id: "p1" });
  });

  it("db.transaction de Drizzle no se puede usar: se rechaza el BEGIN suelto", async () => {
    const error = await rejection(
      t.db.transaction(async (tx) => {
        await tx.insert(products).values(product("p1", 1250));
      }),
    );
    expect(String(error)).toMatch(/controlar la transacción/);
    expect(await t.db.$count(products)).toBe(0);
  });

  it("dos columnas con el mismo nombre en un JOIN no se pisan", async () => {
    await t.db.insert(products).values(product("p1", 1250));
    await t.db
      .insert(settings)
      .values({ id: "s1", key: "featured", value: "p1", createdAt: now, updatedAt: now });

    const rows = await t.db
      .select()
      .from(products)
      .innerJoin(settings, eq(settings.value, products.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.products.id).toBe("p1");
    expect(rows[0]?.settings.id).toBe("s1");
  });

  it(".get() sin filas devuelve undefined", async () => {
    expect(await t.db.select().from(products).get()).toBeUndefined();
  });
});

describe("firstKeyword", () => {
  it("salta espacios y comentarios, como Rust", () => {
    expect(firstKeyword("  SELECT 1")).toBe("select");
    expect(firstKeyword("-- uno\n/* dos */\n\tWith x as (select 1) select * from x")).toBe("with");
    expect(firstKeyword("/* sin cerrar")).toBe("");
    expect(firstKeyword("")).toBe("");
  });
});
