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

/**
 * Tasa del día cargada a mano (issue #34). La tasa es texto decimal (nunca
 * `REAL`) y la vigencia es una fecha ISO "YYYY-MM-DD" en texto: core la valida
 * con `exchangeRateSchema` y así se compara lexicográficamente por día. Queda
 * guardada la moneda origen, la destino, la tasa, desde cuándo vale y quién la
 * cargó (fase-1: un nombre libre, todavía no hay usuarios).
 */
export const exchangeRates = sqliteTable(
  "exchange_rates",
  {
    id: text("id").primaryKey(),
    fromCurrency: text("from_currency").notNull(),
    toCurrency: text("to_currency").notNull(),
    rate: text("rate").notNull(),
    effectiveAt: text("effective_at").notNull(),
    createdBy: text("created_by").notNull(),
    ...timestamps,
  },
  (table) => [
    check(
      "exchange_rates_from_currency_is_supported",
      sql`${col(table.fromCurrency)} in (${currencyList})`,
    ),
    check(
      "exchange_rates_to_currency_is_supported",
      sql`${col(table.toCurrency)} in (${currencyList})`,
    ),
    check(
      "exchange_rates_currencies_differ",
      sql`${col(table.fromCurrency)} <> ${col(table.toCurrency)}`,
    ),
    check(
      "exchange_rates_rate_is_decimal_text",
      sql`typeof(${col(table.rate)}) = 'text' and ${col(table.rate)} <> ''`,
    ),
    check(
      "exchange_rates_effective_at_is_text",
      sql`typeof(${col(table.effectiveAt)}) = 'text' and ${col(table.effectiveAt)} <> ''`,
    ),
    check(
      "exchange_rates_created_by_is_text",
      sql`typeof(${col(table.createdBy)}) = 'text' and ${col(table.createdBy)} <> ''`,
    ),
    check(
      "exchange_rates_timestamps_are_integers",
      sql`typeof(${col(table.createdAt)}) = 'integer' and typeof(${col(table.updatedAt)}) = 'integer'`,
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
