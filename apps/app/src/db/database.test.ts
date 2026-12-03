import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Comprueba que la app y el plugin de Tauri usan la misma base y todas las migraciones.
const appDir = join(import.meta.dirname, "..", "..");
const libRs = readFileSync(join(appDir, "src-tauri", "src", "lib.rs"), "utf8");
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

const load = vi.fn();
vi.mock("@tauri-apps/plugin-sql", () => ({ default: { load } }));

/** Imita lo que responde SQLite a los PRAGMA que corre `configureSqlite`. */
function fakeSqlite(journalMode: string) {
  return {
    execute: vi.fn(async () => ({ rowsAffected: 0 })),
    select: vi.fn(async (query: string) => {
      if (query.startsWith("PRAGMA journal_mode")) return [{ journal_mode: journalMode }];
      if (query === "PRAGMA foreign_keys") return [{ foreign_keys: 1 }];
      return [];
    }),
  };
}

describe("base local de la app", () => {
  beforeEach(() => {
    vi.resetModules();
    load.mockReset();
  });

  it("la interfaz y Rust abren el mismo archivo", async () => {
    const { DATABASE_URL } = await import("./database");
    expect(libRs).toContain(`const DATABASE_URL: &str = "${DATABASE_URL}";`);
  });

  it("Rust registra todas las migraciones de Drizzle, en orden", () => {
    const registered = [
      ...libRs.matchAll(
        /version: (\d+),[\s\S]*?include_str!\(\s*"\.\.\/\.\.\/\.\.\/\.\.\/packages\/db\/drizzle\/([\w-]+)\.sql"\s*\)/g,
      ),
    ].map(([, version, tag]) => ({ version: Number(version), tag }));

    expect(registered).toEqual(
      journal.entries.map((entry) => ({ version: entry.idx + 1, tag: entry.tag })),
    );
  });

  it("el plugin de Rust y el de JavaScript son de la misma versión menor y solo traen SQLite", () => {
    const rust = cargoToml.match(
      /tauri-plugin-sql = \{ version = "~(\d+\.\d+)\.\d+", features = \["sqlite"\] \}/,
    );
    const js = packageJson.dependencies["@tauri-apps/plugin-sql"]?.match(/^~(\d+\.\d+)\.\d+$/);
    expect(rust?.[1]).toBeDefined();
    expect(rust?.[1]).toBe(js?.[1]);
  });

  it("al abrir: carga la base con el plugin (que aplica las migraciones) y activa WAL", async () => {
    const sqlite = fakeSqlite("wal");
    load.mockResolvedValue(sqlite);
    const { DATABASE_URL, openDatabase } = await import("./database");

    await openDatabase();

    expect(load).toHaveBeenCalledWith(DATABASE_URL);
    expect(sqlite.select).toHaveBeenCalledWith("PRAGMA journal_mode = WAL", []);
    expect(sqlite.execute).toHaveBeenCalledWith("PRAGMA foreign_keys = ON", []);
  });

  it("abre la base una sola vez aunque se pida varias veces", async () => {
    load.mockResolvedValue(fakeSqlite("wal"));
    const { openDatabase } = await import("./database");

    const [first, second] = await Promise.all([openDatabase(), openDatabase()]);
    expect(first).toBe(second);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("falla si la base no queda en modo WAL", async () => {
    load.mockResolvedValue(fakeSqlite("delete"));
    const { openDatabase } = await import("./database");
    await expect(openDatabase()).rejects.toThrow(/WAL/);
  });

  it("falla si el plugin no puede abrir la base o aplicar una migración", async () => {
    load.mockRejectedValue(new Error("migration 1 was previously applied but has been modified"));
    const { openDatabase } = await import("./database");
    await expect(openDatabase()).rejects.toThrow(/migration/);
  });
});
