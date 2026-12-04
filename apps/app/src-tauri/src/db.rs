//! Base local del comercio (ADR 0007, opción C).
//!
//! Rust es dueño de la base: la abre en una ruta fija al arrancar, aplica las
//! migraciones de Drizzle y expone solo dos comandos a la interfaz:
//!
//! - `db_select(sql, params)`: lee, en una conexión de **solo lectura**.
//! - `db_transaction(statements)`: escribe la lista entera de sentencias en
//!   **una transacción**, en la **única** conexión de escritura. Una llamada es
//!   una transacción: o entran todas las sentencias o no entra ninguna
//!   (regla 8 de AGENTS.md).
//!
//! **Solo Rust controla la transacción.** Las dos conexiones tienen un
//! *autorizador* de SQLite que revisa cada sentencia al prepararla (también
//! cada una de un texto con varias) y niega `BEGIN`, `COMMIT`/`END`,
//! `ROLLBACK`, `SAVEPOINT`/`RELEASE`, `ATTACH` y `DETACH`. En lectura está
//! siempre prendido, lo que también bloquea `VACUUM INTO`. En escritura cada
//! conexión tiene su bandera: se prende antes de mandar el SQL recibido y se
//! apaga **solo después de recibir el resultado de todo ese SQL**. Si la
//! llamada se cancela a mitad de camino, la bandera queda prendida y la
//! conexión se cierra: lo que quedara encolado en el hilo de SQLite corre
//! protegido y SQLite deshace la transacción al cerrar (revisión de Codex en
//! #44).
//!
//! Aquí no hay reglas de negocio: el SQL lo arma Drizzle en TypeScript después
//! de validar con Zod en `core`.

use std::borrow::Cow;
use std::ffi::{c_char, c_int, c_void};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use libsqlite3_sys as ffi;

use serde::Deserialize;
use serde_json::{Number, Value};
use sqlx::pool::PoolConnection;
use sqlx::migrate::{Migration, MigrationSource, MigrationType, Migrator};
use sqlx::sqlite::{
    Sqlite, SqliteArguments, SqliteConnectOptions, SqliteConnection, SqliteJournalMode, SqlitePool,
    SqlitePoolOptions, SqliteRow,
};
use sqlx::{Column, Row, TypeInfo, ValueRef};

/// Nombre del archivo de la base, dentro de la carpeta de configuración de la
/// app. Es el mismo que usaba el plugin `sql`, así las bases que ya existen
/// siguen abriendo con sus datos.
pub const DATABASE_FILE: &str = "mostrador-libre.db";

/// El entero más grande que JavaScript representa exacto (`Number.MAX_SAFE_INTEGER`).
const MAX_SAFE_INTEGER: i64 = (1 << 53) - 1;

fn is_safe_integer(value: i64) -> bool {
    (-MAX_SAFE_INTEGER..=MAX_SAFE_INTEGER).contains(&value)
}

/// Conexiones de lectura. Con WAL, leer no bloquea la escritura ni al revés.
const READ_CONNECTIONS: u32 = 4;

/// Cuánto espera una conexión si la base está ocupada antes de fallar.
const BUSY_TIMEOUT: Duration = Duration::from_secs(5);

/// Migraciones que genera Drizzle en `packages/db/drizzle`, en orden.
///
/// Para agregar una: `pnpm --filter @mostrador-libre/db db:generate --name <nombre>`
/// y sumarla aquí con la versión siguiente. Nunca editar una ya publicada:
/// sqlx guarda su checksum y la app no abriría.
///
/// **Contrato de migraciones (ADR 0007):** versión, descripción y bytes del SQL
/// son los mismos que registraba el plugin `sql` (`0000` → 1, `0001` → 2, …),
/// así sqlx reconoce las ya aplicadas en las bases que ya existen. Las pruebas
/// fijan sus checksums.
type MigrationSpec = (i64, &'static str, &'static str);

const MIGRATIONS: &[MigrationSpec] = &[
    (
        1,
        "esquema_base",
        include_str!("../../../../packages/db/drizzle/0000_esquema_base.sql"),
    ),
    (
        2,
        "codigo_de_barras_unico",
        include_str!("../../../../packages/db/drizzle/0001_codigo_de_barras_unico.sql"),
    ),
    (
        3,
        "precio_entero_seguro",
        include_str!("../../../../packages/db/drizzle/0002_precio_entero_seguro.sql"),
    ),
    (
        4,
        "usuarios_pin",
        include_str!("../../../../packages/db/drizzle/0003_usuarios_pin.sql"),
    ),
    (
        5,
        "tasa_del_dia",
        include_str!("../../../../packages/db/drizzle/0004_tasa_del_dia.sql"),
    ),
    (
        6,
        "configuracion_del_comercio",
        include_str!("../../../../packages/db/drizzle/0005_configuracion_del_comercio.sql"),
    ),
    (
        7,
        "ventas",
        include_str!("../../../../packages/db/drizzle/0006_ventas.sql"),
    ),
];

#[derive(Debug)]
struct MigrationList(&'static [MigrationSpec]);

type MigrationsFuture = std::pin::Pin<
    Box<dyn std::future::Future<Output = Result<Vec<Migration>, sqlx::error::BoxDynError>> + Send>,
>;

impl MigrationSource<'static> for MigrationList {
    fn resolve(self) -> MigrationsFuture {
        Box::pin(async move {
            Ok(self
                .0
                .iter()
                .map(|&(version, description, sql)| {
                    // `ReversibleUp` y con transacción: igual que el plugin `sql`.
                    Migration::new(
                        version,
                        Cow::Borrowed(description),
                        MigrationType::ReversibleUp,
                        Cow::Borrowed(sql),
                        false,
                    )
                })
                .collect())
        })
    }
}

/// Un valor para un `?` del SQL. Solo enteros, texto y nulo: dinero y
/// cantidades son siempre enteros (reglas 1 y 2 de AGENTS.md), así que un
/// número con decimales se rechaza antes de llegar a SQLite.
#[derive(Debug, Clone, PartialEq)]
pub enum Param {
    Null,
    Integer(i64),
    Text(String),
}

impl Param {
    fn from_json(value: &Value) -> Result<Self, String> {
        match value {
            Value::Null => Ok(Self::Null),
            Value::String(text) => Ok(Self::Text(text.clone())),
            Value::Number(number) => match number.as_i64() {
                Some(integer) if is_safe_integer(integer) => Ok(Self::Integer(integer)),
                _ => Err(format!(
                    "Valor no permitido: {number}. Solo se aceptan enteros exactos (sin decimales)."
                )),
            },
            other => Err(format!(
                "Valor no permitido: {other}. Solo se aceptan enteros, texto o nulo."
            )),
        }
    }
}

/// Una sentencia con sus valores, tal como la arma Drizzle.
#[derive(Debug, Clone, Deserialize)]
pub struct Statement {
    pub sql: String,
    #[serde(default)]
    pub params: Vec<Value>,
}

/// Una fila: los valores en el orden de las columnas del SQL. Así dos columnas
/// con el mismo nombre (p. ej. `id` en un JOIN) no se pisan.
pub type ResultRow = Vec<Value>;

/// Primera palabra del SQL, en minúsculas, saltando espacios y comentarios.
fn first_keyword(sql: &str) -> String {
    let mut rest = sql;
    loop {
        rest = rest.trim_start();
        if let Some(line) = rest.strip_prefix("--") {
            rest = line.split_once('\n').map_or("", |(_, after)| after);
        } else if let Some(block) = rest.strip_prefix("/*") {
            rest = block.split_once("*/").map_or("", |(_, after)| after);
        } else {
            break;
        }
    }
    rest.chars()
        .take_while(|c| c.is_ascii_alphabetic())
        .collect::<String>()
        .to_ascii_lowercase()
}

/// Autorizador: SQLite lo llama al preparar cada sentencia. Mientras la
/// bandera de la conexión está prendida, niega el control de transacciones y
/// salir del archivo (`ATTACH`, que `VACUUM INTO` usa por dentro).
unsafe extern "C" fn deny_control_and_files(
    user_data: *mut c_void,
    action: c_int,
    _arg1: *const c_char,
    _arg2: *const c_char,
    _database: *const c_char,
    _trigger: *const c_char,
) -> c_int {
    // SAFETY: `user_data` apunta a un `AtomicBool` `'static` (ver `install_authorizer`).
    let restricted = unsafe { &*(user_data as *const AtomicBool) };
    #[cfg(test)]
    if action == ffi::SQLITE_TRANSACTION {
        tests::pause_point(restricted);
    }
    if !restricted.load(Ordering::SeqCst) {
        return ffi::SQLITE_OK;
    }
    match action {
        ffi::SQLITE_TRANSACTION | ffi::SQLITE_SAVEPOINT | ffi::SQLITE_ATTACH | ffi::SQLITE_DETACH => {
            ffi::SQLITE_DENY
        }
        _ => ffi::SQLITE_OK,
    }
}

/// Instala el autorizador en una conexión, para siempre, con su bandera.
async fn install_authorizer(
    conn: &mut SqliteConnection,
    restricted: &'static AtomicBool,
) -> Result<(), sqlx::Error> {
    let mut handle = conn.lock_handle().await?;
    let raw = handle.as_raw_handle().as_ptr();
    // SAFETY: `raw` es la conexión viva que tenemos bloqueada y `restricted` es
    // `'static`, así que vive más que la conexión.
    unsafe {
        ffi::sqlite3_set_authorizer(
            raw,
            Some(deny_control_and_files),
            restricted as *const AtomicBool as *mut c_void,
        );
    }
    Ok(())
}

/// Las conexiones de lectura: el autorizador siempre prendido.
static READERS_RESTRICTED: AtomicBool = AtomicBool::new(true);

/// La conexión de escritura mientras dura una transacción. Si se suelta sin
/// llegar al final (llamada cancelada o error al cerrar), la conexión se cierra
/// en vez de volver al pool: lo que quedara encolado corre antes del cierre,
/// todavía con la bandera prendida, y SQLite deshace la transacción abierta.
/// El pool abre después una conexión nueva, con su bandera apagada.
struct Lease(Option<PoolConnection<Sqlite>>);

impl Drop for Lease {
    fn drop(&mut self) {
        if let Some(conn) = self.0.as_mut() {
            conn.close_on_drop();
        }
    }
}

/// `BEGIN IMMEDIATE`, `COMMIT` y `ROLLBACK` de Rust. No entran en la caché de
/// sqlx: una sentencia preparada sin la bandera no puede reaparecer después.
async fn control(conn: &mut SqliteConnection, sql: &'static str) -> Result<(), String> {
    sqlx::query(sql)
        .persistent(false)
        .execute(conn)
        .await
        .map(|_| ())
        .map_err(sql_error)
}

/// `db_select` solo corre consultas. La conexión de solo lectura rechaza las
/// escrituras de todos modos; esto además impide dejar una transacción abierta
/// (`BEGIN`) en una conexión de lectura.
fn check_read_statement(sql: &str) -> Result<(), String> {
    match first_keyword(sql).as_str() {
        "select" | "with" | "values" => Ok(()),
        _ => Err(format!("db_select solo acepta consultas (SELECT): {sql}")),
    }
}

fn bind_all<'q>(
    sql: &'q str,
    params: &[Param],
) -> sqlx::query::Query<'q, sqlx::Sqlite, SqliteArguments<'q>> {
    let mut query = sqlx::query(sql);
    for param in params {
        query = match param {
            Param::Null => query.bind(None::<i64>),
            Param::Integer(value) => query.bind(*value),
            Param::Text(value) => query.bind(value.clone()),
        };
    }
    query
}

fn parse_params(params: &[Value]) -> Result<Vec<Param>, String> {
    params.iter().map(Param::from_json).collect()
}

/// Pasa una fila de SQLite a valores JSON. Un entero que JavaScript no puede
/// representar exacto es un error, no un número redondeado en silencio.
fn row_to_json(row: &SqliteRow) -> Result<ResultRow, String> {
    let mut values = Vec::with_capacity(row.columns().len());
    for (index, column) in row.columns().iter().enumerate() {
        let raw = row.try_get_raw(index).map_err(|e| e.to_string())?;
        if raw.is_null() {
            values.push(Value::Null);
            continue;
        }
        let value = match raw.type_info().name() {
            "INTEGER" => {
                let integer: i64 = row.try_get(index).map_err(|e| e.to_string())?;
                if !is_safe_integer(integer) {
                    return Err(format!(
                        "La columna {} tiene un entero que no se puede leer exacto: {integer}",
                        column.name()
                    ));
                }
                Value::from(integer)
            }
            "REAL" => {
                let real: f64 = row.try_get(index).map_err(|e| e.to_string())?;
                Number::from_f64(real).map_or(Value::Null, Value::Number)
            }
            "TEXT" => Value::String(row.try_get(index).map_err(|e| e.to_string())?),
            other => {
                return Err(format!(
                    "La columna {} es de un tipo que la app no usa: {other}",
                    column.name()
                ))
            }
        };
        values.push(value);
    }
    Ok(values)
}

fn sql_error(error: sqlx::Error) -> String {
    let text = error.to_string();
    // SQLite lo dice de dos formas: "not authorized" al preparar la sentencia y
    // "authorization denied" (código 23) si la niega al ejecutarla.
    if text.contains("not authorized") || text.contains("authorization denied") {
        format!(
            "SQL no permitido: la interfaz no puede controlar la transacción ni abrir \
             otros archivos (BEGIN, COMMIT, SAVEPOINT, ATTACH, VACUUM INTO...). {text}"
        )
    } else {
        text
    }
}

/// Corre las sentencias recibidas, en orden, sobre la conexión de la transacción.
async fn run_statements(
    conn: &mut SqliteConnection,
    prepared: &[(&str, Vec<Param>)],
) -> Result<Vec<Vec<ResultRow>>, String> {
    let mut results = Vec::with_capacity(prepared.len());
    for (sql, params) in prepared {
        // Sin caché: cada sentencia de la interfaz pasa por el autorizador con
        // la bandera vigente.
        let rows = bind_all(sql, params)
            .persistent(false)
            .fetch_all(&mut *conn)
            .await
            .map_err(sql_error)?;
        results.push(rows.iter().map(row_to_json).collect::<Result<Vec<_>, _>>()?);
    }
    Ok(results)
}

/// La base abierta: una conexión de escritura y varias de solo lectura.
pub struct Database {
    writer: SqlitePool,
    readers: SqlitePool,
    /// Bandera de la conexión de escritura viva. El pool tiene una sola: cada
    /// vez que abre una nueva (por ejemplo, después de cerrar una cancelada),
    /// le instala una bandera nueva, apagada, y la deja aquí.
    writer_flag: Arc<Mutex<&'static AtomicBool>>,
}

impl Database {
    /// Abre (o crea) la base en `path`, aplica las migraciones pendientes y
    /// deja WAL y las claves foráneas activas. Falla si alguna no queda así o
    /// si una migración ya aplicada cambió.
    pub async fn open(path: &Path) -> Result<Self, String> {
        Self::open_with(path, MIGRATIONS).await
    }

    async fn open_with(path: &Path, migrations: &'static [MigrationSpec]) -> Result<Self, String> {
        let options = SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .foreign_keys(true)
            .busy_timeout(BUSY_TIMEOUT);

        // SQLite admite un solo escritor a la vez: con una conexión, las
        // escrituras quedan en fila sin candados en TypeScript.
        static NOT_CONNECTED: AtomicBool = AtomicBool::new(true);
        let writer_flag = Arc::new(Mutex::new(&NOT_CONNECTED));
        let for_new_connections = Arc::clone(&writer_flag);
        let writer = SqlitePoolOptions::new()
            .min_connections(1)
            .max_connections(1)
            .after_connect(move |conn, _| {
                let current = Arc::clone(&for_new_connections);
                Box::pin(async move {
                    // Una bandera por conexión. Vive para siempre porque el
                    // autorizador la lee mientras exista la conexión; se crea una
                    // por cada conexión de escritura (en la práctica, muy pocas).
                    let flag: &'static AtomicBool = Box::leak(Box::new(AtomicBool::new(false)));
                    install_authorizer(conn, flag).await?;
                    *current.lock().unwrap_or_else(|e| e.into_inner()) = flag;
                    Ok(())
                })
            })
            .connect_with(options.clone())
            .await
            .map_err(|e| format!("No se pudo abrir la base: {e}"))?;

        // Las migraciones corren con la bandera apagada: son SQL nuestro, fijo.
        Migrator::new(MigrationList(migrations))
            .await
            .map_err(|e| format!("No se pudieron leer las migraciones: {e}"))?
            .run(&writer)
            .await
            .map_err(|e| format!("No se pudo aplicar una migración: {e}"))?;

        // Las de lectura se abren después: la base y su archivo WAL ya existen.
        let readers = SqlitePoolOptions::new()
            .max_connections(READ_CONNECTIONS)
            .after_connect(|conn, _| {
                Box::pin(async move { install_authorizer(conn, &READERS_RESTRICTED).await })
            })
            .connect_with(options.create_if_missing(false).read_only(true))
            .await
            .map_err(|e| format!("No se pudo abrir la base para leer: {e}"))?;

        let database = Self {
            writer,
            readers,
            writer_flag,
        };
        database.verify_settings().await?;
        Ok(database)
    }

    async fn verify_settings(&self) -> Result<(), String> {
        for pool in [&self.writer, &self.readers] {
            let journal: String = sqlx::query_scalar("PRAGMA journal_mode")
                .fetch_one(pool)
                .await
                .map_err(sql_error)?;
            if !journal.eq_ignore_ascii_case("wal") {
                return Err(format!("No se pudo activar el modo WAL (quedó \"{journal}\")"));
            }
            let foreign_keys: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
                .fetch_one(pool)
                .await
                .map_err(sql_error)?;
            if foreign_keys != 1 {
                return Err("No se pudieron activar las claves foráneas".into());
            }
        }
        Ok(())
    }

    /// Corre una consulta en una conexión de solo lectura.
    pub async fn select(&self, sql: &str, params: &[Value]) -> Result<Vec<ResultRow>, String> {
        check_read_statement(sql)?;
        let params = parse_params(params)?;
        let rows = bind_all(sql, &params)
            .fetch_all(&self.readers)
            .await
            .map_err(sql_error)?;
        rows.iter().map(row_to_json).collect()
    }

    /// Corre todas las sentencias en una transacción, en la conexión de
    /// escritura. Si una falla, se deshace todo y se devuelve el error.
    /// Devuelve las filas de cada sentencia (para `RETURNING`), en orden.
    pub async fn transaction(&self, statements: &[Statement]) -> Result<Vec<Vec<ResultRow>>, String> {
        // Todo se revisa antes de empezar: un valor inválido no abre la transacción.
        let mut prepared = Vec::with_capacity(statements.len());
        for statement in statements {
            prepared.push((statement.sql.as_str(), parse_params(&statement.params)?));
        }
        if prepared.is_empty() {
            return Ok(Vec::new());
        }

        let mut lease = Lease(Some(self.writer.acquire().await.map_err(sql_error)?));
        let flag = self.current_writer_flag();
        let conn = lease.0.as_mut().expect("recién tomada");
        control(conn, "BEGIN IMMEDIATE").await?;
        flag.store(true, Ordering::SeqCst);
        let result = run_statements(conn, &prepared).await;
        // Llegar aquí quiere decir que SQLite ya devolvió el resultado de todo
        // el SQL recibido: apagar la bandera no le abre la puerta a nada pendiente.
        flag.store(false, Ordering::SeqCst);
        control(conn, if result.is_ok() { "COMMIT" } else { "ROLLBACK" }).await?;
        // Terminó bien: la conexión vuelve al pool en vez de cerrarse.
        drop(lease.0.take());
        result
    }

    fn current_writer_flag(&self) -> &'static AtomicBool {
        *self.writer_flag.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Cierra las conexiones (al salir de la app): SQLite vuelca el WAL al archivo.
    pub async fn close(&self) {
        self.readers.close().await;
        self.writer.close().await;
    }
}

/// Lo que guarda Tauri: la base abierta o por qué no se pudo abrir. Si falla,
/// la app igual arranca y la interfaz muestra el error en pantalla.
pub type DatabaseState = Result<Database, String>;

fn ready(state: &DatabaseState) -> Result<&Database, String> {
    state.as_ref().map_err(Clone::clone)
}

#[tauri::command]
pub async fn db_select(
    state: tauri::State<'_, DatabaseState>,
    sql: String,
    params: Vec<Value>,
) -> Result<Vec<ResultRow>, String> {
    ready(&state)?.select(&sql, &params).await
}

#[tauri::command]
pub async fn db_transaction(
    state: tauri::State<'_, DatabaseState>,
    statements: Vec<Statement>,
) -> Result<Vec<Vec<ResultRow>>, String> {
    ready(&state)?.transaction(&statements).await
}

#[cfg(test)]
mod tests;
