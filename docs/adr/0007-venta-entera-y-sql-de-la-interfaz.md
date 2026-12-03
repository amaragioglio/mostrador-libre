# 0007 — Cómo se guarda una venta entera y qué SQL puede ejecutar la interfaz

**Estado:** aceptada (opción C, aprobada por Andrés el 2026-12-02) · **Fecha:** 2026-12-02 · **Issues:** #25, #30

## Contexto

La regla 8 de AGENTS.md dice: **una venta se guarda entera o no se guarda.** Una venta son varias filas (encabezado, una línea por producto, cada medio de pago, los movimientos de stock), así que hace falta una transacción: o entran todas o no entra ninguna.

Hoy la interfaz abre la base con el plugin oficial `sql` de Tauri (`load`), escribe con `execute` y lee con `select`. Drizzle arma el SQL en TypeScript y se lo pasa al plugin. Revisando el código de `tauri-plugin-sql` 2.6.0 (el que fija `Cargo.lock`) aparecen tres problemas:

1. **Las transacciones no funcionan.** El plugin abre un *pool* de sqlx con los valores por defecto: hasta 10 conexiones, sin opción para cambiarlo. Cada llamada (`execute` o `select`) usa la conexión que esté libre. Si la interfaz manda `BEGIN`, los `INSERT` y `COMMIT` como llamadas separadas, cada una puede ir por una conexión distinta. Entonces el `ROLLBACK` deshace una transacción vacía y lo que ya se escribió queda. `db.transaction` de Drizzle hace justamente eso, así que no protege nada. La prueba de concepto lo muestra (ver abajo).
2. **`select` también escribe.** El comando `select` ejecuta cualquier SQL (`fetch_all`), sin revisar que sea una lectura. Si se quita `sql:allow-execute` y se deja `sql:allow-select`, la interfaz todavía puede hacer `DELETE`, `DROP` o `ATTACH` por `select`. Quitar `execute` solo no cierra nada.
3. **La interfaz elige qué archivo abrir.** `load` acepta cualquier ruta desde la interfaz y no la normaliza: una ruta relativa que sube de carpeta, o una absoluta, abre una base fuera de la carpeta de Mostrador Libre. `ATTACH` permite lo mismo (comentario de Andrés en #25).

Además, el plugin manda todos los números como decimales (`f64`). Un entero mayor que 2^53 pierde precisión antes de llegar a SQLite. Los `CHECK` de la base impiden que se guarde un `REAL`, pero el dato ya llegó mal.

**Qué riesgo cubrimos.** La app no carga nada de internet y la CSP es estricta, así que el código que corre en la interfaz es el nuestro. El riesgo principal son **nuestros propios errores**: una venta a medias, o un `DELETE` que se escapó en un cambio. El riesgo secundario es un script inyectado. Las decisiones de aquí son sobre todo para que un error no pueda romper la caja.

## Opciones evaluadas

### A. Un comando de Rust por cada operación crítica

`save_sale`, `close_cash_session`, `record_stock_movement`… Cada comando recibe datos con tipos (no SQL), los escribe con SQL fijo en Rust dentro de una transacción, y la interfaz pierde `execute`.

- ✅ Atómico. La interfaz no puede mandar SQL propio para esas tablas. Los enteros llegan como enteros.
- ❌ El SQL de escritura y parte de las reglas pasan a Rust: el esquema queda escrito dos veces (Drizzle en TS y SQL a mano en Rust) y en dos lenguajes. Cada operación nueva necesita Rust, y el resto del equipo (y el dueño del repo) trabaja en TypeScript. Va contra el ADR 0004: la lógica vive en `core`.
- ❌ Para cerrar de verdad la superficie también hay que sacar `select` (punto 2 del contexto), así que las lecturas igual necesitan su propio comando.

### B. Pool de una sola conexión y escrituras en fila desde TypeScript

- ❌ El plugin no deja configurar el tamaño del pool: habría que hacer un fork o escribir el acceso en Rust de todos modos.
- ❌ Aun con una conexión, la transacción ocupa varias llamadas. Si la ventana se recarga o falla entre `BEGIN` y `COMMIT`, la conexión queda con una transacción abierta y **todo lo que se escriba después entra en ella** y se pierde al cerrar la app. Es justo lo que queremos evitar.
- ❌ Hace falta un candado en TypeScript para que otra pantalla no escriba en medio de una venta. Y la superficie no cambia: `execute`, `select` y `load` siguen abiertos.

### C. Rust es dueño de la base y la interfaz manda cada escritura entera en una sola llamada (**propuesta**)

- Rust abre la base **en una ruta fija** (el mismo archivo y la misma carpeta de hoy) al arrancar la app, aplica las migraciones y activa WAL y las claves foráneas. La interfaz ya no abre nada ni elige rutas.
- Dos grupos de conexiones en Rust:
  - **Escritura: una sola conexión.** SQLite solo admite un escritor a la vez, así que esto no le quita velocidad a la app, y las escrituras quedan en fila sin candados en TypeScript.
  - **Lectura: conexiones de solo lectura** (`read_only`). Con WAL, leer no bloquea a la caja.
- Dos comandos propios:
  - `db_select(sql, params)`: corre en una conexión de solo lectura. Drizzle sigue armando las consultas igual que hoy.
  - `db_transaction(statements)`: recibe la lista completa de sentencias (`{ sql, params }`) que armó Drizzle con `db.batch([...])`, después de validar con Zod en `core`. Rust las corre **en una transacción, en la conexión de escritura**. Si una falla, se deshace todo y se devuelve el error. Una escritura suelta es una lista de un elemento.
- **Solo Rust controla la transacción.** Rust la abre y la cierra; el SQL recibido corre con un *autorizador* de SQLite (`sqlite3_set_authorizer`) que niega `BEGIN`, `COMMIT`/`END`, `ROLLBACK`, `SAVEPOINT`/`RELEASE`, `ATTACH` y `DETACH`. SQLite llama al autorizador al preparar **cada** sentencia, también cada una de un texto con varias (sqlx 0.8 las acepta), así que un `COMMIT` escondido no puede guardar media venta. En la conexión de lectura el mismo autorizador queda siempre prendido: así tampoco puede `ATTACH` ni `VACUUM INTO` (que copia la base a otro archivo y por dentro hace un `ATTACH`). Esto va **con los comandos iniciales**, no después (revisión de Codex en #44). El autorizador queda instalado siempre y lo controla una bandera **por conexión**. Rust la prende antes de mandar el SQL recibido y la apaga **solo cuando ya recibió el resultado de todas las sentencias**, porque SQLite corre en otro hilo y podría tener una sentencia encolada. Si la llamada se cancela a mitad de camino (por ejemplo, la ventana se cierra), la bandera **no se apaga**: la conexión se cierra en vez de volver al pool, lo que estaba encolado corre todavía protegido y SQLite deshace la transacción al cerrar. El pool abre una conexión nueva con su bandera apagada. Rust abre y cierra la transacción con sentencias que no entran en la caché de sqlx, y el SQL recibido tampoco usa la caché, así que toda sentencia de la interfaz pasa por el autorizador.
- Los valores que acepta Rust son enteros, texto y nulo. Un número con decimales se rechaza antes de llegar a SQLite (reglas 1 y 2).
- Se quita `tauri-plugin-sql` (Rust y JS) y sus permisos.

Pros:
- ✅ **La regla 8 se cumple por cómo está hecho:** una llamada es una transacción. No existe una transacción "abierta" entre dos llamadas que una recarga pueda dejar colgada.
- ✅ La lógica sigue en `core` y el SQL sigue en Drizzle: un solo lugar (ADR 0004, regla 7). Rust queda chico (unas 100 líneas) y sin reglas de negocio.
- ✅ La ruta de la base la fija Rust (resuelve el comentario de #25) y el autorizador impide abrir o crear otros archivos desde el SQL. Las lecturas no modifican la base. Los enteros llegan exactos.
- ✅ Las instalaciones existentes pueden seguir andando si se cumple el contrato de migraciones de abajo (Consecuencias).

Contras:
- ❌ Código propio en Rust en lugar del plugin oficial. Es un cambio de stack (por eso este ADR) y queda a nuestro cargo mantenerlo, aunque es poco.
- ❌ **El canal de escritura todavía acepta cualquier escritura sobre la base:** no puede cerrar la transacción ni tocar otros archivos, pero un script inyectado o un error nuestro podría mandar un `DELETE`, un `UPDATE` de un registro histórico o un `INSERT OR REPLACE` por `db_transaction`. Hoy se acepta por la CSP y porque no hay contenido remoto. El siguiente paso (abajo) lo cierra.
- ❌ No se puede leer en medio de la transacción: la interfaz lee primero, `core` arma la venta completa y después se guarda de una vez. Para una venta es lo natural. Si algún día hace falta "leer y escribir" en una sola transacción (por ejemplo, numerar tickets sin huecos), ese caso puntual tendrá su comando propio al estilo de la opción A.

## Decisión

**Opción C.** Rust abre la base en una ruta fija y expone solo `db_select` (conexión de solo lectura) y `db_transaction` (una llamada = una transacción en la única conexión de escritura). Se deja de usar el plugin `sql`.

**Desde el primer día, en los dos canales:** el autorizador mínimo de arriba (control de transacción, `ATTACH`/`DETACH`; en lectura, por lo mismo, `VACUUM INTO`). Con sus pruebas: cierre anticipado, varias sentencias en un texto, savepoints, `ATTACH` y `VACUUM INTO`.

**Paso siguiente, en su propio issue:** una política por operación y por tabla en la conexión de escritura. Negar solo `SQLITE_DELETE` **no alcanza** para las reglas 3 y 6: `INSERT OR REPLACE` (y un `ON CONFLICT … DO UPDATE`) sustituye filas sin pedir permiso de `DELETE`, y un `UPDATE` puede cambiar un registro que debe conservar su historia. Ese issue define qué tablas son de solo inserción (ventas, líneas, pagos, movimientos de stock), cuáles admiten `UPDATE` y de qué columnas, y niega `DELETE`, `DROP`, `ALTER` y los `PRAGMA` que cambian cosas. Su criterio de aceptación incluye pruebas de sustitución con `REPLACE`/upsert y de modificación de registros históricos. Las migraciones corren en otra conexión, sin autorizador.

## Permisos de Tauri propuestos

| | Antes | Después |
| --- | --- | --- |
| Capability `main` | `sql:allow-load`, `sql:allow-select`, `sql:allow-execute` | `allow-db-select`, `allow-db-transaction` |

- Los dos comandos se declaran en `build.rs` (`tauri_build::Attributes::new().app_manifest(AppManifest::new().commands(&["db_select", "db_transaction"]))`). Así Tauri genera un permiso `allow-…` para cada uno y **niega cualquier otro comando** que no esté en la lista.
- Sin `sql:allow-load`: la interfaz ya no elige qué archivo abrir.
- Sin ningún permiso `sql:*`: el plugin se quita.
- La prueba `apps/app/src/tauri-config.test.ts` se actualiza para exigir exactamente estos dos permisos.

| Permiso | Qué permite | Qué queda de riesgo |
| --- | --- | --- |
| `allow-db-select` | Leer la base de Mostrador Libre | No modifica la base ni abre otros archivos (`ATTACH`, `VACUUM INTO`) gracias al autorizador. Puede leer todas las tablas |
| `allow-db-transaction` | Escribir, siempre entero o nada | No controla la transacción ni sale del archivo. Hasta el paso siguiente, cualquier `INSERT`/`UPDATE`/`DELETE`/`REPLACE` sobre la base |

## Prueba de concepto

`apps/app/src-tauri/src/transaction_poc.rs`, con `cargo test` dentro de `apps/app/src-tauri` (también corre en CI, en el workflow de Windows). Solo se compila en las pruebas. Usa tablas de juguete, porque el esquema real de la venta llega con su propio issue.

1. **Venta con 3 líneas y falla en la 2.ª** (cantidad 0, que el `CHECK` rechaza): con `run_transaction` (el corazón de `db_transaction`) no queda ni el encabezado ni ninguna línea. Después, la misma venta corregida se guarda entera.
2. **`BEGIN` y `ROLLBACK` por separado en un pool** (lo que hace hoy `db.transaction` con el plugin): el encabezado queda guardado aunque la venta falló.
3. **Conexión de solo lectura:** lee bien y rechaza `INSERT`, `UPDATE`, `DELETE` y `DROP`.
4. **El SQL recibido no puede cerrar la transacción:** `COMMIT`, `END` o `ROLLBACK` en el medio, `SAVEPOINT`/`RELEASE`, un `COMMIT` dentro de un texto con varias sentencias y `ATTACH` se rechazan y no queda nada guardado. Después, una venta normal se guarda entera.
5. **El canal de lectura no copia ni adjunta otros archivos:** `VACUUM INTO`, `ATTACH` y `BEGIN` se rechazan y no se crea ninguna copia.
6. **Una transacción cancelada se deshace y libera el escritor:** se cancela el futuro durante una consulta lenta, con el encabezado ya escrito, y el mismo escritor guarda después una venta normal con el mismo id.
7. **Un `COMMIT` encolado antes de cancelar no corre sin protección:** el hilo de SQLite se detiene justo antes de decidir sobre el `COMMIT` de la interfaz, la prueba cancela el futuro y lo deja seguir. El `COMMIT` se rechaza, no queda el encabezado y el escritor vuelve a aceptar la venta. La prueba usa una pausa sincronizada, no tiempos. Con una bandera que se apaga en un `Drop`, falla.

## Consecuencias

- Implementación, en issues separados y en este orden:
  1. Módulo `db` en Rust: abrir en ruta fija, migraciones (con el contrato de abajo), los dos grupos de conexiones, los dos comandos y el autorizador mínimo en ambos canales. Quitar el plugin `sql`. En la interfaz, `apps/app/src/db/database.ts` pasa a llamar a los comandos (`SqlDriver` sobre `invoke`), y lo que hoy hace `configureSqlite` (WAL y claves foráneas) pasa a las opciones de conexión en Rust.
  2. Guardar la venta con `db.batch([...])` → `db_transaction`.
  3. La política por operación y tabla de la conexión de escritura (reglas 3 y 6).
- Al implementarse, AGENTS.md cambia la fila del stack "SQLite en el dispositivo, vía el plugin oficial `sql` de Tauri" por "SQLite en el dispositivo, vía sqlx desde Rust (ADR 0007)".
- **Contrato de migraciones** (requisito verificable del paso 1). Se conserva:
  - el archivo `app_config_dir()/mostrador-libre.db`;
  - las versiones **1, 2 y 3** registradas hoy en `lib.rs`, con los mismos bytes de SQL (sqlx guarda su checksum en `_sqlx_migrations`).

  Los prefijos de Drizzle (`0000`, `0001`, `0002`) **no** son las versiones: el migrador nuevo usa la misma correspondencia que hoy (`0000` → 1, …), y compartir el nombre de la tabla no basta. La prueba de aceptación:
  1. abre una base temporal creada por el plugin actual, con datos;
  2. la migra con el acceso nuevo;
  3. la reabre sin reaplicar migraciones;
  4. comprueba que una migración fallida revierte sus cambios y no deja habilitar la app.
- `db.transaction` de Drizzle no se usa nunca en la app; las escrituras de varias filas van con `db.batch`.
- Las pruebas de Rust pasan a correr en CI.

## Alternativas descartadas

- **Seguir con `db.transaction` de Drizzle sobre el plugin:** no es atómico (punto 1 del contexto, prueba 2).
- **A. Un comando de Rust por operación:** duplica el esquema y saca la lógica de `core`. Queda para casos puntuales que necesiten leer y escribir en la misma transacción.
- **B. Pool de una conexión desde TypeScript:** el plugin no lo permite, y una transacción repartida en varias llamadas puede quedar abierta si la ventana se recarga.
