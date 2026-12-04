import {
  PAYMENT_METHODS,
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
 * y sumar la migración nueva en `MIGRATIONS` de apps/app/src-tauri/src/db.rs.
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
    ...timestamps,
  },
  (table) => [
    uniqueIndex("store_configuration_single_row").on(sql`(1)`),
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

/*
 * Ventas (issue #31). Una venta son tres tablas que se escriben juntas en un solo
 * `db_transaction` (regla 8): el encabezado, una fila por producto y una por pago.
 *
 * - Todo el dinero en centavos enteros de la moneda que indica la fila.
 * - Cantidades en milésimas.
 * - Cada pago guarda su moneda y, si no es la de la venta, la tasa usada (regla 4).
 *   También guarda cuánto valió en la moneda de la venta: así un cierre viejo da
 *   lo mismo aunque mañana cambie cómo se redondea una conversión.
 * - Nada se borra (regla 6): la migración agrega triggers que rechazan `DELETE`
 *   en las tres tablas, cualquier `UPDATE` de líneas y pagos, y en `sales` todo
 *   `UPDATE` que no sea anular una venta vigente.
 */

const paymentMethodList = sqlList(PAYMENT_METHODS);

/** Entero exacto entre `min` y 2^53 - 1 (lo que JavaScript lee sin perder nada). */
const safeIntegerCheck = (column: AnySQLiteColumn, min: 0 | 1) =>
  sql`typeof(${col(column)}) = 'integer' and ${col(column)} between ${sql.raw(String(min))} and ${maxSafeInteger}`;

/** Tasa como texto decimal canónico (mismas reglas que `exchange_rates.rate`). */
const decimalTextCheck = (column: AnySQLiteColumn) => {
  const c = col(column);
  return sql`typeof(${c}) = 'text'
        and length(${c}) > 0
        and ${c} not glob '*[^0-9.]*'
        and ${c} not glob '*..*'
        and ${c} not glob '.*'
        and ${c} not glob '*.'
        and instr(substr(${c}, instr(${c}, '.') + 1), '.') = 0
        and ${c} glob '*[1-9]*'`;
};

const isoDateCheck = (column: AnySQLiteColumn) =>
  sql`typeof(${col(column)}) = 'text' and ${col(column)} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`;

/** Fecha ISO 8601, con o sin hora: la vigencia de una tasa de `core` puede traer hora. */
const isoDateTimeCheck = (column: AnySQLiteColumn) =>
  sql`typeof(${col(column)}) = 'text' and ${col(column)} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*'`;

/**
 * Una tasa guardada son cuatro columnas que van juntas: o están todas o ninguna,
 * une dos monedas distintas y cada una tiene su formato.
 *
 * Cada columna se exige `is not null` de forma explícita: con una ausente, la
 * comparación daría NULL en vez de falso y SQLite toma un CHECK en NULL como
 * válido.
 */
const rateColumnsCheck = (
  from: AnySQLiteColumn,
  to: AnySQLiteColumn,
  rate: AnySQLiteColumn,
  effectiveAt: AnySQLiteColumn,
) =>
  sql`(${col(from)} is null and ${col(to)} is null and ${col(rate)} is null and ${col(effectiveAt)} is null)
        or (${col(from)} is not null and ${col(to)} is not null
          and ${col(rate)} is not null and ${col(effectiveAt)} is not null
          and ${col(from)} in (${currencyList}) and ${col(to)} in (${currencyList})
          and ${col(from)} != ${col(to)}
          and ${decimalTextCheck(rate)}
          and ${isoDateTimeCheck(effectiveAt)})`;

export const sales = sqliteTable(
  "sales",
  {
    id: text("id").primaryKey(),
    /** Día calendario local de la venta ("YYYY-MM-DD"): así se lee "las ventas de hoy". */
    saleDate: text("sale_date").notNull(),
    currency: text("currency").notNull(),
    /** Suma de los importes de las líneas, ya redondeados por línea. */
    totalMinor: integer("total_minor").notNull(),
    /** Suma de los pagos convertidos a la moneda de la venta. */
    paidMinor: integer("paid_minor").notNull(),
    /** Vuelto (siempre en efectivo), en `change_currency`. Null si se pagó justo. */
    changeMinor: integer("change_minor"),
    changeCurrency: text("change_currency"),
    /** Tasa del vuelto si va en otra moneda que la venta; si no, las cuatro en null. */
    changeRateFrom: text("change_rate_from"),
    changeRateTo: text("change_rate_to"),
    changeRate: text("change_rate"),
    changeRateEffectiveAt: text("change_rate_effective_at"),
    /** Quién cobró. */
    soldBy: text("sold_by")
      .notNull()
      .references(() => users.id),
    /** Anulación: las tres columnas van juntas. Una venta anulada no se borra. */
    voidedAt: integer("voided_at", { mode: "timestamp_ms" }),
    voidedBy: text("voided_by").references(() => users.id),
    voidReason: text("void_reason"),
    ...timestamps,
  },
  (table) => [
    index("sales_sale_date_idx").on(table.saleDate, table.createdAt),
    check("sales_sale_date_is_date", isoDateCheck(table.saleDate)),
    check("sales_currency_is_supported", sql`${col(table.currency)} in (${currencyList})`),
    check("sales_total_minor_is_cents", safeIntegerCheck(table.totalMinor, 0)),
    check(
      "sales_paid_covers_total",
      sql`${safeIntegerCheck(table.paidMinor, 0)} and ${col(table.paidMinor)} >= ${col(table.totalMinor)}`,
    ),
    check(
      "sales_change_is_valid",
      sql`(${col(table.changeMinor)} is null and ${col(table.changeCurrency)} is null)
        or (${safeIntegerCheck(table.changeMinor, 1)}
          and ${col(table.changeCurrency)} is not null
          and ${col(table.changeCurrency)} in (${currencyList}))`,
    ),
    check(
      "sales_change_rate_is_valid",
      sql`(${rateColumnsCheck(table.changeRateFrom, table.changeRateTo, table.changeRate, table.changeRateEffectiveAt)})
        and ((${col(table.changeCurrency)} is null or ${col(table.changeCurrency)} = ${col(table.currency)}) = (${col(table.changeRate)} is null))
        and (${col(table.changeRate)} is null
          or (${col(table.currency)} in (${col(table.changeRateFrom)}, ${col(table.changeRateTo)})
            and ${col(table.changeCurrency)} in (${col(table.changeRateFrom)}, ${col(table.changeRateTo)})))`,
    ),
    check(
      "sales_void_is_complete",
      sql`(${col(table.voidedAt)} is null and ${col(table.voidedBy)} is null and ${col(table.voidReason)} is null)
        or (typeof(${col(table.voidedAt)}) = 'integer' and ${col(table.voidedBy)} is not null
          and typeof(${col(table.voidReason)}) = 'text' and length(trim(${col(table.voidReason)})) > 0)`,
    ),
    check(
      "sales_timestamps_are_integers",
      sql`typeof(${col(table.createdAt)}) = 'integer' and typeof(${col(table.updatedAt)}) = 'integer'`,
    ),
  ],
);

export const saleLines = sqliteTable(
  "sale_lines",
  {
    id: text("id").primaryKey(),
    saleId: text("sale_id")
      .notNull()
      .references(() => sales.id),
    /** Orden en el ticket, desde 0. */
    position: integer("position").notNull(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    /** Nombre al momento de vender: el ticket no cambia si se renombra el producto. */
    productName: text("product_name").notNull(),
    /** Cantidad en milésimas de `unit` (750 = 0,750 kg; 1000 = 1 unidad). */
    quantityMilli: integer("quantity_milli").notNull(),
    unit: text("unit", { enum: QUANTITY_UNITS }).notNull(),
    /** Precio congelado por unidad de venta, en la moneda de la venta. */
    unitPriceMinor: integer("unit_price_minor").notNull(),
    /** Importe de la línea ya redondeado al centavo. */
    lineTotalMinor: integer("line_total_minor").notNull(),
    /**
     * Total fijo de una etiqueta de balanza con importe (`CartLine.fixedTotal`), en
     * la moneda de la venta. Null si la línea se cobró como precio × cantidad.
     * Sin esto, al leer la venta se recalcularía precio × peso y podría no
     * coincidir con lo cobrado.
     */
    fixedTotalMinor: integer("fixed_total_minor"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("sale_lines_sale_position_unique").on(table.saleId, table.position),
    check("sale_lines_position_is_valid", safeIntegerCheck(table.position, 0)),
    check(
      "sale_lines_product_name_is_text",
      sql`typeof(${col(table.productName)}) = 'text' and length(trim(${col(table.productName)})) > 0`,
    ),
    check("sale_lines_quantity_is_milli", safeIntegerCheck(table.quantityMilli, 1)),
    check("sale_lines_unit_is_known", sql`${col(table.unit)} in (${saleUnitList})`),
    check("sale_lines_unit_price_is_cents", safeIntegerCheck(table.unitPriceMinor, 0)),
    check("sale_lines_total_is_cents", safeIntegerCheck(table.lineTotalMinor, 0)),
    check(
      "sale_lines_fixed_total_is_valid",
      sql`${col(table.fixedTotalMinor)} is null
        or (${safeIntegerCheck(table.fixedTotalMinor, 0)}
          and ${col(table.fixedTotalMinor)} = ${col(table.lineTotalMinor)})`,
    ),
    check("sale_lines_created_at_is_integer", sql`typeof(${col(table.createdAt)}) = 'integer'`),
  ],
);

export const salePayments = sqliteTable(
  "sale_payments",
  {
    id: text("id").primaryKey(),
    saleId: text("sale_id")
      .notNull()
      .references(() => sales.id),
    /** Orden en que se cargaron los pagos, desde 0. */
    position: integer("position").notNull(),
    method: text("method", { enum: PAYMENT_METHODS }).notNull(),
    /** Monto en la moneda en que se pagó (`currency`). */
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    /** Tasa usada si `currency` no es la de la venta; si no, las cuatro en null. */
    rateFrom: text("rate_from"),
    rateTo: text("rate_to"),
    rate: text("rate"),
    rateEffectiveAt: text("rate_effective_at"),
    /** Cuánto valió este pago en la moneda de la venta (ya convertido y redondeado). */
    valueMinor: integer("value_minor").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("sale_payments_sale_position_unique").on(table.saleId, table.position),
    check("sale_payments_position_is_valid", safeIntegerCheck(table.position, 0)),
    check("sale_payments_method_is_known", sql`${col(table.method)} in (${paymentMethodList})`),
    check("sale_payments_amount_is_cents", safeIntegerCheck(table.amountMinor, 1)),
    check("sale_payments_currency_is_supported", sql`${col(table.currency)} in (${currencyList})`),
    check(
      "sale_payments_rate_is_valid",
      sql`(${rateColumnsCheck(table.rateFrom, table.rateTo, table.rate, table.rateEffectiveAt)})
        and (${col(table.rate)} is null or ${col(table.currency)} in (${col(table.rateFrom)}, ${col(table.rateTo)}))`,
    ),
    check("sale_payments_value_is_cents", safeIntegerCheck(table.valueMinor, 0)),
    check("sale_payments_created_at_is_integer", sql`typeof(${col(table.createdAt)}) = 'integer'`),
  ],
);
