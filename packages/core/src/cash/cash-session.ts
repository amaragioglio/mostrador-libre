import { z } from "zod";
import type { Money } from "../money/money";
import { moneySchema } from "../money/schemas";
import { CashSessionError } from "./errors";

/** Fecha y hora ISO 8601 con zona: "2026-12-04T08:00:00-03:00" o "...Z". */
export const cashTimestampSchema = z.iso.datetime({ offset: true });

const nonNegativeMoneySchema = moneySchema.refine(
  (value) => value.minor >= 0,
  "El monto no puede ser negativo",
);
const positiveMoneySchema = moneySchema.refine(
  (value) => value.minor > 0,
  "El monto debe ser mayor que cero",
);

/**
 * Turno de caja (`cashSession`). Está abierto mientras `closedAt` es `null`.
 * El fondo inicial tiene un monto por moneda (ej.: 20,00 USD y 500,00 Bs).
 */
export interface CashSession {
  readonly id: string;
  readonly openedBy: string;
  readonly openedAt: string;
  /** Un monto por moneda, ordenado por código de moneda. */
  readonly openingFloat: readonly Money[];
  readonly closedAt: string | null;
  readonly closedBy: string | null;
}

export const openCashSessionInputSchema = z.object({
  id: z.uuidv7(),
  openedBy: z.uuidv7(),
  openedAt: cashTimestampSchema,
  openingFloat: z.array(nonNegativeMoneySchema).readonly(),
});
export type OpenCashSessionInput = z.input<typeof openCashSessionInputSchema>;

/** Turno ya guardado, por ejemplo leído de la base. */
export const cashSessionSchema = openCashSessionInputSchema
  .extend({
    closedAt: cashTimestampSchema.nullable(),
    closedBy: z.uuidv7().nullable(),
  })
  .refine(
    (value) => (value.closedAt === null) === (value.closedBy === null),
    "Un turno cerrado necesita fecha de cierre y quién lo cerró",
  )
  .transform((value) => freezeSession(value));

function sortedFloat(openingFloat: readonly Money[]): readonly Money[] {
  const seen = new Set<string>();
  for (const amount of openingFloat) {
    if (seen.has(amount.currency)) {
      throw new CashSessionError(
        "DUPLICATE_CURRENCY",
        `El fondo inicial tiene ${amount.currency} más de una vez`,
      );
    }
    seen.add(amount.currency);
  }
  return Object.freeze(
    [...openingFloat]
      .sort((a, b) => a.currency.localeCompare(b.currency))
      .map((amount) => Object.freeze({ ...amount })),
  );
}

function freezeSession(value: {
  id: string;
  openedBy: string;
  openedAt: string;
  openingFloat: readonly Money[];
  closedAt: string | null;
  closedBy: string | null;
}): CashSession {
  return Object.freeze({
    id: value.id,
    openedBy: value.openedBy,
    openedAt: value.openedAt,
    openingFloat: sortedFloat(value.openingFloat),
    closedAt: value.closedAt,
    closedBy: value.closedBy,
  });
}

/** Abre un turno con su fondo inicial por moneda (puede ser vacío o en cero). */
export function openCashSession(input: OpenCashSessionInput): CashSession {
  const parsed = openCashSessionInputSchema.parse(input);
  return freezeSession({ ...parsed, closedAt: null, closedBy: null });
}

export function isCashSessionOpen(session: CashSession): boolean {
  return session.closedAt === null;
}

/** No se vende ni se mueve plata sin un turno abierto. */
export function assertCashSessionOpen(session: CashSession): void {
  if (!isCashSessionOpen(session)) {
    throw new CashSessionError("SESSION_CLOSED", `El turno ${session.id} ya está cerrado`);
  }
}

/** Ingreso (`cash_in`) o egreso (`cash_out`) de efectivo fuera de una venta. */
export const CASH_MOVEMENT_TYPES = ["cash_in", "cash_out"] as const;
export type CashMovementType = (typeof CASH_MOVEMENT_TYPES)[number];
export const cashMovementTypeSchema = z.enum(CASH_MOVEMENT_TYPES);

/**
 * Movimiento de efectivo con motivo: cambio que trae el dueño, pago a un
 * proveedor, retiro para el banco. Siempre en efectivo y en una sola moneda.
 */
export interface CashMovement {
  readonly id: string;
  readonly cashSessionId: string;
  readonly type: CashMovementType;
  /** Siempre mayor que cero; el sentido lo da `type`. */
  readonly amount: Money;
  readonly reason: string;
  readonly createdBy: string;
  readonly createdAt: string;
}

export const cashMovementSchema = z
  .object({
    id: z.uuidv7(),
    cashSessionId: z.uuidv7(),
    type: cashMovementTypeSchema,
    amount: positiveMoneySchema,
    reason: z.string().trim().min(1, "El motivo es obligatorio").max(200),
    createdBy: z.uuidv7(),
    createdAt: cashTimestampSchema,
  })
  .transform(
    (value): CashMovement =>
      Object.freeze({ ...value, amount: Object.freeze({ ...value.amount }) }),
  );
export type CashMovementInput = z.input<typeof cashMovementSchema>;

/** Registra un ingreso o egreso en un turno abierto. */
export function recordCashMovement(session: CashSession, input: CashMovementInput): CashMovement {
  assertCashSessionOpen(session);
  const movement = cashMovementSchema.parse(input);
  if (movement.cashSessionId !== session.id) {
    throw new CashSessionError(
      "SESSION_MISMATCH",
      `El movimiento ${movement.id} es de otro turno (${movement.cashSessionId})`,
    );
  }
  return movement;
}
