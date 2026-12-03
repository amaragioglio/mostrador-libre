// Esquema Drizzle, migraciones y acceso a datos de la base local (SQLite).
// Las migraciones SQL viven en `drizzle/` y la app las aplica al arrancar.
export { createDatabase, type Database, type SqlDriver, type SqlRow } from "./client";
export { configureSqlite, DatabaseSetupError } from "./configure";
export {
  type ExchangeRateInput,
  getExchangeRateForDate,
  type SavedExchangeRate,
  type SaveExchangeRateOptions,
  saveExchangeRate,
} from "./exchange-rates";
export { uuidv7 } from "./id";
export {
  createProduct,
  DuplicateBarcodeError,
  deactivateProduct,
  findActiveProductByBarcode,
  getProduct,
  type ImportProductsResult,
  importProducts,
  listActiveProducts,
  ProductNotFoundError,
  type SkippedImport,
  updateProduct,
} from "./products";
export { DuplicateColumnError } from "./row-shape";
export * as schema from "./schema";
export { getSetting, setSetting } from "./settings";
