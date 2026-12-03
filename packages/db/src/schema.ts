import { QUANTITY_UNITS, SUPPORTED_CURRENCIES } from "@mostrador-libre/core";
import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  check,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/*
 * Esquema de la base local (ADR 0001). Reglas de AGENTS.md que se ven aquí:
 * - IDs UUID v7 como texto.
 * - Dinero en centavos enteros y nunca `REAL`. SQLite acepta cualquier tipo en
 *   cualquier columna, así que un CHECK con `typeof(...) = 'integer'` impide
 *   que entre un 12.5 o un 'abc' aunque alguien se salte la validación.
 * - Fechas en milisegundos desde 1970 (UTC), también enteros.
 * - Nada se borra: los productos se desactivan con `active = 0`.
 *
 * Después de cambiar este archivo: `pnpm --filter @mostrador-libre/db db:generate`
 * y sumar la migración nueva en apps/app/src-tauri/src/lib.rs.
 */

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
};

/**
 * Nombre de columna sin el de la tabla, para los CHECK: si una migración futura
 * reconstruye la tabla con otro nombre, `"products"."price_minor"` dejaría de valer.
 */
const col = (column: AnySQLiteColumn) => sql.identifier(column.name);

/**
 * SQLite guarda enteros de 64 bits, pero JavaScript (y `Money` de `core`) solo lee
 * exactos hasta 2^53 - 1. Un precio mayor haría fallar la lectura de toda la lista.
 */
const maxSafeInteger = sql.raw(String(Number.MAX_SAFE_INTEGER));

const sqlList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));
const saleUnitList = sqlList(QUANTITY_UNITS);
/**
 * Una moneda inválida en una sola fila haría fallar la lectura de toda la lista
 * (`toProduct` valida con `core`). Sumar una moneda a `core` exige una migración
 * que actualice este CHECK: drizzle-kit la genera.
 */
const currencyList = sqlList(SUPPORTED_CURRENCIES);

export const settings = sqliteTable(
  "settings",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull().unique(),
    value: text("value").notNull(),
    ...timestamps,
  },
  (table) => [
    check(
      "settings_timestamps_are_integers",
      sql`typeof(${col(table.createdAt)}) = 'integer' and typeof(${col(table.updatedAt)}) = 'integer'`,
    ),
  ],
);

export const exchangeRates = sqliteTable(
  "exchange_rates",
  {
    id: text("id").primaryKey(),
    from: text("from").notNull(),
    to: text("to").notNull(),
    /** Tasa como texto decimal canónico con punto (p. ej. "36.5"). Nunca float. */
    rate: text("rate").notNull(),
    /** Desde cuándo vale la tasa, en milisegundos desde 1970 (UTC). */
    effectiveAt: integer("effective_at", { mode: "timestamp_ms" }).notNull(),
    /** Quién la cargó. Sin usuarios todavía (issue #38) queda null. */
    createdBy: text("created_by"),
    ...timestamps,
  },
  (table) => [
    check("exchange_rates_currencies_differ", sql`${col(table.from)} != ${col(table.to)}`),
    check("exchange_rates_from_is_supported", sql`${col(table.from)} in (${currencyList})`),
    check("exchange_rates_to_is_supported", sql`${col(table.to)} in (${currencyList})`),
    /*
     * La tasa es texto, nunca un número con decimales: SQLite no tiene tipo
     * decimal y un REAL perdería precisión (regla 1, ADR 0003). Se exige un
     * decimal canónico con punto (el mismo que valida `exchangeRateSchema`).
     */
    check(
      "exchange_rates_rate_is_text",
      sql`typeof(${col(table.rate)}) = 'text'
        and length(${col(table.rate)}) > 0
        and ${col(table.rate)} not glob '*[^0-9.]*'
        and ${col(table.rate)} not glob '*..*'
        and ${col(table.rate)} not glob '.*'
        and ${col(table.rate)} not glob '*.'`,
    ),
    check(
      "exchange_rates_dates_are_integers",
      sql`typeof(${col(table.createdAt)}) = 'integer' and typeof(${col(table.updatedAt)}) = 'integer' and typeof(${col(table.effectiveAt)}) = 'integer'`,
    ),
  ],
);

export const products = sqliteTable(
  "products",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    barcode: text("barcode"),
    /** Unidad en que se vende y a la que corresponde el precio: `unit`, `kg` o `l`. */
    saleUnit: text("sale_unit", { enum: QUANTITY_UNITS }).notNull(),
    /** Precio por unidad de venta, en la unidad mínima de `currency` (centavos). */
    priceMinor: integer("price_minor").notNull(),
    currency: text("currency").notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (table) => [
    /*
     * Un código de barras identifica a un solo producto activo (decisión de producto,
     * PR #24). Los desactivados no cuentan: se puede reemplazar un producto dado de
     * baja por otro con el mismo código. También sirve de índice para la venta con lector.
     */
    uniqueIndex("products_active_barcode_unique")
      .on(table.barcode)
      .where(sql`${col(table.active)} = 1 and ${col(table.barcode)} is not null`),
    check(
      "products_price_minor_is_cents",
      sql`typeof(${col(table.priceMinor)}) = 'integer' and ${col(table.priceMinor)} >= 0 and ${col(table.priceMinor)} <= ${maxSafeInteger}`,
    ),
    check("products_sale_unit_is_known", sql`${col(table.saleUnit)} in (${saleUnitList})`),
    check("products_currency_is_supported", sql`${col(table.currency)} in (${currencyList})`),
    check("products_active_is_boolean", sql`${col(table.active)} in (0, 1)`),
    check(
      "products_timestamps_are_integers",
      sql`typeof(${col(table.createdAt)}) = 'integer' and typeof(${col(table.updatedAt)}) = 'integer'`,
    ),
  ],
);
