import {
  type CartInput,
  type CartLine,
  type CloseSaleOptions,
  cartSchema,
  closeSale,
  currencyCodeSchema,
  type ExchangeRate,
  exchangeRateSchema,
  lineTotal,
  moneySchema,
  type Payment,
  type PaymentSchemaInput,
  paymentSchema,
  paymentValue,
  type Quantity,
  type Sale,
  voidReasonSchema,
} from "@mostrador-libre/core";
import { asc, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Database } from "./client";
import { toLocalIsoDate } from "./exchange-rates";
import { uuidv7 } from "./id";
import { saleLines, salePayments, sales } from "./schema";

type SaleRow = typeof sales.$inferSelect;
type SaleLineRow = typeof saleLines.$inferSelect;
type SalePaymentRow = typeof salePayments.$inferSelect;
type Statement = BatchItem<"sqlite">;

/** Lo que llega de la pantalla de cobro: lo mismo que recibe `closeSale` de `core`. */
export interface SaleInput {
  cart: CartInput;
  payments: readonly PaymentSchemaInput[];
  /** Moneda del vuelto. Por defecto, la de la venta. */
  changeCurrency?: string;
  /** Tasa del vuelto si va en otra moneda que la venta. */
  changeExchangeRate?: ExchangeRate | null;
}

/** Anulación de una venta: quién, cuándo y por qué (regla 6). */
export interface SaleVoid {
  readonly voidedAt: Date;
  readonly voidedBy: string;
  readonly reason: string;
}

/** Una venta guardada. Las líneas de `sale` llevan el id de su fila en `sale_lines`. */
export interface SavedSale {
  readonly id: string;
  /** Día calendario local de la venta (`YYYY-MM-DD`). */
  readonly saleDate: string;
  readonly sale: Sale;
  readonly soldBy: string;
  /** `null` mientras la venta está vigente. */
  readonly void: SaleVoid | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Una línea vista desde el stock: qué producto y cuánto salió (o vuelve). */
export interface SaleStockLine {
  readonly saleLineId: string;
  readonly productId: string;
  readonly quantity: Quantity;
}

export interface SaleStockContext {
  readonly saleId: string;
  readonly lines: readonly SaleStockLine[];
  /** Quién vendió (al guardar) o quién anuló (al anular). */
  readonly userId: string;
  readonly at: Date;
}

/**
 * Movimientos de stock de una venta (regla 3). **Solo la interfaz**: el registro
 * de movimientos llega con el issue #37, que implementa esto.
 *
 * Cada función devuelve sentencias de Drizzle **sin ejecutar**. `saveSale` y
 * `voidSale` las mandan en el mismo `db.batch` que la venta: si un movimiento
 * falla, la venta tampoco se guarda (o no se anula), y al revés.
 */
export interface SaleStockMovements {
  /** Una salida de stock por cada línea vendida. */
  forSale(db: Database, context: SaleStockContext): Statement[];
  /** La devolución al stock de cada línea de una venta anulada. */
  forVoid(db: Database, context: SaleStockContext): Statement[];
}

export interface SaveSaleOptions {
  /** Id del usuario que cobra (columna `sold_by`). */
  soldBy: string;
  /** Hasta #37 no hay movimientos de stock: sin esto, la venta no los registra. */
  stockMovements?: SaleStockMovements;
}

export interface VoidSaleInput {
  voidedBy: string;
  reason: string;
}

export interface VoidSaleOptions {
  stockMovements?: SaleStockMovements;
}

export class SaleNotFoundError extends Error {
  override name = "SaleNotFoundError";
  constructor(readonly saleId: string) {
    super(`No existe la venta ${saleId}`);
  }
}

export class SaleAlreadyVoidedError extends Error {
  override name = "SaleAlreadyVoidedError";
  constructor(readonly saleId: string) {
    super(`La venta ${saleId} ya está anulada`);
  }
}

/** Mensaje del trigger `sales_void_once` de la migración 7. */
const ALREADY_VOIDED = "sale_already_voided";

/** Drizzle envuelve el error del driver; Tauri lo entrega como texto. */
function errorMentions(error: unknown, text: string): boolean {
  for (let current = error; current !== undefined && current !== null; ) {
    const message = current instanceof Error ? current.message : String(current);
    if (message.includes(text)) return true;
    current = current instanceof Error ? current.cause : undefined;
  }
  return false;
}

function requireId(value: string, what: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`Falta ${what}`);
  }
  return value;
}

function rateColumns(rate: ExchangeRate | null) {
  return {
    from: rate?.from ?? null,
    to: rate?.to ?? null,
    rate: rate?.rate ?? null,
    effectiveAt: rate?.effectiveAt ?? null,
  };
}

function rateFromColumns(
  from: string | null,
  to: string | null,
  rate: string | null,
  effectiveAt: string | null,
): ExchangeRate | null {
  if (from === null && to === null && rate === null && effectiveAt === null) return null;
  return exchangeRateSchema.parse({ from, to, rate, effectiveAt });
}

function stockLines(lines: readonly CartLine[]): SaleStockLine[] {
  return lines.map((line) => ({
    saleLineId: line.id,
    productId: line.productId,
    quantity: line.quantity,
  }));
}

/**
 * Pasa los datos de la pantalla de cobro por `core` (regla 7): valida el
 * carrito y cada pago, y cierra la venta con `closeSale`. Lo que se guarda son
 * los totales que calcula `core`, nunca los que mande la interfaz.
 */
function closeSaleInput(input: SaleInput): Sale {
  const cart = cartSchema.parse(input.cart);
  const payments = input.payments.map((p) => paymentSchema.parse(p));
  const options: CloseSaleOptions = {
    ...(input.changeCurrency === undefined
      ? {}
      : { changeCurrency: currencyCodeSchema.parse(input.changeCurrency) }),
    changeExchangeRate:
      input.changeExchangeRate == null ? null : exchangeRateSchema.parse(input.changeExchangeRate),
  };
  return closeSale(cart, payments, options);
}

/**
 * Guarda una venta entera **en un solo `db_transaction`** (regla 8, ADR 0007):
 * el encabezado, sus líneas, sus pagos y, cuando exista (#37), los movimientos de
 * stock. Si cualquier sentencia falla, no queda nada de la venta.
 *
 * Cada línea y cada pago recibe su propio UUID v7. Los ids de línea del carrito
 * (de la pantalla) no se guardan.
 */
export async function saveSale(
  db: Database,
  input: SaleInput,
  options: SaveSaleOptions,
  now: Date = new Date(),
): Promise<SavedSale> {
  const soldBy = requireId(options.soldBy, "quién cobra la venta (soldBy)");
  const closed = closeSaleInput(input);
  const saleId = uuidv7(now.getTime());
  const changeRate = rateColumns(closed.change?.exchangeRate ?? null);

  const lines: CartLine[] = closed.lines.map((line) =>
    Object.freeze({ ...line, id: uuidv7(now.getTime()) }),
  );
  const sale: Sale = Object.freeze({ ...closed, lines: Object.freeze(lines) });

  const header = db.insert(sales).values({
    id: saleId,
    saleDate: toLocalIsoDate(now),
    currency: sale.currency,
    totalMinor: sale.total.minor,
    paidMinor: sale.paid.minor,
    changeMinor: sale.change?.amount.minor ?? null,
    changeCurrency: sale.change?.amount.currency ?? null,
    changeRateFrom: changeRate.from,
    changeRateTo: changeRate.to,
    changeRate: changeRate.rate,
    changeRateEffectiveAt: changeRate.effectiveAt,
    soldBy,
    createdAt: now,
    updatedAt: now,
  });
  const lineInserts = lines.map((line, position) =>
    db.insert(saleLines).values({
      id: line.id,
      saleId,
      position,
      productId: line.productId,
      productName: line.productName,
      quantityMilli: line.quantity.milli,
      unit: line.quantity.unit,
      unitPriceMinor: line.unitPrice.minor,
      lineTotalMinor: lineTotal(line).minor,
      fixedTotalMinor: line.fixedTotal?.minor ?? null,
      createdAt: now,
    }),
  );
  const paymentInserts = sale.payments.map((p, position) => {
    const rate = rateColumns(p.exchangeRate);
    return db.insert(salePayments).values({
      id: uuidv7(now.getTime()),
      saleId,
      position,
      method: p.method,
      amountMinor: p.amount.minor,
      currency: p.amount.currency,
      rateFrom: rate.from,
      rateTo: rate.to,
      rate: rate.rate,
      rateEffectiveAt: rate.effectiveAt,
      valueMinor: paymentValue(p, sale.currency).minor,
      createdAt: now,
    });
  });
  const stock =
    options.stockMovements?.forSale(db, {
      saleId,
      lines: stockLines(lines),
      userId: soldBy,
      at: now,
    }) ?? [];

  await db.batch([header, ...lineInserts, ...paymentInserts, ...stock]);

  return Object.freeze({
    id: saleId,
    saleDate: toLocalIsoDate(now),
    sale,
    soldBy,
    void: null,
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * Anula una venta: guarda quién, cuándo y por qué. La venta **no se borra** y sus
 * líneas y pagos quedan como estaban; la base rechaza cualquier otro cambio
 * (triggers de la migración 7). Si hay movimientos de stock (#37), la devolución
 * va en el mismo `db_transaction` que la anulación.
 *
 * Quién puede anular (permiso `sale.void`) lo decide quien llama, como en el
 * resto de las funciones de acceso.
 */
export async function voidSale(
  db: Database,
  saleId: string,
  input: VoidSaleInput,
  options: VoidSaleOptions = {},
  now: Date = new Date(),
): Promise<SavedSale> {
  const voidedBy = requireId(input.voidedBy, "quién anula la venta (voidedBy)");
  const reason = voidReasonSchema.parse(input.reason);
  const current = await getSale(db, saleId);
  if (!current) throw new SaleNotFoundError(saleId);
  if (current.void) throw new SaleAlreadyVoidedError(saleId);

  // Sin `where voided_at is null`: si otra ventana la anuló en el medio, el
  // trigger `sales_void_once` frena todo el lote (también la devolución de stock).
  const update = db
    .update(sales)
    .set({ voidedAt: now, voidedBy, voidReason: reason, updatedAt: now })
    .where(eq(sales.id, saleId));
  const stock =
    options.stockMovements?.forVoid(db, {
      saleId,
      lines: stockLines(current.sale.lines),
      userId: voidedBy,
      at: now,
    }) ?? [];

  try {
    await db.batch([update, ...stock]);
  } catch (error) {
    if (errorMentions(error, ALREADY_VOIDED)) throw new SaleAlreadyVoidedError(saleId);
    throw error;
  }
  return Object.freeze({
    ...current,
    void: Object.freeze({ voidedAt: now, voidedBy, reason }),
    updatedAt: now,
  });
}

/** Lo que sale de la base también se valida con los esquemas de `core` (ADR 0003). */
function toSavedSale(
  row: SaleRow,
  lineRows: readonly SaleLineRow[],
  paymentRows: readonly SalePaymentRow[],
): SavedSale {
  const cart = cartSchema.parse({
    currency: row.currency,
    lines: lineRows.map((line) => ({
      id: line.id,
      productId: line.productId,
      productName: line.productName,
      quantity: { milli: line.quantityMilli, unit: line.unit },
      unitPrice: { minor: line.unitPriceMinor, currency: row.currency },
      ...(line.fixedTotalMinor === null
        ? {}
        : { fixedTotal: { minor: line.fixedTotalMinor, currency: row.currency } }),
    })),
  });
  const payments: Payment[] = paymentRows.map((p) =>
    paymentSchema.parse({
      method: p.method,
      amount: { minor: p.amountMinor, currency: p.currency },
      exchangeRate: rateFromColumns(p.rateFrom, p.rateTo, p.rate, p.rateEffectiveAt),
    }),
  );
  const change =
    row.changeMinor === null || row.changeCurrency === null
      ? null
      : Object.freeze({
          amount: moneySchema.parse({ minor: row.changeMinor, currency: row.changeCurrency }),
          exchangeRate: rateFromColumns(
            row.changeRateFrom,
            row.changeRateTo,
            row.changeRate,
            row.changeRateEffectiveAt,
          ),
        });
  // Los montos son los guardados, no recalculados: un cierre viejo da siempre lo mismo.
  const sale: Sale = Object.freeze({
    currency: cart.currency,
    lines: cart.lines,
    total: moneySchema.parse({ minor: row.totalMinor, currency: row.currency }),
    payments: Object.freeze(payments),
    paid: moneySchema.parse({ minor: row.paidMinor, currency: row.currency }),
    change,
  });
  const saleVoid =
    row.voidedAt === null || row.voidedBy === null || row.voidReason === null
      ? null
      : Object.freeze({ voidedAt: row.voidedAt, voidedBy: row.voidedBy, reason: row.voidReason });
  return Object.freeze({
    id: row.id,
    saleDate: row.saleDate,
    sale,
    soldBy: row.soldBy,
    void: saleVoid,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

/** Junta cada venta con sus líneas y pagos (tres consultas, no una por venta). */
async function withDetails(db: Database, rows: readonly SaleRow[]): Promise<SavedSale[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const [lineRows, paymentRows] = await Promise.all([
    db
      .select()
      .from(saleLines)
      .where(inArray(saleLines.saleId, ids))
      .orderBy(asc(saleLines.saleId), asc(saleLines.position)),
    db
      .select()
      .from(salePayments)
      .where(inArray(salePayments.saleId, ids))
      .orderBy(asc(salePayments.saleId), asc(salePayments.position)),
  ]);
  const group = <T extends { saleId: string }>(items: readonly T[]) => {
    const bySale = new Map<string, T[]>();
    for (const item of items) {
      const list = bySale.get(item.saleId) ?? [];
      list.push(item);
      bySale.set(item.saleId, list);
    }
    return bySale;
  };
  const linesBySale = group(lineRows);
  const paymentsBySale = group(paymentRows);
  return rows.map((row) =>
    toSavedSale(row, linesBySale.get(row.id) ?? [], paymentsBySale.get(row.id) ?? []),
  );
}

export async function getSale(db: Database, saleId: string): Promise<SavedSale | undefined> {
  const row = await db.select().from(sales).where(eq(sales.id, saleId)).get();
  if (!row) return undefined;
  const [saved] = await withDetails(db, [row]);
  return saved;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Ventas de un día calendario local, en el orden en que se cobraron. Incluye las
 * anuladas (con `void`): el cierre de caja las muestra y no las suma.
 *
 * `day` es un `Date` (se toma su día local) o un texto `YYYY-MM-DD`.
 */
export async function listSalesByDay(db: Database, day: Date | string): Promise<SavedSale[]> {
  const saleDate = typeof day === "string" ? day : toLocalIsoDate(day);
  if (!ISO_DAY.test(saleDate)) {
    throw new RangeError(`Día inválido: "${saleDate}" (se espera YYYY-MM-DD)`);
  }
  const rows = await db
    .select()
    .from(sales)
    .where(eq(sales.saleDate, saleDate))
    .orderBy(asc(sales.createdAt), asc(sales.id));
  return withDetails(db, rows);
}
