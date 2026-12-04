import { createDatabase, type Database, type SqlDriver } from "@mostrador-libre/db";
import { invoke } from "@tauri-apps/api/core";

/**
 * Los dos comandos de Rust (src-tauri/src/db.rs, ADR 0007). Rust abre la base
 * en una ruta fija, aplica las migraciones y activa WAL y claves foráneas: la
 * interfaz no elige archivo ni puede escribir fuera de una transacción entera.
 */
export const tauriDriver: SqlDriver = {
  select: (sql, params) => invoke("db_select", { sql, params }),
  transaction: (statements) => invoke("db_transaction", { statements }),
};

let opening: Promise<Database> | undefined;

/**
 * Devuelve la base lista, una sola vez por sesión. Si Rust no pudo abrirla
 * (carpeta sin permisos, migración modificada...), la promesa se rechaza con
 * su mensaje y la app muestra el error en vez de arrancar.
 */
export function openDatabase(): Promise<Database> {
  opening ??= (async () => {
    await tauriDriver.select("select 1", []);
    return createDatabase(tauriDriver);
  })();
  return opening;
}
