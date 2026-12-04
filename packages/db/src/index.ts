// Esquema Drizzle, migraciones y acceso a datos de la base local (SQLite).
// Las migraciones SQL viven en `drizzle/` y la app las aplica al arrancar.

export {
  type Authentication,
  AuthenticationError,
  createAuthentication,
  type UserSession,
} from "./authentication";
export { createDatabase, type Database, type SqlDriver, type SqlRow } from "./client";
export { configureSqlite, DatabaseSetupError } from "./configure";
export {
  type ExchangeRateInput,
  getExchangeRateForDate,
  type SavedExchangeRate,
  type SaveExchangeRateOptions,
  saveExchangeRate,
  toLocalIsoDate,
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
export { createStoreConfiguration, getStoreConfiguration } from "./store-configuration";
export {
  listStoreFeatures,
  StoreConfigurationMissingError,
  setStoreBusinessType,
  setStoreFeature,
} from "./store-features";
