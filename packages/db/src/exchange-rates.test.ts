import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getExchangeRateForDate, saveExchangeRate } from "./exchange-rates";
import { createTestDatabase, type TestDatabase } from "./sqlite.test-helper";

let t: TestDatabase;
beforeEach(() => {
  t = createTestDatabase();
});
afterEach(() => t.close());

const created = new Date("2026-12-02T12:00:00.000Z");

const usdVes = { from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-02" } as const;

describe("saveExchangeRate", () => {
  it("normaliza la tasa y la devuelve", async () => {
    const rate = await saveExchangeRate(t.db, { ...usdVes, rate: "36.500" }, "andres", created);
    expect(rate).toEqual({ from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-02" });
  });

  it("guarda la tasa como texto, nunca como número", async () => {
    await saveExchangeRate(t.db, usdVes, "andres", created);
    expect(t.sqlite.prepare("SELECT typeof(rate) AS type, rate FROM exchange_rates").get()).toEqual(
      { type: "text", rate: "36.5" },
    );
  });

  it("guarda la vigencia, quién la cargó y la fecha de creación", async () => {
    await saveExchangeRate(t.db, usdVes, "andres", created);
    expect(
      t.sqlite
        .prepare(
          "SELECT from_currency, to_currency, effective_at, created_by, created_at FROM exchange_rates",
        )
        .get(),
    ).toEqual({
      from_currency: "USD",
      to_currency: "VES",
      effective_at: "2026-12-02",
      created_by: "andres",
      created_at: created.getTime(),
    });
  });

  it("valida con core y no escribe nada si la tasa es inválida", async () => {
    await expect(
      saveExchangeRate(t.db, { ...usdVes, rate: "36,5" }, "andres", created),
    ).rejects.toThrow(/tasa/i);
    await expect(
      saveExchangeRate(t.db, { ...usdVes, rate: "0" }, "andres", created),
    ).rejects.toThrow();
    expect(t.sqlite.prepare("SELECT count(*) AS n FROM exchange_rates").get()).toEqual({ n: 0 });
  });

  it("exige dos monedas distintas y quién la cargó", async () => {
    await expect(
      saveExchangeRate(
        t.db,
        { from: "USD", to: "USD", rate: "1", effectiveAt: "2026-12-02" },
        "andres",
        created,
      ),
    ).rejects.toThrow();
    await expect(saveExchangeRate(t.db, usdVes, " ", created)).rejects.toThrow(/cargó/);
  });
});

describe("getExchangeRateForDate", () => {
  it("devuelve undefined si no hay tasa cargada", async () => {
    expect(await getExchangeRateForDate(t.db, "USD", "VES", "2026-12-02")).toBeUndefined();
  });

  it("devuelve la tasa vigente en la fecha", async () => {
    await saveExchangeRate(
      t.db,
      { ...usdVes, rate: "36.5", effectiveAt: "2026-12-01" },
      "a",
      created,
    );
    await saveExchangeRate(
      t.db,
      { ...usdVes, rate: "37", effectiveAt: "2026-12-02" },
      "a",
      created,
    );
    expect((await getExchangeRateForDate(t.db, "USD", "VES", "2026-12-02"))?.rate).toBe("37");
  });

  it("una tasa de una fecha futura no vale hoy", async () => {
    await saveExchangeRate(
      t.db,
      { ...usdVes, rate: "37", effectiveAt: "2026-12-03" },
      "a",
      created,
    );
    expect(await getExchangeRateForDate(t.db, "USD", "VES", "2026-12-02")).toBeUndefined();
  });

  it("si no hay tasa para hoy, sigue valiendo la última cargada", async () => {
    await saveExchangeRate(
      t.db,
      { ...usdVes, rate: "36.5", effectiveAt: "2026-12-01" },
      "a",
      created,
    );
    expect((await getExchangeRateForDate(t.db, "USD", "VES", "2026-12-03"))?.rate).toBe("36.5");
  });

  it("si se recarga la misma fecha, gana la más reciente", async () => {
    await saveExchangeRate(
      t.db,
      { ...usdVes, rate: "36.5", effectiveAt: "2026-12-02" },
      "a",
      created,
    );
    await saveExchangeRate(
      t.db,
      { ...usdVes, rate: "37", effectiveAt: "2026-12-02" },
      "a",
      new Date("2026-12-02T13:00:00.000Z"),
    );
    expect((await getExchangeRateForDate(t.db, "USD", "VES", "2026-12-02"))?.rate).toBe("37");
  });

  it("distingue por par de monedas", async () => {
    await saveExchangeRate(
      t.db,
      { from: "USD", to: "ARS", rate: "1450", effectiveAt: "2026-12-02" },
      "a",
      created,
    );
    expect(await getExchangeRateForDate(t.db, "USD", "VES", "2026-12-02")).toBeUndefined();
    expect((await getExchangeRateForDate(t.db, "USD", "ARS", "2026-12-02"))?.rate).toBe("1450");
  });
});
