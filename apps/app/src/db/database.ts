import { configureSqlite, createDatabase, type Database } from "@mostrador-libre/db";
import SqlitePlugin from "@tauri-apps/plugin-sql";

/** Debe ser igual a `DATABASE_URL` en src-tauri/src/lib.rs (lo verifica una prueba). */
export const DATABASE_URL = "sqlite:mostrador-libre.db";

let opening: Promise<Database> | undefined;

/**
 * Abre la base local una sola vez por sesión. Al abrirla, el plugin `sql` de
 * Tauri aplica las migraciones pendientes; después se activan WAL y las
 * claves foráneas. Si algo falla, la promesa se rechaza y la app no arranca.
 */
export function openDatabase(): Promise<Database> {
  opening ??= (async () => {
    const sqlite = await SqlitePlugin.load(DATABASE_URL);
    await configureSqlite(sqlite);
    return createDatabase(sqlite);
  })();
  return opening;
}
