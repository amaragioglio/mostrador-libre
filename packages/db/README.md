# @mostrador-libre/db

Esquema, migraciones y funciones de acceso de la base local (SQLite, ADR 0001).

## Cómo está armado

| Archivo | Qué hace |
| --- | --- |
| `src/schema.ts` | Tablas en Drizzle. Fuente de verdad del esquema. |
| `drizzle/` | Migraciones SQL generadas desde el esquema. **No se editan a mano.** |
| `src/client.ts` | `createDatabase(driver)`: conecta Drizzle con SQLite (comandos de Rust o `node:sqlite`). |
| `src/products.ts`, `src/settings.ts` | Funciones de acceso tipadas. Validan con los esquemas Zod de `core`. |
| `src/sales.ts` | Ventas: `saveSale`, `voidSale`, `getSale`, `listSalesByDay`. |
| `src/id.ts` | `uuidv7()`: IDs de todas las tablas. |

La app (`apps/app`) no abre la base: lo hace Rust (`apps/app/src-tauri/src/db.rs`,
ADR 0007). Al arrancar la abre en una ruta fija, aplica las migraciones, anota cuáles
ya corrió y activa WAL y claves foráneas. La interfaz solo tiene dos comandos:

- `db_select`: consultas, en una conexión de **solo lectura**.
- `db_transaction`: una lista de sentencias que se guardan **enteras o no se guardan**,
  en la única conexión de escritura.

Las dos conexiones tienen un autorizador de SQLite: el SQL que manda la interfaz no puede
abrir ni cerrar la transacción (`BEGIN`, `COMMIT`, `SAVEPOINT`...) ni salir del archivo
(`ATTACH`, `VACUUM INTO`). Solo Rust controla la transacción.

## Reglas

- Dinero en centavos (`INTEGER`), cantidades en milésimas (`INTEGER`), nunca `REAL`.
  Los `CHECK (typeof(...) = 'integer')` lo exigen dentro de la misma base. El precio
  además tiene tope `Number.MAX_SAFE_INTEGER`: un entero mayor no se leería exacto.
- Nada se borra: los productos se desactivan (`deactivateProduct`).
- Toda escritura pasa por un esquema Zod de `core` antes de llegar a SQLite.
- **Varias escrituras que van juntas (una venta) se mandan con `db.batch([...])`**: viajan
  en una sola llamada a `db_transaction` y se guardan enteras o no se guardan (regla 8).
  `db.transaction` de Drizzle **no se usa**: Rust rechaza `BEGIN`/`COMMIT` sueltos.
- A SQLite solo llegan enteros exactos, texto y nulo. Un decimal, `NaN` o un booleano
  lanza `InvalidSqlParamError` antes de salir de la interfaz (y Rust lo vuelve a revisar).
- Un código de barras pertenece a un solo producto **activo** (índice único parcial
  `products_active_barcode_unique`). Los desactivados no cuentan. `createProduct` y
  `updateProduct` lanzan `DuplicateBarcodeError` con el id del producto que ya lo tiene.
- **Ventas** (`sales`, `sale_lines`, `sale_payments`): `saveSale` pasa el carrito y los
  pagos por `closeSale` de `core` y guarda todo en un solo `db.batch`. Cada pago guarda
  su moneda, su tasa y cuánto valió en la moneda de la venta. Una venta **no se borra
  ni se cambia**: `voidSale` registra quién, cuándo y por qué. La migración 7 agrega
  triggers que rechazan cualquier otro `UPDATE`, `DELETE` o `REPLACE` sobre esas tres tablas.
- Los movimientos de stock de una venta llegan con #37: `SaleStockMovements` es la
  interfaz, y sus sentencias van en el mismo `db.batch` que la venta.
- Las monedas válidas en la base son las de `SUPPORTED_CURRENCIES` de `core` (CHECK).
  Si sumas una moneda a `core`, genera una migración: una prueba te lo recuerda.

## Agregar una migración

1. Cambia `src/schema.ts`.
2. Genera el SQL: `pnpm --filter @mostrador-libre/db db:generate --name <que_cambia>`.
3. Revisa el `.sql` nuevo en `drizzle/`.
4. Súmalo en `MIGRATIONS` de `apps/app/src-tauri/src/db.rs` con la versión siguiente.
   Una prueba de `apps/app` falla si te olvidas.
5. Cambiar un `CHECK` obliga a SQLite a reconstruir la tabla: drizzle-kit genera
   `__new_<tabla>`, copia las filas y la renombra. sqlx corre cada migración en una
   transacción, donde `PRAGMA foreign_keys` no tiene efecto. Cuando haya claves
   foráneas, revisa que el `DROP TABLE` no choque con ellas.
6. drizzle-kit no genera triggers. Si una migración los necesita, se agregan al final del
   `.sql` generado **antes de publicarlo** (como en `0006_ventas.sql`).
7. Nunca edites una migración ya publicada: sqlx guarda su checksum y la app
   no abriría en las PCs donde ya corrió. Para corregir, crea otra migración.
8. Suma su checksum en `CHECKSUMS` de `apps/app/src-tauri/src/db/tests.rs`.

## Pruebas

`pnpm test` corre las funciones de acceso contra SQLite real (`node:sqlite`, incluido
en Node 24): en memoria, y en un archivo temporal para probar WAL.
