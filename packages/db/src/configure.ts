import type { SqlDriver } from "./client";

export class DatabaseSetupError extends Error {
  override name = "DatabaseSetupError";
}

/**
 * Deja SQLite como la necesita la app, cada vez que abre:
 * - WAL: una venta no bloquea las lecturas y un corte de luz no corrompe el
 *   archivo. Queda guardado en el archivo de la base.
 * - Claves foráneas activas: SQLite las trae apagadas por defecto. El plugin
 *   de Tauri (sqlx) ya las activa en cada conexión; aquí se exige y verifica.
 */
export async function configureSqlite(driver: SqlDriver): Promise<void> {
  const [journal] = await driver.select("PRAGMA journal_mode = WAL", []);
  if (journal?.journal_mode !== "wal") {
    throw new DatabaseSetupError(
      `No se pudo activar el modo WAL (quedó "${String(journal?.journal_mode)}")`,
    );
  }

  await driver.execute("PRAGMA foreign_keys = ON", []);
  const [foreignKeys] = await driver.select("PRAGMA foreign_keys", []);
  if (foreignKeys?.foreign_keys !== 1) {
    throw new DatabaseSetupError("No se pudieron activar las claves foráneas");
  }
}
