import { type ExchangeRate, exchangeRate } from "@mostrador-libre/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getExchangeRateForDate, saveExchangeRate, toLocalIsoDate } from "./exchange-rates";
import { createTestDatabase, type TestDatabase } from "./sqlite.test-helper";

let t: TestDatabase;
beforeEach(() => {
  t = createTestDatabase();
});
afterEach(() => t.close());

const created = new Date("2026-12-02T12:00:00.000Z");

const usdVes: ExchangeRate = exchangeRate({
  from: "USD",
  to: "VES",
  rate: "36.5",
  effectiveAt: "2026-12-01",
});

describe("saveExchangeRate", () => {
  it("guarda la tasa y la devuelve con los tipos de core", async () => {
    const saved = await saveExchangeRate(
      t.db,
      { from: "USD", to: "VES", rate: "36.50000", effectiveAt: "2026-12-01" },
      {},
      created,
    );

    expect(saved).toMatchObject({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      exchangeRate: usdVes,
      createdBy: null,
      createdAt: created,
      updatedAt: created,
    });
  });

  it("el id es un UUID v7 con la hora de creación", async () => {
    const { id } = await saveExchangeRate(
      t.db,
      { from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-01" },
      {},
      created,
    );
    expect(id[14]).toBe("7");
    expect(Number.parseInt(id.replace(/-/g, "").slice(0, 12), 16)).toBe(created.getTime());
  });

  it("guarda la tasa como texto decimal y la vigencia como fecha texto", async () => {
    await saveExchangeRate(
      t.db,
      { from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-01" },
      {},
      created,
    );
    expect(
      t.sqlite
        .prepare(
          "SELECT typeof(rate) AS rate_type, rate, typeof(effective_at) AS date_type, effective_at, created_by FROM exchange_rates",
        )
        .get(),
    ).toEqual({
      rate_type: "text",
      rate: "36.5",
      date_type: "text",
      effective_at: "2026-12-01",
      created_by: null,
    });
  });

  it("guarda quién la cargó si se informa", async () => {
    const saved = await saveExchangeRate(
      t.db,
      { from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-01" },
      { createdBy: "ana" },
      created,
    );
    expect(saved.createdBy).toBe("ana");
  });

  it("valida con core y no escribe nada si el dato es inválido", async () => {
    await expect(
      saveExchangeRate(t.db, { from: "USD", to: "VES", rate: "36,5", effectiveAt: "2026-12-01" }),
    ).rejects.toThrow();
    await expect(
      saveExchangeRate(t.db, { from: "USD", to: "VES", rate: "0", effectiveAt: "2026-12-01" }),
    ).rejects.toThrow();
    await expect(
      saveExchangeRate(t.db, { from: "USD", to: "VES", rate: "36.5", effectiveAt: "ayer" }),
    ).rejects.toThrow();
    await expect(
      saveExchangeRate(t.db, { from: "USD", to: "USD", rate: "1", effectiveAt: "2026-12-01" }),
    ).rejects.toThrow();
    await expect(
      saveExchangeRate(t.db, { from: "USD", to: "XXX", rate: "1", effectiveAt: "2026-12-01" }),
    ).rejects.toThrow();
    expect(t.sqlite.prepare("SELECT count(*) AS n FROM exchange_rates").get()).toEqual({ n: 0 });
  });
});

describe("getExchangeRateForDate", () => {
  it("devuelve undefined si no hay ninguna tasa vigente", async () => {
    expect(await getExchangeRateForDate(t.db, "USD", "VES", new Date(2026, 11, 2))).toBeUndefined();
  });

  it("devuelve la tasa más reciente con vigencia menor o igual a la fecha", async () => {
    await saveExchangeRate(
      t.db,
      { from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-01" },
      {},
      created,
    );
    await saveExchangeRate(
      t.db,
      { from: "USD", to: "VES", rate: "37", effectiveAt: "2026-12-03" },
      {},
      created,
    );

    const before = await getExchangeRateForDate(t.db, "USD", "VES", new Date(2026, 11, 2));
    const after = await getExchangeRateForDate(t.db, "USD", "VES", new Date(2026, 11, 5));
    expect(before?.exchangeRate.rate).toBe("36.5");
    expect(after?.exchangeRate.rate).toBe("37");
  });

  it("una tasa que empieza después de la fecha no cuenta", async () => {
    await saveExchangeRate(
      t.db,
      { from: "USD", to: "VES", rate: "37", effectiveAt: "2026-12-03" },
      {},
      created,
    );
    expect(await getExchangeRateForDate(t.db, "USD", "VES", new Date(2026, 11, 2))).toBeUndefined();
  });

  it("distingue el par de monedas", async () => {
    await saveExchangeRate(
      t.db,
      { from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-01" },
      {},
      created,
    );
    expect(await getExchangeRateForDate(t.db, "USD", "ARS", new Date(2026, 11, 2))).toBeUndefined();
  });

  it("valida las monedas con core", async () => {
    await expect(getExchangeRateForDate(t.db, "USD", "XXX", new Date())).rejects.toThrow();
  });
});

describe("toLocalIsoDate", () => {
  it("devuelve el día calendario local, no el de UTC", () => {
    // 2026-12-02 a las 20:30 y 23:59 hora local siguen siendo el día 2.
    expect(toLocalIsoDate(new Date(2026, 11, 2, 20, 30))).toBe("2026-12-02");
    expect(toLocalIsoDate(new Date(2026, 11, 2, 23, 59))).toBe("2026-12-02");
    expect(toLocalIsoDate(new Date(2026, 11, 3, 0, 0))).toBe("2026-12-03");
  });
});
