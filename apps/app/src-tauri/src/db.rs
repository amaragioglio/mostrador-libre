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
//! Aquí no hay reglas de negocio: el SQL lo arma Drizzle en TypeScript después
//! de validar con Zod en `core`.

use std::borrow::Cow;
use std::path::Path;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{Number, Value};
use sqlx::migrate::{Migration, MigrationSource, MigrationType, Migrator};
use sqlx::sqlite::{
    SqliteArguments, SqliteConnectOptions, SqliteJournalMode, SqlitePool, SqlitePoolOptions,
    SqliteRow,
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
/// sqlx guarda su checksum y la app no abriría. Versión, descripción y SQL son
/// los mismos que registraba el plugin `sql`, así sqlx reconoce las ya aplicadas.
const MIGRATIONS: &[(i64, &str, &str)] = &[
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
];

struct DrizzleMigrations;

type MigrationsFuture = std::pin::Pin<
    Box<dyn std::future::Future<Output = Result<Vec<Migration>, sqlx::error::BoxDynError>> + Send>,
>;

impl MigrationSource<'static> for DrizzleMigrations {
    fn resolve(self) -> MigrationsFuture {
        Box::pin(async {
            Ok(MIGRATIONS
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

/// Una sentencia de `db_transaction` no puede abrir, cerrar ni partir la
/// transacción: si mandara `COMMIT` en el medio, lo que sigue quedaría fuera.
fn check_write_statement(sql: &str) -> Result<(), String> {
    match first_keyword(sql).as_str() {
        "begin" | "commit" | "end" | "rollback" | "savepoint" | "release" => Err(format!(
            "No se permite controlar la transacción desde la interfaz: {sql}. \
             Cada llamada a db_transaction ya es una transacción."
        )),
        _ => Ok(()),
    }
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
    error.to_string()
}

/// La base abierta: una conexión de escritura y varias de solo lectura.
pub struct Database {
    writer: SqlitePool,
    readers: SqlitePool,
}

impl Database {
    /// Abre (o crea) la base en `path`, aplica las migraciones pendientes y
    /// deja WAL y las claves foráneas activas. Falla si alguna no queda así o
    /// si una migración ya aplicada cambió.
    pub async fn open(path: &Path) -> Result<Self, String> {
        let options = SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .foreign_keys(true)
            .busy_timeout(BUSY_TIMEOUT);

        // SQLite admite un solo escritor a la vez: con una conexión, las
        // escrituras quedan en fila sin candados en TypeScript.
        let writer = SqlitePoolOptions::new()
            .min_connections(1)
            .max_connections(1)
            .connect_with(options.clone())
            .await
            .map_err(|e| format!("No se pudo abrir la base: {e}"))?;

        Migrator::new(DrizzleMigrations)
            .await
            .map_err(|e| format!("No se pudieron leer las migraciones: {e}"))?
            .run(&writer)
            .await
            .map_err(|e| format!("No se pudo aplicar una migración: {e}"))?;

        // Las de lectura se abren después: la base y su archivo WAL ya existen.
        let readers = SqlitePoolOptions::new()
            .max_connections(READ_CONNECTIONS)
            .connect_with(options.create_if_missing(false).read_only(true))
            .await
            .map_err(|e| format!("No se pudo abrir la base para leer: {e}"))?;

        let database = Self { writer, readers };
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
            check_write_statement(&statement.sql)?;
            prepared.push((statement.sql.as_str(), parse_params(&statement.params)?));
        }
        if prepared.is_empty() {
            return Ok(Vec::new());
        }

        // `begin` toma la única conexión de escritura y la retiene hasta el
        // commit o el rollback. Si esta función termina antes (error o panic),
        // sqlx deshace la transacción al soltarla.
        let mut tx = self.writer.begin().await.map_err(sql_error)?;
        let mut results = Vec::with_capacity(prepared.len());
        for (sql, params) in &prepared {
            match bind_all(sql, params).fetch_all(&mut *tx).await {
                Ok(rows) => {
                    let rows = rows.iter().map(row_to_json).collect::<Result<Vec<_>, _>>();
                    match rows {
                        Ok(rows) => results.push(rows),
                        Err(error) => {
                            tx.rollback().await.map_err(sql_error)?;
                            return Err(error);
                        }
                    }
                }
                Err(error) => {
                    tx.rollback().await.map_err(sql_error)?;
                    return Err(sql_error(error));
                }
            }
        }
        tx.commit().await.map_err(sql_error)?;
        Ok(results)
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
