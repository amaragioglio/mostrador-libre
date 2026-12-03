import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { test as base } from "@playwright/test";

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
      async (command: string, args: { db: string; query?: string; values?: SQLInputValue[] }) => {
        if (command === "plugin:sql|load") return args.db;
        const query = args.query ?? "";
        const write = /^(insert|update)/i.test(query);
        const read = /^select .* from "products"/i.test(query);
        const rateRead = /^select .* from "exchange_rates"/i.test(query);
        const configurationRead = /^select .* from "store_configuration"/i.test(query);
        const configurationWrite = /^insert into "store_configuration"/i.test(query);
        if (
          (write && storage.failNext === "write") ||
          (read && storage.failNext === "read") ||
          (rateRead && storage.failNext === "rateRead") ||
          (configurationRead && storage.failNext === "configurationRead") ||
          (configurationWrite && storage.failNext === "configurationWrite")
        ) {
          if (write) storage.failNext = undefined;
          throw new Error("Error simulado del disco");
        }
        if (write && storage.writeDelay > 0)
          await new Promise((resolve) => setTimeout(resolve, storage.writeDelay));
        const statement = storage.sqlite.prepare(query);
        if (command === "plugin:sql|select") return statement.all(...(args.values ?? []));
        if (command === "plugin:sql|execute") {
          const result = statement.run(...(args.values ?? []));
          return [Number(result.changes), Number(result.lastInsertRowid)];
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
