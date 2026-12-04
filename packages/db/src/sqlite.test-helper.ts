import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import {
  createDatabase,
  type Database,
  firstKeyword,
  type SqlDriver,
  type SqlParam,
  type SqlRow,
} from "./client";

// Ayudas solo para pruebas: SQLite real de Node en lugar de los comandos de Rust.

const migrationsDir = join(import.meta.dirname, "..", "drizzle");

interface Journal {
  entries: { idx: number; tag: string }[];
}

/** Migraciones en orden, leídas igual que las lee la app (drizzle/meta/_journal.json). */
export function migrations(): { version: number; tag: string; sql: string }[] {
  const journal = JSON.parse(
    readFileSync(join(migrationsDir, "meta", "_journal.json"), "utf8"),
  ) as Journal;
  return journal.entries.map((entry) => ({
    version: entry.idx + 1,
    tag: entry.tag,
    sql: readFileSync(join(migrationsDir, `${entry.tag}.sql`), "utf8"),
  }));
}

/** Aplica cada migración entera en una transacción, como la app (sqlx, en Rust). */
export function applyMigrations(sqlite: DatabaseSync): void {
  for (const migration of migrations()) {
    sqlite.exec("BEGIN");
    try {
      sqlite.exec(migration.sql);
      sqlite.exec("COMMIT");
    } catch (error) {
      sqlite.exec("ROLLBACK");
      throw error;
    }
  }
}

const TRANSACTION_CONTROL = ["begin", "commit", "end", "rollback", "savepoint", "release"];

/**
 * Hace lo mismo que los comandos de Rust (src-tauri/src/db.rs) con `node:sqlite`:
 * filas como listas en el orden de las columnas, `select` solo para consultas y
 * cada `transaction` entera o nada.
 */
export function driverFor(sqlite: DatabaseSync): SqlDriver {
  const all = (sql: string, params: SqlParam[]): SqlRow[] => {
    const statement = sqlite.prepare(sql);
    statement.setReturnArrays(true);
    return statement.all(...(params as SQLInputValue[])) as unknown as SqlRow[];
  };
  return {
    async select(sql, params) {
      if (!["select", "with", "values"].includes(firstKeyword(sql))) {
        throw new Error(`db_select solo acepta consultas (SELECT): ${sql}`);
      }
      return all(sql, params);
    },
    async transaction(statements) {
      for (const { sql } of statements) {
        if (TRANSACTION_CONTROL.includes(firstKeyword(sql))) {
          throw new Error(`No se permite controlar la transacción desde la interfaz: ${sql}`);
        }
      }
      sqlite.exec("BEGIN");
      try {
        const results = statements.map(({ sql, params }) => all(sql, params));
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

export interface TestDatabase {
  sqlite: DatabaseSync;
  driver: SqlDriver;
  db: Database;
  close(): void;
}

/** Base en memoria con todas las migraciones aplicadas. */
export function createTestDatabase(): TestDatabase {
  const sqlite = new DatabaseSync(":memory:");
  applyMigrations(sqlite);
  const driver = driverFor(sqlite);
  return { sqlite, driver, db: createDatabase(driver), close: () => sqlite.close() };
}

/** Archivo temporal: hace falta para probar WAL, que no existe en memoria. */
export function createTempDatabaseFile(): { path: string; remove(): void } {
  const dir = mkdtempSync(join(tmpdir(), "mostrador-libre-db-"));
  return {
    path: join(dir, "test.db"),
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}
