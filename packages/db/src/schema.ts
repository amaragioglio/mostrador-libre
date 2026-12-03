import { QUANTITY_UNITS, SUPPORTED_CURRENCIES, USER_ROLES } from "@mostrador-libre/core";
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

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    role: text("role", { enum: USER_ROLES }).notNull(),
    pinHash: text("pin_hash").notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    bootstrapOwner: integer("bootstrap_owner", { mode: "boolean" }).notNull().default(false),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lockedUntil: integer("locked_until"),
    authVersion: integer("auth_version").notNull().default(0),
    ...timestamps,
  },
  (table) => [
    // Dos ventanas que intentan crear el primer dueño no pueden crear dos altas.
    uniqueIndex("users_bootstrap_owner_unique")
      .on(table.bootstrapOwner)
      .where(sql`${col(table.bootstrapOwner)} = 1`),
    check("users_role_is_known", sql`${col(table.role)} in ('cashier', 'owner')`),
    check(
      "users_flags_are_boolean",
      sql`${col(table.active)} in (0, 1) and ${col(table.bootstrapOwner)} in (0, 1)`,
    ),
    check(
      "users_bootstrap_is_owner",
      sql`${col(table.bootstrapOwner)} = 0 or ${col(table.role)} = 'owner'`,
    ),
    check(
      "users_attempts_are_valid",
      sql`typeof(${col(table.failedAttempts)}) = 'integer' and ${col(table.failedAttempts)} between 0 and 5`,
    ),
    check(
      "users_lock_is_valid",
      sql`${col(table.lockedUntil)} is null or (typeof(${col(table.lockedUntil)}) = 'integer' and ${col(table.lockedUntil)} between 0 and ${maxSafeInteger})`,
    ),
    check(
      "users_version_is_valid",
      sql`typeof(${col(table.authVersion)}) = 'integer' and ${col(table.authVersion)} between 0 and ${maxSafeInteger}`,
    ),
    check(
      "users_timestamps_are_integers",
      sql`typeof(${col(table.createdAt)}) = 'integer' and typeof(${col(table.updatedAt)}) = 'integer'`,
    ),
  ],
);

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
