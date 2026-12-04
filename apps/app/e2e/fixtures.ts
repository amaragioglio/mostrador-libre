import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { SqlDriver } from "@mostrador-libre/db";
import { test as base } from "@playwright/test";

interface Statement {
  sql: string;
  params?: SQLInputValue[];
}

/** Filas como listas, en el orden de las columnas: igual que `db_select` en Rust. */
function all(sqlite: DatabaseSync, { sql, params }: Statement): unknown[][] {
  const statement = sqlite.prepare(sql);
  statement.setReturnArrays(true);
  // `setReturnArrays` cambia la forma de las filas; los tipos de node:sqlite no lo reflejan.
  return statement.all(...(params ?? [])) as unknown as unknown[][];
}

/** Como `db_transaction` en Rust: todas las sentencias en una transacción. */
function transaction(sqlite: DatabaseSync, statements: Statement[]): unknown[][][] {
  sqlite.exec("BEGIN");
  try {
    const results = statements.map((statement) => all(sqlite, statement));
    sqlite.exec("COMMIT");
    return results;
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
}

/** Para cargar datos desde la prueba con `createDatabase`, por el mismo camino que la app. */
export function sqliteDriver(sqlite: DatabaseSync): SqlDriver {
  return {
    select: async (sql, params) => all(sqlite, { sql, params }),
    transaction: async (statements) => transaction(sqlite, statements),
  };
}

interface TestStorage {
  sqlite: DatabaseSync;
  failNext: "read" | "rateRead" | "write" | "configurationRead" | "configurationWrite" | undefined;
  writeDelay: number;
}

export const test = base.extend<{ storage: TestStorage }>({
  storage: async ({ browserName }, use) => {
    const directory = mkdtempSync(join(tmpdir(), `mostrador-catalog-${browserName}-`));
    const sqlite = new DatabaseSync(join(directory, "test.db"));
    try {
      const migrations = join(import.meta.dirname, "../../../packages/db/drizzle");
      const journal = JSON.parse(readFileSync(join(migrations, "meta/_journal.json"), "utf8")) as {
        entries: { tag: string }[];
      };
      for (const entry of journal.entries) {
        sqlite.exec("BEGIN");
        sqlite.exec(readFileSync(join(migrations, `${entry.tag}.sql`), "utf8"));
        sqlite.exec("COMMIT");
      }
      await use({ sqlite, failNext: undefined, writeDelay: 0 });
    } finally {
      sqlite.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
  page: async ({ page, storage }, use) => {
    // Solo se reemplaza el transporte nativo. React, core y db corren sin mocks.
    await page.exposeFunction(
      "testSqlInvoke",
      async (
        command: string,
        args: { sql?: string; params?: SQLInputValue[]; statements?: Statement[] },
      ) => {
        if (command === "db_select") {
          const statement = { sql: args.sql ?? "", params: args.params ?? [] };
          if (
            (storage.failNext === "read" && /^select .* from "products"/i.test(statement.sql)) ||
            (storage.failNext === "rateRead" &&
              /^select .* from "exchange_rates"/i.test(statement.sql)) ||
            (storage.failNext === "configurationRead" &&
              /^select .* from "store_configuration"/i.test(statement.sql))
          ) {
            throw new Error("Error simulado del disco");
          }
          return all(storage.sqlite, statement);
        }
        if (command === "db_transaction") {
          const statements = args.statements ?? [];
          const configurationWrite = statements.some(({ sql }) =>
            /^insert into "store_configuration"/i.test(sql),
          );
          if (
            storage.failNext === "write" ||
            (storage.failNext === "configurationWrite" && configurationWrite)
          ) {
            storage.failNext = undefined;
            throw new Error("Error simulado del disco");
          }
          if (storage.writeDelay > 0)
            await new Promise((resolve) => setTimeout(resolve, storage.writeDelay));
          return transaction(storage.sqlite, statements);
        }
        throw new Error(`Comando inesperado: ${command}`);
      },
    );
    await page.addInitScript(() => {
      Object.defineProperty(window, "__TAURI_INTERNALS__", {
        value: {
          invoke: (command: string, args: unknown) =>
            (
              window as unknown as {
                testSqlInvoke(command: string, args: unknown): Promise<unknown>;
              }
            ).testSqlInvoke(command, args),
        },
      });
    });
    await use(page);
  },
});

export { expect } from "@playwright/test";
