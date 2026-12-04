// Núcleo reutilizable: TypeScript puro, sin React ni base de datos.
// Regla (ADR 0004): `core` no importa de `db`, `ui`, `apps` ni `modules`.
export const CORE_PACKAGE_NAME = "@mostrador-libre/core";
export * from "./catalog/import";
export * from "./catalog/product";
export * from "./money/index";
export * from "./sale/index";
export * from "./scale-barcode/scale-barcode";
export * from "./settings/setting";
export * from "./settings/store-configuration";
export * from "./ticket/index";
export * from "./users/pin";
export * from "./users/user";
