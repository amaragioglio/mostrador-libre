import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Comprueba que Rust registra todas las migraciones y que la interfaz solo usa sus dos comandos.
const appDir = join(import.meta.dirname, "..", "..");
const dbRs = readFileSync(join(appDir, "src-tauri", "src", "db.rs"), "utf8");
const cargoToml = readFileSync(join(appDir, "src-tauri", "Cargo.toml"), "utf8");
const packageJson = JSON.parse(readFileSync(join(appDir, "package.json"), "utf8")) as {
  dependencies: Record<string, string>;
};
const journal = JSON.parse(
  readFileSync(
    join(appDir, "..", "..", "packages", "db", "drizzle", "meta", "_journal.json"),
    "utf8",
  ),
) as { entries: { idx: number; tag: string }[] };

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

describe("base local de la app", () => {
  beforeEach(() => {
    vi.resetModules();
    invoke.mockReset();
  });

  it("Rust registra todas las migraciones de Drizzle, en orden", () => {
    const registered = [
      ...dbRs.matchAll(
        /\(\s*(\d+),\s*"\w+",\s*include_str!\("\.\.\/\.\.\/\.\.\/\.\.\/packages\/db\/drizzle\/([\w-]+)\.sql"\),?\s*\)/g,
      ),
    ].map(([, version, tag]) => ({ version: Number(version), tag }));

    expect(registered).toEqual(
      journal.entries.map((entry) => ({ version: entry.idx + 1, tag: entry.tag })),
    );
  });

  it("Rust sigue abriendo el mismo archivo que antes", () => {
    expect(dbRs).toContain('pub const DATABASE_FILE: &str = "mostrador-libre.db";');
  });

  it("ya no usa el plugin sql de Tauri", () => {
    expect(cargoToml).not.toMatch(/tauri-plugin-sql/);
    expect(packageJson.dependencies["@tauri-apps/plugin-sql"]).toBeUndefined();
  });

  it("al abrir, comprueba que Rust tiene la base lista", async () => {
    invoke.mockResolvedValue([[1]]);
    const { openDatabase } = await import("./database");

    await openDatabase();

    expect(invoke).toHaveBeenCalledWith("db_select", { sql: "select 1", params: [] });
  });

  it("abre la base una sola vez aunque se pida varias veces", async () => {
    invoke.mockResolvedValue([[1]]);
    const { openDatabase } = await import("./database");

    const [first, second] = await Promise.all([openDatabase(), openDatabase()]);
    expect(first).toBe(second);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("falla con el mensaje de Rust si no pudo abrir la base o aplicar una migración", async () => {
    invoke.mockRejectedValue(
      "No se pudo aplicar una migración: migration 1 was previously applied but has been modified",
    );
    const { openDatabase } = await import("./database");
    await expect(openDatabase()).rejects.toMatch(/migración/);
  });

  it("las consultas van por db_select y las escrituras por db_transaction", async () => {
    invoke.mockImplementation(async (command: string, args: { statements?: unknown[] }) =>
      command === "db_transaction" ? (args.statements ?? []).map(() => []) : [[1]],
    );
    const { schema } = await import("@mostrador-libre/db");
    const { openDatabase } = await import("./database");
    const db = await openDatabase();

    await db.select().from(schema.settings);
    await db.batch([
      db.insert(schema.settings).values({
        id: "s1",
        key: "a",
        value: "1",
        createdAt: new Date(1_000),
        updatedAt: new Date(1_000),
      }),
      db.insert(schema.settings).values({
        id: "s2",
        key: "b",
        value: "2",
        createdAt: new Date(1_000),
        updatedAt: new Date(1_000),
      }),
    ]);

    const commands = invoke.mock.calls.map(([command]) => command);
    expect(commands).toEqual(["db_select", "db_select", "db_transaction"]);
    const [, args] = invoke.mock.calls[2] as [string, { statements: { sql: string }[] }];
    expect(args.statements).toHaveLength(2);
  });
});
