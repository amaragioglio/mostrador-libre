import { drizzle, type SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import * as schema from "./schema";

/**
 * Un valor para un `?` del SQL. Solo enteros exactos, texto y nulo: dinero y
 * cantidades son enteros (reglas 1 y 2 de AGENTS.md). Rust revisa lo mismo.
 */
export type SqlParam = string | number | null;

/** Una sentencia con sus valores, tal como la arma Drizzle. */
export interface SqlStatement {
  sql: string;
  params: SqlParam[];
}

/** Una fila: los valores en el orden de las columnas del SQL. */
export type SqlRow = unknown[];

/**
 * Lo mínimo que este paquete necesita de SQLite (ADR 0007). En la app lo
 * cumplen los comandos `db_select` y `db_transaction` de Rust; en las pruebas,
 * `node:sqlite`.
 */
export interface SqlDriver {
  /** Una consulta, en una conexión de solo lectura. */
  select(sql: string, params: SqlParam[]): Promise<SqlRow[]>;
  /**
   * Todas las sentencias en **una** transacción: o entran todas o ninguna.
   * Devuelve las filas de cada sentencia (para `RETURNING`), en orden.
   */
  transaction(statements: SqlStatement[]): Promise<SqlRow[][]>;
}

export type Database = SqliteRemoteDatabase<typeof schema>;

/** Un valor que no puede llegar exacto a SQLite (decimal, booleano, objeto...). */
export class InvalidSqlParamError extends TypeError {
  override name = "InvalidSqlParamError";
  constructor(readonly value: unknown) {
    super(`Valor no permitido en SQL: ${String(value)}. Solo enteros exactos, texto o nulo.`);
  }
}

function toSqlParams(params: unknown[]): SqlParam[] {
  return params.map((value) => {
    if (value === null || typeof value === "string" || Number.isSafeInteger(value)) {
      return value as SqlParam;
    }
    throw new InvalidSqlParamError(value);
  });
}

/** Primera palabra del SQL, saltando espacios y comentarios (igual que en Rust). */
export function firstKeyword(sql: string): string {
  let rest = sql;
  for (;;) {
    rest = rest.trimStart();
    if (rest.startsWith("--")) {
      const end = rest.indexOf("\n");
      rest = end === -1 ? "" : rest.slice(end + 1);
    } else if (rest.startsWith("/*")) {
      const end = rest.indexOf("*/", 2);
      rest = end === -1 ? "" : rest.slice(end + 2);
    } else {
      break;
    }
  }
  return /^[a-z]*/i.exec(rest)?.[0].toLowerCase() ?? "";
}

/** Una consulta va por `select`; todo lo demás, por `transaction`. */
function isQuery(sql: string): boolean {
  return ["select", "with", "values"].includes(firstKeyword(sql));
}

/** Drizzle espera una sola fila (o `undefined`) para `.get()` y la lista para el resto. */
function shapeRows(rows: SqlRow[] | undefined, method: string): { rows: unknown[] } {
  const list = rows ?? [];
  return { rows: method === "get" ? (list[0] as unknown[]) : list };
}

/**
 * Conecta Drizzle con SQLite. Las funciones de acceso reciben este `Database`
 * y leen las columnas con sus tipos.
 *
 * - Cada escritura suelta es su propia transacción.
 * - **Varias escrituras que van juntas** (una venta) se mandan con
 *   `db.batch([...])`: viajan en una sola llamada y se guardan enteras o no se
 *   guardan (regla 8).
 * - `db.transaction` de Drizzle **no se usa**: abriría la transacción en una
 *   llamada y la cerraría en otra. Rust rechaza `BEGIN`/`COMMIT` sueltos.
 */
export function createDatabase(driver: SqlDriver): Database {
  return drizzle(
    async (sql, params, method) => {
      const values = toSqlParams(params);
      const rows =
        method !== "run" && isQuery(sql)
          ? await driver.select(sql, values)
          : (await driver.transaction([{ sql, params: values }]))[0];
      return shapeRows(rows, method);
    },
    async (batch) => {
      const statements = batch.map((query) => ({
        sql: query.sql,
        params: toSqlParams(query.params),
      }));
      const results = await driver.transaction(statements);
      return batch.map((query, index) => shapeRows(results[index], query.method));
    },
    { schema },
  );
}
