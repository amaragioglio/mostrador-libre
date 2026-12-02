import { drizzle, type SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import { DuplicateColumnError, selectedColumnCount } from "./row-shape";
import * as schema from "./schema";

/** Una fila tal como la devuelve SQLite: columna → valor. */
export type SqlRow = Record<string, unknown>;

/**
 * Lo mínimo que este paquete necesita de SQLite. El `Database` del plugin
 * `sql` de Tauri lo cumple tal cual; en las pruebas lo cumple `node:sqlite`.
 */
export interface SqlDriver {
  execute(query: string, bindValues: unknown[]): Promise<unknown>;
  select(query: string, bindValues: unknown[]): Promise<SqlRow[]>;
}

export type Database = SqliteRemoteDatabase<typeof schema>;

/**
 * Conecta Drizzle con SQLite. Las funciones de acceso reciben este `Database`
 * y siempre leen las columnas por nombre, con sus tipos.
 *
 * Aviso: las transacciones de Drizzle (`db.transaction`) todavía no sirven con
 * el plugin de Tauri, porque cada sentencia puede ir por otra conexión del pool.
 * La venta en una sola transacción (regla 8) necesita su propio comando.
 */
export function createDatabase(driver: SqlDriver): Database {
  return drizzle(
    async (query, params, method) => {
      if (method === "run") {
        await driver.execute(query, params);
        return { rows: [] };
      }
      // Drizzle espera cada fila como lista de valores en el orden del SELECT
      // que él mismo escribió. Tauri y node:sqlite devuelven las columnas en
      // ese orden; Drizzle vuelve a ponerles nombre y tipo.
      const objects = await driver.select(query, params);
      // Dos columnas con el mismo nombre (p. ej. `id` en un JOIN) quedan en una
      // sola clave del objeto y correrían los valores de lugar: mejor fallar.
      const expected = selectedColumnCount(query);
      const first = objects[0];
      if (first && expected !== undefined && Object.keys(first).length !== expected) {
        throw new DuplicateColumnError(expected, Object.keys(first).length, query);
      }
      const rows = objects.map((row) => Object.values(row));
      if (method === "get") {
        // Sin filas, Drizzle espera `undefined` y devuelve `undefined`.
        return { rows: rows[0] as unknown[] };
      }
      return { rows };
    },
    { schema },
  );
}
