import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { createDatabase, type Database, type SqlDriver, type SqlRow } from "./client";

// Ayudas solo para pruebas: SQLite real de Node en lugar del plugin de Tauri.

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

/** Aplica cada migración entera en una transacción, como el plugin (sqlx). */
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

export function driverFor(sqlite: DatabaseSync): SqlDriver {
  return {
    async execute(query, bindValues) {
      return sqlite.prepare(query).run(...(bindValues as SQLInputValue[]));
    },
    async select(query, bindValues) {
      return sqlite.prepare(query).all(...(bindValues as SQLInputValue[])) as SqlRow[];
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
