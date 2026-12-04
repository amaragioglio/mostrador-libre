// Esquema Drizzle, migraciones y acceso a datos de la base local (SQLite).
// Las migraciones SQL viven en `drizzle/` y la app las aplica al arrancar.

export {
  type Authentication,
  AuthenticationError,
  createAuthentication,
  type UserSession,
} from "./authentication";
export {
  createDatabase,
  type Database,
  InvalidSqlParamError,
  type SqlDriver,
  type SqlParam,
  type SqlRow,
  type SqlStatement,
} from "./client";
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
export {
  getSale,
  listSalesByDay,
  SaleAlreadyVoidedError,
  type SaleInput,
  SaleNotFoundError,
  type SaleStockContext,
  type SaleStockLine,
  type SaleStockMovements,
  type SaleVoid,
  type SavedSale,
  type SaveSaleOptions,
  saveSale,
  type VoidSaleInput,
  type VoidSaleOptions,
  voidSale,
} from "./sales";
export * as schema from "./schema";
export { getSetting, setSetting } from "./settings";
export { createStoreConfiguration, getStoreConfiguration } from "./store-configuration";
