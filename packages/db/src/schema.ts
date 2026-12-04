import {
  BUSINESS_TYPES,
  QUANTITY_UNITS,
  STORE_COUNTRIES,
  STORE_LOCALES,
  SUPPORTED_CURRENCIES,
  USER_ROLES,
} from "@mostrador-libre/core";
import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  check,
  index,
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
const businessTypeList = sqlList(BUSINESS_TYPES);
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

/** El UUID identifica la configuración; el índice constante permite una sola fila. */
export const storeConfiguration = sqliteTable(
  "store_configuration",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    country: text("country", { enum: STORE_COUNTRIES }).notNull(),
    baseCurrency: text("base_currency").notNull(),
    secondaryCurrency: text("secondary_currency"),
    locale: text("locale", { enum: STORE_LOCALES }).notNull(),
    /** Rubro (ADR 0008). Las instalaciones anteriores quedan en `general`. */
    businessType: text("business_type", { enum: BUSINESS_TYPES }).notNull().default("general"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("store_configuration_single_row").on(sql`(1)`),
    check(
      "store_configuration_business_type_is_known",
      sql`${col(table.businessType)} in (${businessTypeList})`,
    ),
    check(
      "store_configuration_name_is_valid",
      sql`length(trim(${col(table.name)})) between 1 and 120`,
    ),
    check(
      "store_configuration_country_locale_match",
      sql`(${col(table.country)} = 'AR' and ${col(table.locale)} = 'es-AR') or (${col(table.country)} = 'VE' and ${col(table.locale)} = 'es-VE')`,
    ),
    check(
      "store_configuration_base_currency_is_supported",
      sql`${col(table.baseCurrency)} in (${currencyList})`,
    ),
    check(
      "store_configuration_secondary_currency_is_valid",
      sql`${col(table.secondaryCurrency)} is null or (${col(table.secondaryCurrency)} in (${currencyList}) and ${col(table.secondaryCurrency)} != ${col(table.baseCurrency)})`,
    ),
    check(
      "store_configuration_timestamps_are_integers",
      sql`typeof(${col(table.createdAt)}) = 'integer' and typeof(${col(table.updatedAt)}) = 'integer'`,
    ),
  ],
);

/**
 * Funciones que el dueño prendió o apagó (ADR 0008). Solo hay fila para las que
 * tocó; las demás siguen el valor por defecto de su rubro. Apagar una función
 * cambia `enabled` y nada más: ningún otro dato se borra ni se modifica.
 */
export const storeFeatures = sqliteTable(
  "store_features",
  {
    id: text("id").primaryKey(),
    featureId: text("feature_id").notNull().unique(),
    enabled: integer("enabled", { mode: "boolean" }).notNull(),
    ...timestamps,
  },
  (table) => [
    check(
      "store_features_feature_id_is_valid",
      sql`length(${col(table.featureId)}) between 3 and 80 and ${col(table.featureId)} glob '[a-z]*.[a-z]*' and ${col(table.featureId)} not glob '*[^a-zA-Z0-9.]*'`,
    ),
    check("store_features_enabled_is_boolean", sql`${col(table.enabled)} in (0, 1)`),
    check(
      "store_features_timestamps_are_integers",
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
    /** Día calendario local desde el que vale la tasa: "YYYY-MM-DD" en texto. */
    effectiveAt: text("effective_at").notNull(),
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
     * decimal canónico con punto, sin un segundo punto y mayor que cero.
     */
    check(
      "exchange_rates_rate_is_text",
      sql`typeof(${col(table.rate)}) = 'text'
        and length(${col(table.rate)}) > 0
        and ${col(table.rate)} not glob '*[^0-9.]*'
        and ${col(table.rate)} not glob '*..*'
        and ${col(table.rate)} not glob '.*'
        and ${col(table.rate)} not glob '*.'
        and instr(substr(${col(table.rate)}, instr(${col(table.rate)}, '.') + 1), '.') = 0
        and ${col(table.rate)} glob '*[1-9]*'`,
    ),
    check(
      "exchange_rates_effective_at_is_date",
      sql`${col(table.effectiveAt)} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`,
    ),
    check(
      "exchange_rates_timestamps_are_integers",
      sql`typeof(${col(table.createdAt)}) = 'integer' and typeof(${col(table.updatedAt)}) = 'integer' and typeof(${col(table.effectiveAt)}) = 'text'`,
    ),
    index("exchange_rates_from_to_effective_idx").on(table.from, table.to, table.effectiveAt),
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
