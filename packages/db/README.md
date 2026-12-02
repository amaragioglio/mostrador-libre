# @mostrador-libre/db

Esquema, migraciones y funciones de acceso de la base local (SQLite, ADR 0001).

## Cómo está armado

| Archivo | Qué hace |
| --- | --- |
| `src/schema.ts` | Tablas en Drizzle. Fuente de verdad del esquema. |
| `drizzle/` | Migraciones SQL generadas desde el esquema. **No se editan a mano.** |
| `src/client.ts` | `createDatabase(driver)`: conecta Drizzle con SQLite (Tauri o `node:sqlite`). |
| `src/configure.ts` | `configureSqlite(driver)`: activa WAL y claves foráneas al abrir. |
| `src/products.ts`, `src/settings.ts` | Funciones de acceso tipadas. Validan con los esquemas Zod de `core`. |
| `src/id.ts` | `uuidv7()`: IDs de todas las tablas. |

La app (`apps/app`) abre la base con el plugin oficial `sql` de Tauri. Ese plugin
aplica las migraciones al abrir y anota cuáles ya corrió
(`apps/app/src-tauri/src/lib.rs`).

## Reglas

- Dinero en centavos (`INTEGER`), cantidades en milésimas (`INTEGER`), nunca `REAL`.
  Los `CHECK (typeof(...) = 'integer')` lo exigen dentro de la misma base.
- Nada se borra: los productos se desactivan (`deactivateProduct`).
- Toda escritura pasa por un esquema Zod de `core` antes de llegar a SQLite.

## Agregar una migración

1. Cambia `src/schema.ts`.
2. Genera el SQL: `pnpm --filter @mostrador-libre/db db:generate --name <que_cambia>`.
3. Revisa el `.sql` nuevo en `drizzle/`.
4. Súmalo en `migrations()` de `apps/app/src-tauri/src/lib.rs` con la versión siguiente.
   Una prueba de `apps/app` falla si te olvidas.
5. Nunca edites una migración ya publicada: el plugin guarda su checksum y la app
   no abriría en las PCs donde ya corrió. Para corregir, crea otra migración.

## Pruebas

`pnpm test` corre las funciones de acceso contra SQLite real (`node:sqlite`, incluido
en Node 24): en memoria, y en un archivo temporal para probar WAL.
