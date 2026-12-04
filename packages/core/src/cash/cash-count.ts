import { z } from "zod";
import type { CurrencyCode } from "../money/currency";
import { add, type Money, subtract, zero } from "../money/money";
import { moneySchema } from "../money/schemas";
import { PAYMENT_METHODS, type PaymentMethod, paymentMethodSchema } from "../sale/payment";
import type { Sale } from "../sale/sale";
import {
  assertCashSessionOpen,
  type CashMovement,
  type CashSession,
  cashTimestampSchema,
} from "./cash-session";
import { CashSessionError } from "./errors";

/*
 * Todo se suma en la moneda en que la plata está de verdad: 50,00 USD en el
 * cajón son 50,00 USD, no su valor en Bs. Así el arqueo no convierte nada y no
 * agrega redondeos; las únicas conversiones son las que ya guardó cada venta.
 */

/** Efectivo esperado en una moneda y de dónde sale. */
export interface CashBreakdown {
  readonly currency: CurrencyCode;
  readonly openingFloat: Money;
  /** Efectivo recibido en ventas, tal como lo entregó el cliente. */
  readonly cashSales: Money;
  /** Vuelto entregado en esta moneda. */
  readonly changeGiven: Money;
  readonly cashIn: Money;
  readonly cashOut: Money;
  /** Fondo + ventas en efectivo − vuelto + ingresos − egresos. Puede ser negativo. */
  readonly expected: Money;
}

/** Lo que debería haber por medio de pago y moneda. */
export interface ExpectedAmount {
  readonly method: PaymentMethod;
  readonly amount: Money;
}

/** Lo que el cajero contó (efectivo) o leyó del comprobante (tarjeta, transferencia...). */
export interface CountedAmount {
  readonly method: PaymentMethod;
  readonly amount: Money;
}

export const countedAmountSchema = z.object({
  method: paymentMethodSchema,
  amount: moneySchema.refine((value) => value.minor >= 0, "Lo contado no puede ser negativo"),
});
export type CountedAmountInput = z.input<typeof countedAmountSchema>;

export interface CashCountLine {
  readonly method: PaymentMethod;
  readonly expected: Money;
  readonly counted: Money;
  /** Contado − esperado: positivo sobra, negativo falta. */
  readonly difference: Money;
}

/** Arqueo (`cashCount`): contado contra esperado. */
export interface CashCount {
  /** Una línea por medio de pago y moneda, en el orden de `PAYMENT_METHODS` y luego por moneda. */
  readonly lines: readonly CashCountLine[];
  /** Suma de las diferencias de todos los medios, por moneda. */
  readonly differenceByCurrency: readonly Money[];
}

type Key = `${PaymentMethod}:${CurrencyCode}`;
const keyOf = (method: PaymentMethod, currency: CurrencyCode): Key => `${method}:${currency}`;

function byMethodThenCurrency(
  a: { method: PaymentMethod; currency: CurrencyCode },
  b: { method: PaymentMethod; currency: CurrencyCode },
): number {
  const order = PAYMENT_METHODS.indexOf(a.method) - PAYMENT_METHODS.indexOf(b.method);
  return order !== 0 ? order : a.currency.localeCompare(b.currency);
}

function sortAmounts(amounts: ExpectedAmount[]): readonly ExpectedAmount[] {
  return Object.freeze(
    amounts
      .sort((a, b) =>
        byMethodThenCurrency(
          { method: a.method, currency: a.amount.currency },
          { method: b.method, currency: b.amount.currency },
        ),
      )
      .map((amount) => Object.freeze(amount)),
  );
}

function assertMovementsOfSession(session: CashSession, movements: readonly CashMovement[]): void {
  const foreign = movements.find((m) => m.cashSessionId !== session.id);
  if (foreign) {
    throw new CashSessionError(
      "SESSION_MISMATCH",
      `El movimiento ${foreign.id} es de otro turno (${foreign.cashSessionId})`,
    );
  }
}

/**
 * Efectivo esperado por moneda. `sales` son las ventas del turno que siguen
 * vigentes (las anuladas no se pasan). Incluye toda moneda que aparezca en el
 * fondo, en un pago en efectivo, en un vuelto o en un movimiento.
 */
export function expectedCash(
  session: CashSession,
  sales: readonly Sale[],
  movements: readonly CashMovement[],
): readonly CashBreakdown[] {
  assertMovementsOfSession(session, movements);
  const rows = new Map<CurrencyCode, Omit<CashBreakdown, "expected">>();
  const row = (currency: CurrencyCode) => {
    let current = rows.get(currency);
    if (!current) {
      const empty = zero(currency);
      current = {
        currency,
        openingFloat: empty,
        cashSales: empty,
        changeGiven: empty,
        cashIn: empty,
        cashOut: empty,
      };
      rows.set(currency, current);
    }
    return current;
  };
  const bump = (
    currency: CurrencyCode,
    field: "openingFloat" | "cashSales" | "changeGiven" | "cashIn" | "cashOut",
    amount: Money,
  ) => {
    const current = row(currency);
    rows.set(currency, { ...current, [field]: add(current[field], amount) });
  };

  for (const amount of session.openingFloat) bump(amount.currency, "openingFloat", amount);
  for (const sale of sales) {
    for (const p of sale.payments) {
      if (p.method === "cash") bump(p.amount.currency, "cashSales", p.amount);
    }
    if (sale.change) bump(sale.change.amount.currency, "changeGiven", sale.change.amount);
  }
  for (const m of movements)
    bump(m.amount.currency, m.type === "cash_in" ? "cashIn" : "cashOut", m.amount);

  return Object.freeze(
    [...rows.values()]
      .sort((a, b) => a.currency.localeCompare(b.currency))
      .map((r) => {
        const inflow = add(add(r.openingFloat, r.cashSales), r.cashIn);
        const expected = subtract(subtract(inflow, r.changeGiven), r.cashOut);
        return Object.freeze({ ...r, expected });
      }),
  );
}

/**
 * Esperado por medio de pago y moneda. Efectivo: lo de `expectedCash`. Los
 * demás medios: la suma de los pagos, en la moneda en que se cobraron.
 */
export function expectedAmounts(
  session: CashSession,
  sales: readonly Sale[],
  movements: readonly CashMovement[],
): readonly ExpectedAmount[] {
  const cash = expectedCash(session, sales, movements).map(
    (c): ExpectedAmount => ({ method: "cash", amount: c.expected }),
  );
  const others = paymentTotals(sales).filter((t) => t.method !== "cash");
  return sortAmounts([...cash, ...others]);
}

/**
 * Compara lo contado con lo esperado, por medio de pago y moneda.
 * - Lo esperado que no se contó cuenta como cero (falta todo).
 * - Lo contado que no se esperaba aparece con esperado cero (sobra todo).
 * - Contar dos veces el mismo medio y moneda es un error.
 */
export function cashCount(
  expected: readonly ExpectedAmount[],
  counted: readonly CountedAmountInput[],
): CashCount {
  const parsed = counted.map((c) => countedAmountSchema.parse(c));
  const countedByKey = new Map<Key, Money>();
  for (const c of parsed) {
    const key = keyOf(c.method, c.amount.currency);
    if (countedByKey.has(key)) {
      throw new CashSessionError(
        "DUPLICATE_COUNT",
        `Se contó ${c.method} en ${c.amount.currency} más de una vez`,
      );
    }
    countedByKey.set(key, c.amount);
  }

  const expectedByKey = new Map<Key, ExpectedAmount>();
  for (const e of expected) expectedByKey.set(keyOf(e.method, e.amount.currency), e);

  const keys = new Map<Key, { method: PaymentMethod; currency: CurrencyCode }>();
  for (const e of expected)
    keys.set(keyOf(e.method, e.amount.currency), { method: e.method, currency: e.amount.currency });
  for (const c of parsed)
    keys.set(keyOf(c.method, c.amount.currency), { method: c.method, currency: c.amount.currency });

  const lines = [...keys.entries()]
    .sort(([, a], [, b]) => byMethodThenCurrency(a, b))
    .map(([key, { method, currency }]) => {
      const exp = expectedByKey.get(key)?.amount ?? zero(currency);
      const cnt = countedByKey.get(key) ?? zero(currency);
      return Object.freeze({ method, expected: exp, counted: cnt, difference: subtract(cnt, exp) });
    });

  const byCurrency = new Map<CurrencyCode, Money>();
  for (const line of lines) {
    const currency = line.difference.currency;
    byCurrency.set(currency, add(byCurrency.get(currency) ?? zero(currency), line.difference));
  }

  return Object.freeze({
    lines: Object.freeze(lines),
    differenceByCurrency: Object.freeze(
      [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    ),
  });
}

export const closeCashSessionInputSchema = z.object({
  closedBy: z.uuidv7(),
  closedAt: cashTimestampSchema,
  counted: z.array(countedAmountSchema).readonly(),
});
export type CloseCashSessionInput = z.input<typeof closeCashSessionInputSchema>;

/** Resumen de cierre: lo que se imprime o guarda al cerrar el turno. */
export interface CashSessionSummary {
  readonly cashSessionId: string;
  readonly openedBy: string;
  readonly openedAt: string;
  readonly closedBy: string;
  readonly closedAt: string;
  readonly openingFloat: readonly Money[];
  readonly salesCount: number;
  /** Total vendido por moneda de venta. */
  readonly salesTotals: readonly Money[];
  /** Cobrado por medio de pago y moneda, tal como lo pagó el cliente (sin restar vuelto). */
  readonly payments: readonly ExpectedAmount[];
  readonly cash: readonly CashBreakdown[];
  readonly count: CashCount;
}

function salesTotals(sales: readonly Sale[]): readonly Money[] {
  const totals = new Map<CurrencyCode, Money>();
  for (const sale of sales) {
    totals.set(sale.currency, add(totals.get(sale.currency) ?? zero(sale.currency), sale.total));
  }
  return Object.freeze([...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency)));
}

function paymentTotals(sales: readonly Sale[]): readonly ExpectedAmount[] {
  const totals = new Map<Key, ExpectedAmount>();
  for (const p of sales.flatMap((s) => s.payments)) {
    const key = keyOf(p.method, p.amount.currency);
    const current = totals.get(key);
    totals.set(key, {
      method: p.method,
      amount: current ? add(current.amount, p.amount) : p.amount,
    });
  }
  return sortAmounts([...totals.values()]);
}

/**
 * Cierra el turno: hace el arqueo y arma el resumen. Devuelve el turno cerrado
 * (nuevo objeto; el original no cambia) y el resumen. Un turno cerrado no se
 * vuelve a cerrar.
 */
export function closeCashSession(
  session: CashSession,
  input: CloseCashSessionInput,
  sales: readonly Sale[],
  movements: readonly CashMovement[],
): { readonly session: CashSession; readonly summary: CashSessionSummary } {
  assertCashSessionOpen(session);
  const { closedBy, closedAt, counted } = closeCashSessionInputSchema.parse(input);
  if (Date.parse(closedAt) < Date.parse(session.openedAt)) {
    throw new CashSessionError("INVALID_CLOSE_TIME", "El turno no puede cerrar antes de abrir");
  }

  const cash = expectedCash(session, sales, movements);
  const count = cashCount(expectedAmounts(session, sales, movements), counted);
  const closed: CashSession = Object.freeze({ ...session, closedAt, closedBy });

  return Object.freeze({
    session: closed,
    summary: Object.freeze({
      cashSessionId: session.id,
      openedBy: session.openedBy,
      openedAt: session.openedAt,
      closedBy,
      closedAt,
      openingFloat: session.openingFloat,
      salesCount: sales.length,
      salesTotals: salesTotals(sales),
      payments: paymentTotals(sales),
      cash,
      count,
    }),
  });
}
