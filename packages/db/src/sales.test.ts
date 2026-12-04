import {
  type CartInput,
  exchangeRate,
  type Product,
  type ProductInput,
  type SaleError,
} from "@mostrador-libre/core";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type SqlDriver } from "./client";
import { createProduct } from "./products";
import {
  getSale,
  listSalesByDay,
  SaleAlreadyVoidedError,
  type SaleInput,
  SaleNotFoundError,
  type SaleStockContext,
  type SaleStockMovements,
  saveSale,
  voidSale,
} from "./sales";
import { createTestDatabase, type TestDatabase } from "./sqlite.test-helper";

let t: TestDatabase;
let flour: Product;
let cheese: Product;

const CASHIER = "0193a000-0000-7000-8000-000000000001";
const OWNER = "0193a000-0000-7000-8000-000000000002";

function insertUser(id: string, name: string, role: "cashier" | "owner") {
  t.sqlite
    .prepare(
      "INSERT INTO users (id, name, role, pin_hash, created_at, updated_at) VALUES (?, ?, ?, 'hash', 0, 0)",
    )
    .run(id, name, role);
}

const flourInput: ProductInput = {
  name: "Harina 1 kg",
  barcode: null,
  saleUnit: "unit",
  price: { minor: 500, currency: "USD" },
};
const cheeseInput: ProductInput = {
  name: "Queso blanco",
  barcode: null,
  saleUnit: "kg",
  price: { minor: 800, currency: "USD" },
};

beforeEach(async () => {
  t = createTestDatabase();
  insertUser(CASHIER, "Ana", "cashier");
  insertUser(OWNER, "Dueño", "owner");
  flour = await createProduct(t.db, flourInput);
  cheese = await createProduct(t.db, cheeseInput);
});
afterEach(() => t.close());

// Fechas locales (no UTC): la venta se agrupa por el día del comercio.
const morning = new Date(2026, 11, 2, 9, 30);
const evening = new Date(2026, 11, 2, 21, 15);
const nextDay = new Date(2026, 11, 3, 8, 0);

// 1 USD = 36,5 Bs
const usdVes = exchangeRate({ from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-02" });

/** Total 10,00 USD: 1 harina (5,00) + 0,625 kg de queso (8,00 × 0,625 = 5,00). */
function cart(): CartInput {
  return {
    currency: "USD",
    lines: [
      {
        id: "pantalla-1",
        productId: flour.id,
        productName: flour.name,
        quantity: { milli: 1000, unit: "unit" },
        unitPrice: { minor: 500, currency: "USD" },
      },
      {
        id: "pantalla-2",
        productId: cheese.id,
        productName: cheese.name,
        quantity: { milli: 625, unit: "kg" },
        unitPrice: { minor: 800, currency: "USD" },
      },
    ],
  };
}

/** 4,00 USD en pago móvil en Bs (146,00 Bs) + 10,00 USD en efectivo: vuelto 4,00 USD. */
function mixedSale(): SaleInput {
  return {
    cart: cart(),
    payments: [
      { method: "mobile_payment", amount: { minor: 14600, currency: "VES" }, exchangeRate: usdVes },
      { method: "cash", amount: { minor: 1000, currency: "USD" } },
    ],
  };
}

function exactSale(): SaleInput {
  return { cart: cart(), payments: [{ method: "cash", amount: { minor: 1000, currency: "USD" } }] };
}

function count(table: string): number {
  const row = t.sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number };
  return row.n;
}

function expectNothingSaved() {
  expect([count("sales"), count("sale_lines"), count("sale_payments")]).toEqual([0, 0, 0]);
}

describe("saveSale", () => {
  it("guarda encabezado, líneas y pagos con dinero en centavos y cantidades en milésimas", async () => {
    const saved = await saveSale(t.db, mixedSale(), { soldBy: CASHIER }, morning);

    expect(saved.saleDate).toBe("2026-12-02");
    expect(saved.soldBy).toBe(CASHIER);
    expect(saved.void).toBeNull();
    expect(saved.sale.total).toEqual({ minor: 1000, currency: "USD" });
    expect(saved.sale.paid).toEqual({ minor: 1400, currency: "USD" });
    expect(saved.sale.change).toEqual({
      amount: { minor: 400, currency: "USD" },
      exchangeRate: null,
    });

    expect(
      t.sqlite
        .prepare(
          "SELECT sale_date, currency, total_minor, paid_minor, change_minor, change_currency, change_rate, sold_by, voided_at FROM sales",
        )
        .all(),
    ).toEqual([
      {
        sale_date: "2026-12-02",
        currency: "USD",
        total_minor: 1000,
        paid_minor: 1400,
        change_minor: 400,
        change_currency: "USD",
        change_rate: null,
        sold_by: CASHIER,
        voided_at: null,
      },
    ]);
    expect(
      t.sqlite
        .prepare(
          "SELECT position, product_id, product_name, quantity_milli, unit, unit_price_minor, line_total_minor FROM sale_lines ORDER BY position",
        )
        .all(),
    ).toEqual([
      {
        position: 0,
        product_id: flour.id,
        product_name: "Harina 1 kg",
        quantity_milli: 1000,
        unit: "unit",
        unit_price_minor: 500,
        line_total_minor: 500,
      },
      {
        position: 1,
        product_id: cheese.id,
        product_name: "Queso blanco",
        quantity_milli: 625,
        unit: "kg",
        unit_price_minor: 800,
        line_total_minor: 500,
      },
    ]);
  });

  it("guarda cada pago por separado con su moneda, su tasa y cuánto valió", async () => {
    await saveSale(t.db, mixedSale(), { soldBy: CASHIER }, morning);
    expect(
      t.sqlite
        .prepare(
          "SELECT position, method, amount_minor, currency, rate_from, rate_to, rate, typeof(rate) AS rate_type, rate_effective_at, value_minor FROM sale_payments ORDER BY position",
        )
        .all(),
    ).toEqual([
      {
        position: 0,
        method: "mobile_payment",
        amount_minor: 14600,
        currency: "VES",
        rate_from: "USD",
        rate_to: "VES",
        rate: "36.5",
        rate_type: "text",
        rate_effective_at: "2026-12-02",
        value_minor: 400,
      },
      {
        position: 1,
        method: "cash",
        amount_minor: 1000,
        currency: "USD",
        rate_from: null,
        rate_to: null,
        rate: null,
        rate_type: "null",
        rate_effective_at: null,
        value_minor: 1000,
      },
    ]);
  });

  it("guarda el vuelto en otra moneda con su tasa", async () => {
    // Paga 400 Bs por 10 USD (= 365 Bs): vuelto 35,00 Bs.
    await saveSale(
      t.db,
      {
        cart: cart(),
        payments: [
          { method: "cash", amount: { minor: 40000, currency: "VES" }, exchangeRate: usdVes },
        ],
        changeCurrency: "VES",
        changeExchangeRate: usdVes,
      },
      { soldBy: CASHIER },
      morning,
    );
    expect(
      t.sqlite
        .prepare(
          "SELECT change_minor, change_currency, change_rate_from, change_rate_to, change_rate, change_rate_effective_at FROM sales",
        )
        .get(),
    ).toEqual({
      change_minor: 3500,
      change_currency: "VES",
      change_rate_from: "USD",
      change_rate_to: "VES",
      change_rate: "36.5",
      change_rate_effective_at: "2026-12-02",
    });
  });

  it("usa UUID v7 en la venta, cada línea y cada pago (no los ids de la pantalla)", async () => {
    const saved = await saveSale(t.db, mixedSale(), { soldBy: CASHIER }, morning);
    const ids = [
      ...t.sqlite.prepare("SELECT id FROM sales").all(),
      ...t.sqlite.prepare("SELECT id FROM sale_lines").all(),
      ...t.sqlite.prepare("SELECT id FROM sale_payments").all(),
    ].map((row) => row.id as string);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(Number.parseInt(id.replace(/-/g, "").slice(0, 12), 16)).toBe(morning.getTime());
    }
    expect(saved.sale.lines.map((line) => line.id)).not.toContain("pantalla-1");
  });

  it("lo guardado se lee igual que lo que devolvió saveSale", async () => {
    const saved = await saveSale(t.db, mixedSale(), { soldBy: CASHIER }, morning);
    expect(await getSale(t.db, saved.id)).toEqual(saved);
  });

  it("valida con core antes de escribir: un pago que no cubre el total no guarda nada", async () => {
    const short: SaleInput = {
      cart: cart(),
      payments: [{ method: "cash", amount: { minor: 999, currency: "USD" } }],
    };
    await expect(saveSale(t.db, short, { soldBy: CASHIER }, morning)).rejects.toMatchObject({
      code: "INSUFFICIENT_PAYMENT",
    } satisfies Partial<SaleError>);
    await expect(
      saveSale(t.db, { ...exactSale(), cart: { currency: "USD", lines: [] } }, { soldBy: CASHIER }),
    ).rejects.toMatchObject({ code: "EMPTY_CART" });
    await expect(saveSale(t.db, exactSale(), { soldBy: " " })).rejects.toThrow(/soldBy/);
    expectNothingSaved();
  });

  it("un precio con decimales no llega a la base", async () => {
    const input = exactSale();
    const [line] = input.cart.lines;
    const broken: SaleInput = {
      ...input,
      cart: { ...input.cart, lines: [{ ...line, unitPrice: { minor: 4.99, currency: "USD" } }] },
    } as SaleInput;
    await expect(saveSale(t.db, broken, { soldBy: CASHIER })).rejects.toThrow();
    expectNothingSaved();
  });
});

describe("saveSale: una venta se guarda entera o no se guarda (regla 8)", () => {
  it("manda la venta entera en una sola llamada a db_transaction", async () => {
    const calls: number[] = [];
    const counting: SqlDriver = {
      select: (sql, params) => t.driver.select(sql, params),
      transaction: (statements) => {
        calls.push(statements.length);
        return t.driver.transaction(statements);
      },
    };
    await saveSale(createDatabase(counting), mixedSale(), { soldBy: CASHIER }, morning);
    // 1 encabezado + 2 líneas + 2 pagos, en una sola transacción.
    expect(calls).toEqual([5]);
  });

  it("si falla una sentencia a mitad de camino, no queda nada (probado en cada posición)", async () => {
    // Una sentencia que solo falla si lo anterior ya se escribió dentro de la
    // transacción: abs(-2^63) desborda. Así la prueba demuestra que la falla
    // fue *después* de escribir parte de la venta, y que igual no quedó nada.
    const failAfterWriting = (table: string) =>
      `SELECT CASE WHEN (SELECT count(*) FROM ${table}) > 0 THEN abs(-9223372036854775808) END`;

    for (let failAt = 1; failAt <= 5; failAt++) {
      const failing: SqlDriver = {
        select: (sql, params) => t.driver.select(sql, params),
        transaction: (statements) => {
          const injected = [...statements];
          injected.splice(failAt, 0, { sql: failAfterWriting("sales"), params: [] });
          return t.driver.transaction(injected);
        },
      };
      await expect(
        saveSale(createDatabase(failing), mixedSale(), { soldBy: CASHIER }, morning),
      ).rejects.toThrow(/overflow/);
      expectNothingSaved();
    }

    // La misma venta, sin la falla, entra entera.
    await saveSale(t.db, mixedSale(), { soldBy: CASHIER }, morning);
    expect([count("sales"), count("sale_lines"), count("sale_payments")]).toEqual([1, 2, 2]);
  });

  it("un producto que no existe frena la venta entera después de escribir el encabezado", async () => {
    const input = mixedSale();
    const [first, second] = input.cart.lines;
    const ghost = { ...second, productId: "0193a000-0000-7000-8000-00000000dead" };
    await expect(
      saveSale(t.db, { ...input, cart: { ...input.cart, lines: [first, ghost] } } as SaleInput, {
        soldBy: CASHIER,
      }),
    ).rejects.toThrow(/FOREIGN KEY/);
    expectNothingSaved();
  });

  it("un cajero que no existe tampoco guarda nada", async () => {
    await expect(
      saveSale(t.db, exactSale(), { soldBy: "0193a000-0000-7000-8000-00000000beef" }),
    ).rejects.toThrow(/FOREIGN KEY/);
    expectNothingSaved();
  });
});

describe("movimientos de stock (interfaz para #37)", () => {
  function recorder(failOn?: "sale" | "void") {
    const seen: { kind: "sale" | "void"; context: SaleStockContext }[] = [];
    // Hasta #37 no existe `stock_movements`: se usa una tabla de prueba.
    t.sqlite.exec("CREATE TABLE test_stock (sale_line_id TEXT PRIMARY KEY, milli INTEGER)");
    const statementsFor = (kind: "sale" | "void", context: SaleStockContext) => {
      seen.push({ kind, context });
      const sign = kind === "sale" ? -1 : 1;
      const insert = (lineId: string, milli: number) =>
        t.db.run(sql.raw(`INSERT INTO test_stock VALUES ('${kind}:${lineId}', ${sign * milli})`));
      const statements = context.lines.map((line) => insert(line.saleLineId, line.quantity.milli));
      // Fallar en el último movimiento: la venta ya está escrita en la transacción.
      if (failOn === kind) statements.push(insert(context.lines[0]?.saleLineId ?? "", 0));
      return statements;
    };
    const movements: SaleStockMovements = {
      forSale: (_db, context) => statementsFor("sale", context),
      forVoid: (_db, context) => statementsFor("void", context),
    };
    return { movements, seen };
  }

  it("forSale recibe cada línea guardada y sus sentencias van en la misma transacción", async () => {
    const { movements, seen } = recorder();
    const saved = await saveSale(
      t.db,
      mixedSale(),
      { soldBy: CASHIER, stockMovements: movements },
      morning,
    );
    expect(seen).toEqual([
      {
        kind: "sale",
        context: {
          saleId: saved.id,
          userId: CASHIER,
          at: morning,
          lines: [
            {
              saleLineId: saved.sale.lines[0]?.id,
              productId: flour.id,
              quantity: { milli: 1000, unit: "unit" },
            },
            {
              saleLineId: saved.sale.lines[1]?.id,
              productId: cheese.id,
              quantity: { milli: 625, unit: "kg" },
            },
          ],
        },
      },
    ]);
    expect(t.sqlite.prepare("SELECT milli FROM test_stock ORDER BY milli").all()).toEqual([
      { milli: -1000 },
      { milli: -625 },
    ]);
  });

  it("si falla un movimiento de stock, la venta no se guarda", async () => {
    const { movements } = recorder("sale");
    await expect(
      saveSale(t.db, mixedSale(), { soldBy: CASHIER, stockMovements: movements }, morning),
    ).rejects.toThrow(/UNIQUE/);
    expectNothingSaved();
    expect(count("test_stock")).toBe(0);
  });

  it("anular devuelve el stock en la misma transacción; si falla, la venta sigue vigente", async () => {
    const { movements } = recorder("void");
    const saved = await saveSale(t.db, mixedSale(), { soldBy: CASHIER }, morning);
    await expect(
      voidSale(
        t.db,
        saved.id,
        { voidedBy: OWNER, reason: "Error" },
        { stockMovements: movements },
        evening,
      ),
    ).rejects.toThrow(/UNIQUE/);
    expect((await getSale(t.db, saved.id))?.void).toBeNull();
    expect(count("test_stock")).toBe(0);
  });
});

describe("voidSale", () => {
  it("registra quién, cuándo y por qué, y no borra nada", async () => {
    const saved = await saveSale(t.db, mixedSale(), { soldBy: CASHIER }, morning);
    const voided = await voidSale(
      t.db,
      saved.id,
      { voidedBy: OWNER, reason: "  Cobró dos veces  " },
      {},
      evening,
    );

    expect(voided.void).toEqual({ voidedAt: evening, voidedBy: OWNER, reason: "Cobró dos veces" });
    expect(voided.updatedAt).toEqual(evening);
    expect(voided.sale).toEqual(saved.sale);
    expect(await getSale(t.db, saved.id)).toEqual(voided);
    expect([count("sales"), count("sale_lines"), count("sale_payments")]).toEqual([1, 2, 2]);
  });

  it("exige motivo", async () => {
    const saved = await saveSale(t.db, exactSale(), { soldBy: CASHIER }, morning);
    await expect(voidSale(t.db, saved.id, { voidedBy: OWNER, reason: "   " })).rejects.toThrow(
      /motivo/,
    );
    expect((await getSale(t.db, saved.id))?.void).toBeNull();
  });

  it("no anula dos veces ni anula una venta que no existe", async () => {
    const saved = await saveSale(t.db, exactSale(), { soldBy: CASHIER }, morning);
    await voidSale(t.db, saved.id, { voidedBy: OWNER, reason: "Error" }, {}, evening);
    await expect(
      voidSale(t.db, saved.id, { voidedBy: OWNER, reason: "Otra vez" }),
    ).rejects.toBeInstanceOf(SaleAlreadyVoidedError);
    await expect(
      voidSale(t.db, "0193a000-0000-7000-8000-000000000404", { voidedBy: OWNER, reason: "x" }),
    ).rejects.toBeInstanceOf(SaleNotFoundError);
    expect((await getSale(t.db, saved.id))?.void?.reason).toBe("Error");
  });

  it("dos anulaciones al mismo tiempo: una entra y la otra se rechaza", async () => {
    const saved = await saveSale(t.db, exactSale(), { soldBy: CASHIER }, morning);
    // Si las dos leen la venta vigente antes de escribir, el trigger frena a la segunda.
    const results = await Promise.allSettled([
      voidSale(t.db, saved.id, { voidedBy: OWNER, reason: "Primera" }, {}, evening),
      voidSale(t.db, saved.id, { voidedBy: CASHIER, reason: "Segunda" }, {}, evening),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const rejected = results.find((r) => r.status === "rejected");
    expect(rejected?.status === "rejected" && rejected.reason).toBeInstanceOf(
      SaleAlreadyVoidedError,
    );
  });
});

describe("la base no deja borrar ni reescribir ventas (regla 6)", () => {
  let saleId: string;
  beforeEach(async () => {
    saleId = (await saveSale(t.db, mixedSale(), { soldBy: CASHIER }, morning)).id;
  });

  it.each([
    ["DELETE FROM sales", /se anula/],
    ["DELETE FROM sale_lines", /no se borra/],
    ["DELETE FROM sale_payments", /no se borra/],
    ["UPDATE sale_lines SET quantity_milli = 1", /no se modifica/],
    ["UPDATE sale_payments SET amount_minor = 1", /no se modifica/],
    ["UPDATE sales SET total_minor = 1", /solo se registra su anulación/],
    ["UPDATE sales SET updated_at = 1", /solo se registra su anulación/],
  ])("%s", (statement, message) => {
    expect(() => t.sqlite.exec(statement)).toThrow(message);
    expect([count("sales"), count("sale_lines"), count("sale_payments")]).toEqual([1, 2, 2]);
  });

  // Revisión de Codex en #59: el DELETE implícito de REPLACE no dispara los
  // triggers de DELETE sin recursive_triggers (apagado, como en el escritor de Rust).
  it.each([
    [
      "REPLACE de líneas por id",
      "INSERT OR REPLACE INTO sale_lines SELECT id, sale_id, position, product_id, product_name, quantity_milli, unit, 1, 1, NULL, created_at FROM sale_lines",
      /línea de venta no se reemplaza/,
    ],
    [
      "REPLACE de pagos por id",
      "REPLACE INTO sale_payments SELECT id, sale_id, position, method, 1, currency, rate_from, rate_to, rate, rate_effective_at, 1, created_at FROM sale_payments",
      /pago de venta no se reemplaza/,
    ],
    [
      "REPLACE del encabezado por id",
      "INSERT OR REPLACE INTO sales SELECT id, sale_date, currency, 1, 1, NULL, NULL, NULL, NULL, NULL, NULL, sold_by, NULL, NULL, NULL, created_at, updated_at FROM sales",
      /venta guardada no se reemplaza/,
    ],
    [
      "REPLACE de una línea por (venta, posición) con otro id",
      "INSERT OR REPLACE INTO sale_lines SELECT 'otra-' || id, sale_id, position, product_id, product_name, quantity_milli, unit, 1, 1, NULL, created_at FROM sale_lines",
      /línea de venta no se reemplaza/,
    ],
    [
      "REPLACE de un pago por (venta, posición) con otro id",
      "INSERT OR REPLACE INTO sale_payments SELECT 'otro-' || id, sale_id, position, method, 1, currency, rate_from, rate_to, rate, rate_effective_at, 1, created_at FROM sale_payments",
      /pago de venta no se reemplaza/,
    ],
    [
      "upsert de una línea",
      "INSERT INTO sale_lines SELECT * FROM sale_lines WHERE true ON CONFLICT(id) DO UPDATE SET unit_price_minor = 1, line_total_minor = 1",
      /no se reemplaza|no se modifica/,
    ],
    [
      "upsert del encabezado",
      "INSERT INTO sales SELECT * FROM sales WHERE true ON CONFLICT(id) DO UPDATE SET total_minor = 1, paid_minor = 1",
      /no se reemplaza|solo se registra su anulación/,
    ],
  ])("%s", (_name, statement, message) => {
    const snapshot = () => ({
      sales: t.sqlite.prepare("SELECT * FROM sales ORDER BY id").all(),
      lines: t.sqlite.prepare("SELECT * FROM sale_lines ORDER BY id").all(),
      payments: t.sqlite.prepare("SELECT * FROM sale_payments ORDER BY id").all(),
    });
    const before = snapshot();
    expect(() => t.sqlite.exec(statement)).toThrow(message);
    expect(snapshot()).toEqual(before);
  });

  it("una venta nueva con ids nuevos sigue entrando (los triggers solo frenan choques)", async () => {
    await saveSale(t.db, mixedSale(), { soldBy: CASHIER }, morning);
    expect([count("sales"), count("sale_lines"), count("sale_payments")]).toEqual([2, 4, 4]);
  });

  it("una anulación no se deshace ni se cambia", async () => {
    await voidSale(t.db, saleId, { voidedBy: OWNER, reason: "Error" }, {}, evening);
    // Deshacerla choca con dos triggers; SQLite no fija cuál corre primero.
    expect(() =>
      t.sqlite.exec("UPDATE sales SET voided_at = NULL, voided_by = NULL, void_reason = NULL"),
    ).toThrow(/ya está anulada|solo se registra su anulación/);
    expect(() => t.sqlite.exec("UPDATE sales SET void_reason = 'Otro motivo'")).toThrow(
      /ya está anulada/,
    );
    expect((await getSale(t.db, saleId))?.void?.reason).toBe("Error");
  });

  it("anular a mano exige quién y por qué (CHECK)", () => {
    expect(() => t.sqlite.exec("UPDATE sales SET voided_at = 1")).toThrow(/sales_void_is_complete/);
    expect(() =>
      t.sqlite.exec(`UPDATE sales SET voided_at = 1, voided_by = '${OWNER}', void_reason = ' '`),
    ).toThrow(/sales_void_is_complete/);
  });

  it("rechaza dinero con decimales o cantidades fuera de rango aunque se salten la validación", () => {
    const line = (overrides: string) =>
      `INSERT INTO sale_lines (id, sale_id, position, product_id, product_name, quantity_milli, unit, unit_price_minor, line_total_minor, created_at)
       SELECT 'x', '${saleId}', 9, '${flour.id}', 'Harina', ${overrides}, 0`;
    expect(() => t.sqlite.exec(line("1000, 'unit', 4.99, 499"))).toThrow(/CHECK/);
    expect(() => t.sqlite.exec(line("0, 'unit', 499, 0"))).toThrow(/CHECK/);
    expect(() => t.sqlite.exec(line("1.5, 'unit', 499, 499"))).toThrow(/CHECK/);
    expect(() =>
      t.sqlite.exec(
        `INSERT INTO sale_payments (id, sale_id, position, method, amount_minor, currency, rate, value_minor, created_at)
         VALUES ('y', '${saleId}', 9, 'cash', 100, 'VES', '36.5', 3, 0)`,
      ),
    ).toThrow(/sale_payments_rate_is_valid/);
  });
});

// Revisión de Codex en #59: con una columna de la tasa en NULL, el CHECK daba
// NULL (válido para SQLite) y después getSale fallaba al leer esa tasa.
describe("una tasa guardada lleva sus cuatro columnas (CHECK)", () => {
  let saleId: string;
  beforeEach(async () => {
    saleId = (await saveSale(t.db, mixedSale(), { soldBy: CASHIER }, morning)).id;
  });

  const rate = {
    from: "'USD'",
    to: "'VES'",
    rate: "'36.5'",
    effectiveAt: "'2026-12-03'",
  };
  type RateColumns = typeof rate;
  const missing = (Object.keys(rate) as (keyof RateColumns)[]).map(
    (column) => [column, { ...rate, [column]: "NULL" }] as const,
  );

  function payment(id: string, position: number, r: RateColumns) {
    return `INSERT INTO sale_payments (id, sale_id, position, method, amount_minor, currency, rate_from, rate_to, rate, rate_effective_at, value_minor, created_at)
      VALUES ('${id}', '${saleId}', ${position}, 'cash', 3650, 'VES', ${r.from}, ${r.to}, ${r.rate}, ${r.effectiveAt}, 100, 0)`;
  }
  function changeSale(id: string, r: RateColumns) {
    return `INSERT INTO sales (id, sale_date, currency, total_minor, paid_minor, change_minor, change_currency, change_rate_from, change_rate_to, change_rate, change_rate_effective_at, sold_by, created_at, updated_at)
      VALUES ('${id}', '2026-12-03', 'USD', 500, 600, 3650, 'VES', ${r.from}, ${r.to}, ${r.rate}, ${r.effectiveAt}, '${CASHIER}', 0, 0)`;
  }

  it("con las cuatro columnas, el pago y el vuelto entran", () => {
    t.sqlite.exec(payment("completo", 8, rate));
    t.sqlite.exec(changeSale("con-vuelto", rate));
    expect([count("sales"), count("sale_payments")]).toEqual([2, 3]);
  });

  it.each(missing)("un pago sin %s se rechaza", (_column, r) => {
    expect(() => t.sqlite.exec(payment("incompleto", 8, r))).toThrow(/sale_payments_rate_is_valid/);
    expect(count("sale_payments")).toBe(2);
  });

  it.each(missing)("un vuelto sin %s se rechaza", (_column, r) => {
    expect(() => t.sqlite.exec(changeSale("incompleta", r))).toThrow(/sales_change_rate_is_valid/);
    expect(count("sales")).toBe(1);
  });
});

// Revisión de Codex en #59 (segunda): igual que con las tasas, `change_currency
// in (...)` con NULL daba NULL y el CHECK dejaba pasar un vuelto sin moneda, que
// después la lectura descartaba.
describe("el vuelto lleva importe y moneda juntos (CHECK)", () => {
  function sale(id: string, changeMinor: string, changeCurrency: string) {
    return `INSERT INTO sales (id, sale_date, currency, total_minor, paid_minor, change_minor, change_currency, sold_by, created_at, updated_at)
      VALUES ('${id}', '2026-12-04', 'USD', 500, 600, ${changeMinor}, ${changeCurrency}, '${CASHIER}', 0, 0)`;
  }

  it("rechaza un importe sin moneda", () => {
    expect(() => t.sqlite.exec(sale("sin-moneda", "100", "NULL"))).toThrow(/sales_change_is_valid/);
    expect(count("sales")).toBe(0);
  });

  it("rechaza una moneda sin importe", () => {
    expect(() => t.sqlite.exec(sale("sin-importe", "NULL", "'USD'"))).toThrow(
      /sales_change_is_valid/,
    );
    expect(count("sales")).toBe(0);
  });

  it("acepta vuelto con importe y moneda, y sin vuelto", async () => {
    t.sqlite.exec(sale("con-vuelto", "100", "'USD'"));
    t.sqlite.exec(sale("justo", "NULL", "NULL"));
    expect((await getSale(t.db, "con-vuelto"))?.sale.change).toEqual({
      amount: { minor: 100, currency: "USD" },
      exchangeRate: null,
    });
    expect((await getSale(t.db, "justo"))?.sale.change).toBeNull();
  });
});

// Comentario del manager en #59: una etiqueta de balanza con importe (#62) cobra
// un total fijo. Si no se guarda, al leer se recalcula precio × peso.
describe("total fijo de una línea (fixed_total_minor)", () => {
  /** 0,625 kg de queso a 8,00 son 5,00, pero la etiqueta dice 4,99. */
  function labelSale(): SaleInput {
    const base = cart();
    const [first, second] = base.lines;
    if (!first || !second) throw new Error("carrito de prueba incompleto");
    return {
      cart: {
        ...base,
        lines: [first, { ...second, fixedTotal: { minor: 499, currency: "USD" } }],
      },
      payments: [{ method: "cash", amount: { minor: 999, currency: "USD" } }],
    };
  }

  it("se guarda y la lectura lo reconstruye, sin recalcular precio × peso", async () => {
    const saved = await saveSale(t.db, labelSale(), { soldBy: CASHIER }, morning);
    expect(saved.sale.total).toEqual({ minor: 999, currency: "USD" });

    expect(
      t.sqlite
        .prepare(
          "SELECT position, line_total_minor, fixed_total_minor FROM sale_lines ORDER BY position",
        )
        .all(),
    ).toEqual([
      { position: 0, line_total_minor: 500, fixed_total_minor: null },
      { position: 1, line_total_minor: 499, fixed_total_minor: 499 },
    ]);

    const read = await getSale(t.db, saved.id);
    expect(read).toEqual(saved);
    expect(read?.sale.lines[1]?.fixedTotal).toEqual({ minor: 499, currency: "USD" });
    expect(read?.sale.lines[0]).not.toHaveProperty("fixedTotal");
  });

  it("una línea sin total fijo guarda NULL", async () => {
    await saveSale(t.db, exactSale(), { soldBy: CASHIER }, morning);
    expect(t.sqlite.prepare("SELECT fixed_total_minor FROM sale_lines").all()).toEqual([
      { fixed_total_minor: null },
      { fixed_total_minor: null },
    ]);
  });

  it.each([
    ["negativo", "-1, 0"],
    ["con decimales", "4.99, 5"],
    ["distinto del importe de la línea", "499, 500"],
  ])("la base rechaza un total fijo %s", async (_name, values) => {
    const saleId = (await saveSale(t.db, exactSale(), { soldBy: CASHIER }, morning)).id;
    const [fixed, total] = values.split(", ");
    expect(() =>
      t.sqlite.exec(
        `INSERT INTO sale_lines (id, sale_id, position, product_id, product_name, quantity_milli, unit, unit_price_minor, line_total_minor, fixed_total_minor, created_at)
         VALUES ('x', '${saleId}', 9, '${cheese.id}', 'Queso', 625, 'kg', 800, ${total}, ${fixed}, 0)`,
      ),
    ).toThrow(/sale_lines_fixed_total_is_valid/);
    expect(count("sale_lines")).toBe(2);
  });
});

describe("listSalesByDay", () => {
  it("devuelve las ventas del día local en orden, con las anuladas marcadas", async () => {
    const late = await saveSale(t.db, exactSale(), { soldBy: CASHIER }, evening);
    const early = await saveSale(t.db, mixedSale(), { soldBy: CASHIER }, morning);
    const tomorrow = await saveSale(t.db, exactSale(), { soldBy: OWNER }, nextDay);
    await voidSale(t.db, late.id, { voidedBy: OWNER, reason: "Error" }, {}, nextDay);

    const today = await listSalesByDay(t.db, "2026-12-02");
    expect(today.map((s) => s.id)).toEqual([early.id, late.id]);
    expect(today[0]).toEqual(early);
    expect(today[1]?.void).toEqual({ voidedAt: nextDay, voidedBy: OWNER, reason: "Error" });
    expect(today[1]?.sale.lines).toHaveLength(2);
    expect(today[1]?.sale.payments).toHaveLength(1);

    expect((await listSalesByDay(t.db, nextDay)).map((s) => s.id)).toEqual([tomorrow.id]);
    expect(await listSalesByDay(t.db, "2026-12-04")).toEqual([]);
  });

  it("usa el índice por día", () => {
    const plan = t.sqlite
      .prepare("EXPLAIN QUERY PLAN SELECT * FROM sales WHERE sale_date = ? ORDER BY created_at")
      .all("2026-12-02")
      .map((row) => row.detail);
    expect(plan.join(" ")).toMatch(/sales_sale_date_idx/);
  });

  it("rechaza un día mal escrito", async () => {
    await expect(listSalesByDay(t.db, "2/12/2026")).rejects.toThrow(/YYYY-MM-DD/);
  });

  it("los montos son los guardados, no recalculados", async () => {
    await saveSale(t.db, mixedSale(), { soldBy: CASHIER }, morning);
    // Solo para la prueba: se saca el trigger para simular un total que hoy se
    // calcularía distinto. Lo leído es lo que se cobró, no un recálculo.
    t.sqlite.exec("DROP TRIGGER sales_only_void; UPDATE sales SET total_minor = 999");
    const [read] = await listSalesByDay(t.db, morning);
    expect(read?.sale.total).toEqual({ minor: 999, currency: "USD" });
    expect(read?.sale.paid).toEqual({ minor: 1400, currency: "USD" });
    expect(read?.sale.payments[0]?.exchangeRate).toEqual(usdVes);
  });
});
