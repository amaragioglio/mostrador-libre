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
export { uuidv7 } from "./id";
export {
  createProduct,
  DuplicateBarcodeError,
  deactivateProduct,
  findActiveProductByBarcode,
  getProduct,
  listActiveProducts,
  ProductNotFoundError,
  updateProduct,
} from "./products";
export { DuplicateColumnError } from "./row-shape";
export * as schema from "./schema";
export { getSetting, setSetting } from "./settings";
