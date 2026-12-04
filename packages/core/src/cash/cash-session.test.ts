import { describe, expect, it } from "vitest";
import { money } from "../money/money";
import {
  assertCashSessionOpen,
  cashSessionSchema,
  isCashSessionOpen,
  openCashSession,
  recordCashMovement,
} from "./cash-session";
import { CashSessionError } from "./errors";

const SESSION_ID = "019a0000-0000-7000-8000-000000000001";
const OTHER_SESSION_ID = "019a0000-0000-7000-8000-000000000002";
const CASHIER_ID = "019a0000-0000-7000-8000-0000000000c1";
const MOVEMENT_ID = "019a0000-0000-7000-8000-0000000000a1";

function open() {
  return openCashSession({
    id: SESSION_ID,
    openedBy: CASHIER_ID,
    openedAt: "2026-12-04T08:00:00-03:00",
    openingFloat: [
      { minor: 50000, currency: "VES" },
      { minor: 2000, currency: "USD" },
    ],
  });
}

function movement(overrides: Record<string, unknown> = {}) {
  return {
    id: MOVEMENT_ID,
    cashSessionId: SESSION_ID,
    type: "cash_out",
    amount: { minor: 1500, currency: "USD" },
    reason: "Pago al proveedor de pan",
    createdBy: CASHIER_ID,
    createdAt: "2026-12-04T10:00:00-03:00",
    ...overrides,
  } as const;
}

describe("openCashSession", () => {
  it("abre con fondo inicial por moneda, ordenado y congelado", () => {
    const session = open();
    expect(isCashSessionOpen(session)).toBe(true);
    expect(session.openingFloat).toEqual([money(2000, "USD"), money(50000, "VES")]);
    expect(Object.isFrozen(session)).toBe(true);
    expect(Object.isFrozen(session.openingFloat)).toBe(true);
  });

  it("acepta fondo vacío o en cero", () => {
    const base = { id: SESSION_ID, openedBy: CASHIER_ID, openedAt: "2026-12-04T08:00:00Z" };
    expect(openCashSession({ ...base, openingFloat: [] }).openingFloat).toEqual([]);
    expect(
      openCashSession({ ...base, openingFloat: [{ minor: 0, currency: "ARS" }] }).openingFloat,
    ).toEqual([money(0, "ARS")]);
  });

  it("rechaza la misma moneda dos veces", () => {
    expect(() =>
      openCashSession({
        id: SESSION_ID,
        openedBy: CASHIER_ID,
        openedAt: "2026-12-04T08:00:00Z",
        openingFloat: [
          { minor: 100, currency: "USD" },
          { minor: 200, currency: "USD" },
        ],
      }),
    ).toThrow(expect.objectContaining({ code: "DUPLICATE_CURRENCY" }));
  });

  it("rechaza fondo negativo, centavos con decimales, IDs que no son UUID v7 y fechas sin zona", () => {
    const base = {
      id: SESSION_ID,
      openedBy: CASHIER_ID,
      openedAt: "2026-12-04T08:00:00Z",
      openingFloat: [{ minor: 100, currency: "USD" }],
    } as const;
    expect(() =>
      openCashSession({ ...base, openingFloat: [{ minor: -1, currency: "USD" }] }),
    ).toThrow();
    expect(() =>
      openCashSession({ ...base, openingFloat: [{ minor: 10.5, currency: "USD" }] }),
    ).toThrow();
    expect(() =>
      openCashSession({ ...base, id: "00000000-0000-4000-8000-000000000000" }),
    ).toThrow();
    expect(() => openCashSession({ ...base, openedAt: "2026-12-04T08:00:00" })).toThrow();
  });
});

describe("cashSessionSchema", () => {
  it("lee un turno cerrado de la base", () => {
    const session = cashSessionSchema.parse({
      ...open(),
      openingFloat: [{ minor: 2000, currency: "USD" }],
      closedAt: "2026-12-04T20:00:00-03:00",
      closedBy: CASHIER_ID,
    });
    expect(isCashSessionOpen(session)).toBe(false);
  });

  it("exige fecha de cierre y quién cerró juntos", () => {
    expect(() =>
      cashSessionSchema.parse({ ...open(), closedAt: "2026-12-04T20:00:00Z", closedBy: null }),
    ).toThrow();
  });
});

describe("recordCashMovement", () => {
  it("registra un egreso con motivo", () => {
    const m = recordCashMovement(open(), movement({ reason: "  Pago al proveedor  " }));
    expect(m.amount).toEqual(money(1500, "USD"));
    expect(m.reason).toBe("Pago al proveedor");
    expect(Object.isFrozen(m)).toBe(true);
  });

  it("exige motivo y monto mayor que cero", () => {
    expect(() => recordCashMovement(open(), movement({ reason: "   " }))).toThrow();
    expect(() =>
      recordCashMovement(open(), movement({ amount: { minor: 0, currency: "USD" } })),
    ).toThrow();
  });

  it("no acepta movimientos de otro turno", () => {
    expect(() => recordCashMovement(open(), movement({ cashSessionId: OTHER_SESSION_ID }))).toThrow(
      expect.objectContaining({ code: "SESSION_MISMATCH" }),
    );
  });

  it("no acepta movimientos en un turno cerrado", () => {
    const closed = { ...open(), closedAt: "2026-12-04T20:00:00Z", closedBy: CASHIER_ID };
    expect(() => recordCashMovement(closed, movement())).toThrow(CashSessionError);
    expect(() => assertCashSessionOpen(closed)).toThrow(
      expect.objectContaining({ code: "SESSION_CLOSED" }),
    );
  });
});
