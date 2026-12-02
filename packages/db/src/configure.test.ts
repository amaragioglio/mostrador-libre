import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { configureSqlite, DatabaseSetupError } from "./configure";
import { applyMigrations, createTempDatabaseFile, driverFor } from "./sqlite.test-helper";

const cleanups: (() => void)[] = [];
afterEach(() => {
  // Primero se cierra la base y después se borra su carpeta (Windows no borra archivos abiertos).
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function openTempFile(options: { enableForeignKeyConstraints?: boolean } = {}): DatabaseSync {
  const file = createTempDatabaseFile();
  const sqlite = new DatabaseSync(file.path, options);
  cleanups.push(file.remove, () => sqlite.close());
  return sqlite;
}

describe("configureSqlite", () => {
  it("activa WAL y queda guardado en el archivo", async () => {
    const sqlite = openTempFile();
    applyMigrations(sqlite);
    await configureSqlite(driverFor(sqlite));
    expect(sqlite.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
  });

  it("activa las claves foráneas aunque la conexión las traiga apagadas", async () => {
    const sqlite = openTempFile({ enableForeignKeyConstraints: false });
    expect(sqlite.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 0 });
    await configureSqlite(driverFor(sqlite));
    expect(sqlite.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
  });

  it("las claves foráneas rechazan referencias a filas que no existen", async () => {
    const sqlite = openTempFile({ enableForeignKeyConstraints: false });
    await configureSqlite(driverFor(sqlite));
    sqlite.exec("CREATE TABLE parent (id TEXT PRIMARY KEY)");
    sqlite.exec("CREATE TABLE child (parent_id TEXT REFERENCES parent(id))");
    expect(() => sqlite.exec("INSERT INTO child VALUES ('no-existe')")).toThrow(/FOREIGN KEY/);
  });

  it("falla si no puede activar WAL (una base en memoria no lo admite)", async () => {
    const sqlite = new DatabaseSync(":memory:");
    cleanups.push(() => sqlite.close());
    await expect(configureSqlite(driverFor(sqlite))).rejects.toThrow(DatabaseSetupError);
  });
});
