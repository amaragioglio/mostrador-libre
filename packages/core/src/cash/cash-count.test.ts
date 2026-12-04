import { describe, expect, it } from "vitest";
import { exchangeRate } from "../money/exchange-rate";
import { money } from "../money/money";
import { wholeQuantity } from "../money/quantity";
import { addLine, emptyCart } from "../sale/cart";
import { type PaymentMethod, payment } from "../sale/payment";
import { type CloseSaleOptions, closeSale } from "../sale/sale";
import { cashCount, closeCashSession, expectedAmounts, expectedCash } from "./cash-count";
import { type CashMovement, openCashSession, recordCashMovement } from "./cash-session";

const SESSION_ID = "019a0000-0000-7000-8000-000000000001";
const OTHER_SESSION_ID = "019a0000-0000-7000-8000-000000000002";
const CASHIER_ID = "019a0000-0000-7000-8000-0000000000c1";
const OWNER_ID = "019a0000-0000-7000-8000-0000000000c2";

// 1 USD = 36,5 Bs
const usdVes = exchangeRate({ from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-04" });

function session(openingFloat = [money(2000, "USD"), money(50000, "VES")]) {
  return openCashSession({
    id: SESSION_ID,
    openedBy: CASHIER_ID,
    openedAt: "2026-12-04T08:00:00-04:00",
    openingFloat,
  });
}

/** Venta en USD de un producto por `totalMinor` centavos. */
function sale(
  totalMinor: number,
  payments: { method: PaymentMethod; minor: number; currency: "USD" | "VES" }[],
  options: CloseSaleOptions = {},
) {
  const cart = addLine(emptyCart("USD"), {
    id: "l1",
    product: { id: "p1", name: "Producto", saleUnit: "unit", price: money(totalMinor, "USD") },
    quantity: wholeQuantity(1, "unit"),
  });
  return closeSale(
    cart,
    payments.map((p) =>
      payment({
        method: p.method,
        amount: money(p.minor, p.currency),
        exchangeRate: p.currency === "VES" ? usdVes : null,
      }),
    ),
    options,
  );
}

function movement(type: "cash_in" | "cash_out", minor: number, currency: "USD" | "VES", n = 1) {
  return recordCashMovement(session(), {
    id: `019a0000-0000-7000-8000-0000000000a${n}`,
    cashSessionId: SESSION_ID,
    type,
    amount: { minor, currency },
    reason: type === "cash_in" ? "Cambio que trajo el dueño" : "Retiro para el banco",
    createdBy: OWNER_ID,
    createdAt: "2026-12-04T12:00:00-04:00",
  });
}

function cashOf(rows: ReturnType<typeof expectedCash>, currency: string) {
  return rows.find((r) => r.currency === currency);
}

describe("expectedCash", () => {
  it("turno sin ventas ni movimientos: esperado = fondo inicial", () => {
    const rows = expectedCash(session(), [], []);
    expect(rows.map((r) => r.expected)).toEqual([money(2000, "USD"), money(50000, "VES")]);
    expect(rows[0]?.cashSales).toEqual(money(0, "USD"));
  });

  it("turno sin fondo ni ventas: no espera nada", () => {
    expect(expectedCash(session([]), [], [])).toEqual([]);
  });

  it("suma efectivo cobrado y resta el vuelto en la misma moneda", () => {
    // Venta de 7,50 USD pagada con 10,00 → vuelto 2,50
    const rows = expectedCash(
      session(),
      [sale(750, [{ method: "cash", minor: 1000, currency: "USD" }])],
      [],
    );
    expect(cashOf(rows, "USD")).toMatchObject({
      cashSales: money(1000, "USD"),
      changeGiven: money(250, "USD"),
      expected: money(2750, "USD"),
    });
    expect(cashOf(rows, "VES")?.expected).toEqual(money(50000, "VES"));
  });

  it("vuelto en otra moneda: entra USD y sale Bs", () => {
    // 10,00 USD de venta, paga 20,00 USD, vuelto en Bs: 10 × 36,5 = 365,00 Bs
    const s = sale(1000, [{ method: "cash", minor: 2000, currency: "USD" }], {
      changeCurrency: "VES",
      changeExchangeRate: usdVes,
    });
    expect(s.change?.amount).toEqual(money(36500, "VES"));
    const rows = expectedCash(session(), [s], []);
    expect(cashOf(rows, "USD")).toMatchObject({
      changeGiven: money(0, "USD"),
      expected: money(4000, "USD"),
    });
    expect(cashOf(rows, "VES")).toMatchObject({
      changeGiven: money(36500, "VES"),
      expected: money(13500, "VES"),
    });
  });

  it("vuelto en una moneda sin fondo deja el esperado en negativo (no lo esconde)", () => {
    const s = sale(1000, [{ method: "cash", minor: 2000, currency: "USD" }], {
      changeCurrency: "VES",
      changeExchangeRate: usdVes,
    });
    const rows = expectedCash(session([money(2000, "USD")]), [s], []);
    expect(cashOf(rows, "VES")?.expected).toEqual(money(-36500, "VES"));
  });

  it("pago mixto: solo el efectivo entra al cajón, cada parte en su moneda", () => {
    // 10,00 USD = 4,00 USD por pago móvil en Bs (146,00 Bs) + 200,00 Bs en efectivo (5,48 USD) + 1,00 USD efectivo; vuelto 0,48 USD
    const s = sale(1000, [
      { method: "mobile_payment", minor: 14600, currency: "VES" },
      { method: "cash", minor: 20000, currency: "VES" },
      { method: "cash", minor: 100, currency: "USD" },
    ]);
    expect(s.change?.amount).toEqual(money(48, "USD"));
    const rows = expectedCash(session(), [s], []);
    expect(cashOf(rows, "VES")).toMatchObject({
      cashSales: money(20000, "VES"),
      expected: money(70000, "VES"),
    });
    expect(cashOf(rows, "USD")).toMatchObject({
      cashSales: money(100, "USD"),
      changeGiven: money(48, "USD"),
      expected: money(2052, "USD"),
    });
  });

  it("suma ingresos y resta egresos con motivo", () => {
    const rows = expectedCash(
      session(),
      [],
      [movement("cash_in", 10000, "VES", 1), movement("cash_out", 1500, "USD", 2)],
    );
    expect(cashOf(rows, "VES")).toMatchObject({
      cashIn: money(10000, "VES"),
      expected: money(60000, "VES"),
    });
    expect(cashOf(rows, "USD")).toMatchObject({
      cashOut: money(1500, "USD"),
      expected: money(500, "USD"),
    });
  });

  it("rechaza movimientos de otro turno", () => {
    const foreign: CashMovement = {
      ...movement("cash_in", 100, "USD"),
      cashSessionId: OTHER_SESSION_ID,
    };
    expect(() => expectedCash(session(), [], [foreign])).toThrow(
      expect.objectContaining({ code: "SESSION_MISMATCH" }),
    );
  });
});

describe("expectedAmounts", () => {
  it("separa por medio de pago y moneda, en orden fijo", () => {
    const sales = [
      sale(1000, [{ method: "card", minor: 1000, currency: "USD" }]),
      sale(500, [{ method: "mobile_payment", minor: 18250, currency: "VES" }]),
      sale(300, [{ method: "card", minor: 300, currency: "USD" }]),
    ];
    expect(expectedAmounts(session(), sales, [])).toEqual([
      { method: "cash", amount: money(2000, "USD") },
      { method: "cash", amount: money(50000, "VES") },
      { method: "mobile_payment", amount: money(18250, "VES") },
      { method: "card", amount: money(1300, "USD") },
    ]);
  });
});

describe("cashCount", () => {
  const expected = [
    { method: "cash", amount: money(2750, "USD") },
    { method: "cash", amount: money(50000, "VES") },
    { method: "card", amount: money(1000, "USD") },
  ] as const;

  it("cuadra: diferencia cero en todo", () => {
    const count = cashCount(expected, [
      { method: "cash", amount: { minor: 2750, currency: "USD" } },
      { method: "cash", amount: { minor: 50000, currency: "VES" } },
      { method: "card", amount: { minor: 1000, currency: "USD" } },
    ]);
    expect(count.lines.every((l) => l.difference.minor === 0)).toBe(true);
    expect(count.differenceByCurrency).toEqual([money(0, "USD"), money(0, "VES")]);
  });

  it("muestra lo que falta y lo que sobra por medio y moneda", () => {
    const count = cashCount(expected, [
      { method: "cash", amount: { minor: 2700, currency: "USD" } },
      { method: "cash", amount: { minor: 50500, currency: "VES" } },
      { method: "card", amount: { minor: 1000, currency: "USD" } },
    ]);
    expect(count.lines.map((l) => l.difference)).toEqual([
      money(-50, "USD"),
      money(500, "VES"),
      money(0, "USD"),
    ]);
    expect(count.differenceByCurrency).toEqual([money(-50, "USD"), money(500, "VES")]);
  });

  it("lo no contado cuenta como cero y lo inesperado aparece como sobrante", () => {
    const count = cashCount(expected, [
      { method: "cash", amount: { minor: 2750, currency: "USD" } },
      { method: "zelle", amount: { minor: 500, currency: "USD" } },
    ]);
    expect(count.lines).toEqual([
      {
        method: "cash",
        expected: money(2750, "USD"),
        counted: money(2750, "USD"),
        difference: money(0, "USD"),
      },
      {
        method: "cash",
        expected: money(50000, "VES"),
        counted: money(0, "VES"),
        difference: money(-50000, "VES"),
      },
      {
        method: "card",
        expected: money(1000, "USD"),
        counted: money(0, "USD"),
        difference: money(-1000, "USD"),
      },
      {
        method: "zelle",
        expected: money(0, "USD"),
        counted: money(500, "USD"),
        difference: money(500, "USD"),
      },
    ]);
    expect(count.differenceByCurrency).toEqual([money(-500, "USD"), money(-50000, "VES")]);
  });

  it("rechaza contar dos veces el mismo medio y moneda, y montos negativos", () => {
    expect(() =>
      cashCount(expected, [
        { method: "cash", amount: { minor: 100, currency: "USD" } },
        { method: "cash", amount: { minor: 200, currency: "USD" } },
      ]),
    ).toThrow(expect.objectContaining({ code: "DUPLICATE_COUNT" }));
    expect(() =>
      cashCount(expected, [{ method: "cash", amount: { minor: -1, currency: "USD" } }]),
    ).toThrow();
  });

  it("monedas sin decimales (CLP) no tienen trato especial", () => {
    const count = cashCount(
      [{ method: "cash", amount: money(15000, "CLP") }],
      [{ method: "cash", amount: { minor: 14990, currency: "CLP" } }],
    );
    expect(count.differenceByCurrency).toEqual([money(-10, "CLP")]);
  });
});

describe("closeCashSession", () => {
  const close = { closedBy: CASHIER_ID, closedAt: "2026-12-04T20:00:00-04:00" };

  it("turno sin ventas: cierra con el fondo y el resumen vacío", () => {
    const { session: closed, summary } = closeCashSession(
      session(),
      {
        ...close,
        counted: [
          { method: "cash", amount: { minor: 2000, currency: "USD" } },
          { method: "cash", amount: { minor: 50000, currency: "VES" } },
        ],
      },
      [],
      [],
    );
    expect(closed.closedAt).toBe(close.closedAt);
    expect(closed.closedBy).toBe(CASHIER_ID);
    expect(summary.salesCount).toBe(0);
    expect(summary.salesTotals).toEqual([]);
    expect(summary.payments).toEqual([]);
    expect(summary.count.differenceByCurrency).toEqual([money(0, "USD"), money(0, "VES")]);
  });

  it("arma el resumen con ventas, pagos mixtos, vuelto en otra moneda y movimientos", () => {
    const sales = [
      sale(750, [{ method: "cash", minor: 1000, currency: "USD" }]),
      sale(1000, [{ method: "cash", minor: 2000, currency: "USD" }], {
        changeCurrency: "VES",
        changeExchangeRate: usdVes,
      }),
      sale(1000, [
        { method: "mobile_payment", minor: 14600, currency: "VES" },
        { method: "card", minor: 600, currency: "USD" },
      ]),
    ];
    const movements = [movement("cash_out", 1000, "USD", 1)];
    const { summary } = closeCashSession(
      session(),
      {
        ...close,
        counted: [
          { method: "cash", amount: { minor: 3750, currency: "USD" } },
          { method: "cash", amount: { minor: 13500, currency: "VES" } },
          { method: "mobile_payment", amount: { minor: 14600, currency: "VES" } },
          { method: "card", amount: { minor: 600, currency: "USD" } },
        ],
      },
      sales,
      movements,
    );
    expect(summary.salesCount).toBe(3);
    expect(summary.salesTotals).toEqual([money(2750, "USD")]);
    expect(summary.payments).toEqual([
      { method: "cash", amount: money(3000, "USD") },
      { method: "mobile_payment", amount: money(14600, "VES") },
      { method: "card", amount: money(600, "USD") },
    ]);
    // USD: 20,00 + 30,00 − 2,50 − 10,00 = 37,50 · Bs: 500,00 − 365,00 = 135,00
    expect(summary.cash.map((c) => c.expected)).toEqual([money(3750, "USD"), money(13500, "VES")]);
    expect(summary.count.lines.every((l) => l.difference.minor === 0)).toBe(true);
  });

  it("no cierra dos veces ni antes de abrir", () => {
    const { session: closed } = closeCashSession(session(), { ...close, counted: [] }, [], []);
    expect(() => closeCashSession(closed, { ...close, counted: [] }, [], [])).toThrow(
      expect.objectContaining({ code: "SESSION_CLOSED" }),
    );
    expect(() =>
      closeCashSession(
        session(),
        { ...close, closedAt: "2026-12-04T07:59:59-04:00", counted: [] },
        [],
        [],
      ),
    ).toThrow(expect.objectContaining({ code: "INVALID_CLOSE_TIME" }));
  });

  it("no cambia el turno original", () => {
    const original = session();
    closeCashSession(original, { ...close, counted: [] }, [], []);
    expect(original.closedAt).toBeNull();
  });
});
