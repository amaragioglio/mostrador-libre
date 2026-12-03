//! Prueba de concepto del ADR 0007 (issues #25 y #30): cómo se guarda una venta
//! entera. Solo se compila en las pruebas (`cargo test`); la app no la usa.
//!
//! Lo que demuestra:
//! 1. Si Rust recibe la venta completa en **una sola llamada** y la escribe en
//!    una transacción sobre **una sola conexión**, una falla en la 2.ª línea no
//!    deja nada guardado (regla 8 de AGENTS.md).
//! 2. Con un pool de varias conexiones (lo que hace hoy el plugin `sql`), un
//!    `BEGIN` y un `ROLLBACK` enviados por separado no protegen nada: el
//!    encabezado de la venta queda guardado aunque la venta falle.
//! 3. Una conexión de solo lectura rechaza cualquier escritura, aunque el SQL
//!    venga escrito a mano: así la interfaz puede leer sin poder escribir.
//! 4. Solo Rust controla la transacción: el SQL recibido no puede cerrarla ni
//!    abrir otra (`COMMIT`, `END`, `ROLLBACK`, `SAVEPOINT`, `RELEASE`), tampoco
//!    escondido en un texto con varias sentencias, ni `ATTACH`/`DETACH`. Lo
//!    impide un autorizador de SQLite, que revisa CADA sentencia al prepararla.
//!    En la conexión de lectura también bloquea `VACUUM INTO` (que copia la base
//!    a otro archivo). Revisión de Codex en #44.
//!
//! Las tablas `sales` y `sale_lines` de aquí son de juguete: el esquema real de
//! la venta llega con su propio issue.

use std::ffi::{c_char, c_int, c_void};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{Receiver, SyncSender};
use std::sync::{Arc, Mutex};

use libsqlite3_sys as ffi;
use sqlx::pool::PoolConnection;
use sqlx::sqlite::{
    Sqlite, SqliteConnectOptions, SqliteConnection, SqliteJournalMode, SqlitePool,
    SqlitePoolOptions,
};
use sqlx::{Connection, Executor};

/// Un valor para un `?` del SQL. No hay variante decimal a propósito: dinero y
/// cantidades son siempre enteros (reglas 1 y 2 de AGENTS.md).
enum Param {
    Integer(i64),
    Text(&'static str),
}

/// Una sentencia SQL con sus valores, como la armaría Drizzle en la interfaz.
struct Statement {
    sql: &'static str,
    params: Vec<Param>,
}

/// Autorizador: SQLite lo llama al preparar cada sentencia (también cada una de
/// un texto con varias). Mientras la bandera de la conexión está prendida,
/// niega el control de transacciones y salir del archivo.
///
/// Cada conexión de escritura tiene su propia bandera. Rust la prende antes de
/// mandar el SQL recibido y la apaga **solo después de recibir el resultado de
/// todas las sentencias**, o sea cuando el hilo de SQLite ya no tiene nada
/// pendiente de la interfaz. Si el futuro se cancela, la bandera **no** se
/// apaga: la conexión se cierra con la transacción abierta y SQLite la deshace
/// al cerrar (revisión de Codex en #44: apagarla desde un `Drop` dejaba
/// ejecutar sin protección un `COMMIT` ya encolado).
unsafe extern "C" fn deny_control_and_files(
    user_data: *mut c_void,
    action: c_int,
    _arg1: *const c_char,
    _arg2: *const c_char,
    _database: *const c_char,
    _trigger: *const c_char,
) -> c_int {
    // SAFETY: `user_data` apunta a un `AtomicBool` que vive tanto como la conexión.
    let restricted = unsafe { &*(user_data as *const AtomicBool) };
    if action == ffi::SQLITE_TRANSACTION {
        pause_point_for_tests(restricted);
    }
    if !restricted.load(Ordering::SeqCst) {
        return ffi::SQLITE_OK;
    }
    match action {
        ffi::SQLITE_TRANSACTION
        | ffi::SQLITE_SAVEPOINT
        | ffi::SQLITE_ATTACH
        | ffi::SQLITE_DETACH => ffi::SQLITE_DENY,
        _ => ffi::SQLITE_OK,
    }
}

/// Punto de pausa para la prueba de la carrera: si está armado para esta
/// conexión y su bandera está prendida, el hilo de SQLite avisa que va a decidir
/// sobre una sentencia de transacción de la interfaz y espera a que la prueba
/// cancele el futuro. Desarmado, no hace nada.
type Pause = (usize, SyncSender<()>, Receiver<()>);
static PAUSE: Mutex<Option<Pause>> = Mutex::new(None);

fn pause_point_for_tests(restricted: &AtomicBool) {
    if !restricted.load(Ordering::SeqCst) {
        return;
    }
    let key = restricted as *const AtomicBool as usize;
    let armed = PAUSE
        .lock()
        .map(|mut pause| match pause.as_ref() {
            Some((target, _, _)) if *target == key => pause.take(),
            _ => None,
        })
        .unwrap_or(None);
    if let Some((_, reached, resume)) = armed {
        let _ = reached.send(());
        let _ = resume.recv();
    }
}

/// Instala el autorizador en una conexión, con su bandera. La bandera tiene que
/// vivir al menos tanto como la conexión.
async fn install_authorizer(
    conn: &mut SqliteConnection,
    restricted: &'static AtomicBool,
) -> Result<(), sqlx::Error> {
    let mut handle = conn.lock_handle().await?;
    let raw = handle.as_raw_handle().as_ptr();
    // SAFETY: `raw` es la conexión viva que tenemos bloqueada y `restricted` es `'static`.
    unsafe {
        ffi::sqlite3_set_authorizer(
            raw,
            Some(deny_control_and_files),
            restricted as *const AtomicBool as *mut c_void,
        );
    }
    Ok(())
}

/// La conexión de lectura: el autorizador siempre prendido.
static READ_ONLY_RESTRICTED: AtomicBool = AtomicBool::new(true);

/// La única conexión de escritura y la bandera de su autorizador.
struct Writer {
    pool: SqlitePool,
    /// Bandera de la conexión viva. El pool tiene una sola conexión: cada vez
    /// que abre una nueva (por ejemplo, después de cerrar una cancelada), le
    /// instala una bandera nueva, apagada, y la deja aquí.
    current: Arc<Mutex<&'static AtomicBool>>,
}

impl Writer {
    async fn open(options: SqliteConnectOptions) -> Self {
        static UNUSED: AtomicBool = AtomicBool::new(true);
        let current = Arc::new(Mutex::new(&UNUSED));
        let for_new_connections = Arc::clone(&current);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .after_connect(move |conn, _| {
                let current = Arc::clone(&for_new_connections);
                Box::pin(async move {
                    // Una bandera por conexión. En la PoC se "pierde" (son bytes);
                    // la implementación la guarda junto a la conexión.
                    let flag: &'static AtomicBool = Box::leak(Box::new(AtomicBool::new(false)));
                    install_authorizer(conn, flag).await?;
                    *current.lock().expect("bandera envenenada") = flag;
                    Ok(())
                })
            })
            .connect_with(options)
            .await
            .expect("no se pudo abrir el escritor");
        Self { pool, current }
    }

    fn flag(&self) -> &'static AtomicBool {
        *self.current.lock().expect("bandera envenenada")
    }
}

/// La conexión de escritura mientras dura una transacción. Si se suelta sin
/// llegar al final (futuro cancelado o error al cerrar), la conexión se cierra
/// en vez de volver al pool: SQLite deshace lo que estuviera abierto, y lo que
/// quedara encolado corre antes del cierre, todavía con la bandera prendida.
struct Lease(Option<PoolConnection<Sqlite>>);

impl Drop for Lease {
    fn drop(&mut self) {
        if let Some(conn) = self.0.as_mut() {
            conn.close_on_drop();
        }
    }
}

/// Las sentencias de control de Rust no se guardan en la caché de sqlx: una
/// sentencia preparada sin la bandera no puede reaparecer para la interfaz.
async fn control(conn: &mut SqliteConnection, sql: &'static str) -> Result<(), sqlx::Error> {
    sqlx::query(sql)
        .persistent(false)
        .execute(conn)
        .await
        .map(|_| ())
}

/// El corazón de la opción elegida: todas las sentencias en una transacción,
/// en una sola conexión. Si una falla, se deshace todo y se devuelve el error.
/// Rust abre y cierra la transacción; el SQL recibido corre con la bandera
/// prendida, así que no puede cerrarla antes de tiempo.
async fn run_transaction(writer: &Writer, statements: &[Statement]) -> Result<(), sqlx::Error> {
    let mut lease = Lease(Some(writer.pool.acquire().await?));
    let flag = writer.flag();
    let conn = lease.0.as_mut().expect("recién tomada");
    control(conn, "BEGIN IMMEDIATE").await?;
    flag.store(true, Ordering::SeqCst);
    let result = run_statements(conn, statements).await;
    // Llegar aquí quiere decir que SQLite ya devolvió el resultado de todo el
    // SQL recibido: apagar la bandera no le abre la puerta a nada pendiente.
    flag.store(false, Ordering::SeqCst);
    control(conn, if result.is_ok() { "COMMIT" } else { "ROLLBACK" }).await?;
    // Terminó bien: la conexión vuelve al pool en vez de cerrarse.
    drop(lease.0.take());
    result
}

async fn run_statements(
    conn: &mut SqliteConnection,
    statements: &[Statement],
) -> Result<(), sqlx::Error> {
    for statement in statements {
        let mut query = sqlx::query(statement.sql);
        for param in &statement.params {
            query = match param {
                Param::Integer(value) => query.bind(*value),
                Param::Text(value) => query.bind(*value),
            };
        }
        // Sin caché: cada sentencia de la interfaz pasa por el autorizador.
        query.persistent(false).execute(&mut *conn).await?;
    }
    Ok(())
}

const SCHEMA: &str = "
    CREATE TABLE sales (
        id TEXT PRIMARY KEY,
        total_minor INTEGER NOT NULL CHECK (typeof(total_minor) = 'integer')
    );
    CREATE TABLE sale_lines (
        id TEXT PRIMARY KEY,
        sale_id TEXT NOT NULL REFERENCES sales (id),
        product_name TEXT NOT NULL,
        quantity_milli INTEGER NOT NULL
            CHECK (typeof(quantity_milli) = 'integer' AND quantity_milli > 0),
        subtotal_minor INTEGER NOT NULL CHECK (typeof(subtotal_minor) = 'integer')
    );
";

const INSERT_SALE: &str = "INSERT INTO sales (id, total_minor) VALUES (?, ?)";
const INSERT_LINE: &str = "INSERT INTO sale_lines (id, sale_id, product_name, quantity_milli, subtotal_minor) VALUES (?, ?, ?, ?, ?)";

fn sale_header() -> Statement {
    Statement {
        sql: INSERT_SALE,
        params: vec![Param::Text("sale-1"), Param::Integer(4_150)],
    }
}

fn line(
    id: &'static str,
    product: &'static str,
    quantity_milli: i64,
    subtotal_minor: i64,
) -> Statement {
    Statement {
        sql: INSERT_LINE,
        params: vec![
            Param::Text(id),
            Param::Text("sale-1"),
            Param::Text(product),
            Param::Integer(quantity_milli),
            Param::Integer(subtotal_minor),
        ],
    }
}

/// Venta con 3 líneas. Si `break_second_line`, la 2.ª tiene cantidad 0, que el
/// CHECK de la tabla rechaza: es la "falla en el medio".
fn sale_with_three_lines(break_second_line: bool) -> Vec<Statement> {
    let second_quantity = if break_second_line { 0 } else { 750 };
    vec![
        sale_header(),
        line("line-1", "Pan", 1_000, 1_250),
        line("line-2", "Queso", second_quantity, 2_400),
        line("line-3", "Leche", 1_000, 500),
    ]
}

/// Base temporal en un archivo: WAL y la conexión de solo lectura no existen
/// en una base en memoria. Se borra al terminar la prueba.
struct TempDatabase {
    dir: PathBuf,
    path: PathBuf,
}

impl TempDatabase {
    fn new() -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "mostrador-libre-poc-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).expect("no se pudo crear la carpeta temporal");
        let path = dir.join("poc.db");
        Self { dir, path }
    }

    /// Como la app: WAL y claves foráneas activas.
    fn options(&self) -> SqliteConnectOptions {
        SqliteConnectOptions::new()
            .filename(&self.path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .foreign_keys(true)
    }

    async fn pool(&self, max_connections: u32) -> SqlitePool {
        SqlitePoolOptions::new()
            .max_connections(max_connections)
            .connect_with(self.options())
            .await
            .expect("no se pudo abrir la base temporal")
    }
}

impl Drop for TempDatabase {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

async fn count(pool: &SqlitePool, table: &str) -> i64 {
    sqlx::query_scalar(&format!("SELECT count(*) FROM {table}"))
        .fetch_one(pool)
        .await
        .expect("no se pudo contar")
}

#[test]
fn a_sale_that_fails_on_the_second_line_leaves_nothing_saved() {
    tauri::async_runtime::block_on(async {
        let db = TempDatabase::new();
        let writer = Writer::open(db.options()).await;
        let pool = writer.pool.clone();
        pool.execute(SCHEMA).await.unwrap();

        let result = run_transaction(&writer, &sale_with_three_lines(true)).await;

        let error = result.expect_err("la 2.ª línea debía fallar");
        assert!(
            error.to_string().contains("CHECK constraint failed"),
            "falló por otra razón: {error}"
        );
        assert_eq!(
            count(&pool, "sales").await,
            0,
            "quedó el encabezado de la venta"
        );
        assert_eq!(
            count(&pool, "sale_lines").await,
            0,
            "quedaron líneas sueltas"
        );

        // La conexión quedó limpia: la misma venta, ya corregida, se guarda entera.
        run_transaction(&writer, &sale_with_three_lines(false))
            .await
            .unwrap();
        assert_eq!(count(&pool, "sales").await, 1);
        assert_eq!(count(&pool, "sale_lines").await, 3);
        pool.close().await;
    });
}

#[test]
fn begin_and_rollback_sent_separately_over_a_pool_leave_partial_data() {
    tauri::async_runtime::block_on(async {
        let db = TempDatabase::new();
        // El plugin `sql` abre su pool con el valor por defecto de sqlx: 10 conexiones.
        let pool = db.pool(10).await;
        pool.execute(SCHEMA).await.unwrap();

        // Cada llamada desde la interfaz toma la conexión que esté libre. Aquí se
        // fuerza el caso malo, que en la app puede pasar en cualquier momento.
        let mut first = pool.acquire().await.unwrap();
        let mut second = pool.acquire().await.unwrap();

        first.execute("BEGIN").await.unwrap();
        let header = sale_header();
        sqlx::query(header.sql)
            .bind("sale-1")
            .bind(4_150_i64)
            .execute(&mut *second)
            .await
            .unwrap();
        let broken_line = sqlx::query(INSERT_LINE)
            .bind("line-2")
            .bind("sale-1")
            .bind("Queso")
            .bind(0_i64)
            .bind(2_400_i64)
            .execute(&mut *second)
            .await;
        assert!(broken_line.is_err());
        first.execute("ROLLBACK").await.unwrap();
        drop(first);
        drop(second);

        // El ROLLBACK deshizo una transacción vacía: el encabezado quedó guardado.
        assert_eq!(count(&pool, "sales").await, 1);
        assert_eq!(count(&pool, "sale_lines").await, 0);
        pool.close().await;
    });
}

#[test]
fn a_read_only_connection_rejects_every_write() {
    tauri::async_runtime::block_on(async {
        let db = TempDatabase::new();
        let writer = Writer::open(db.options()).await;
        writer.pool.execute(SCHEMA).await.unwrap();
        run_transaction(&writer, &sale_with_three_lines(false))
            .await
            .unwrap();

        let mut reader = sqlx::SqliteConnection::connect_with(&db.options().read_only(true))
            .await
            .unwrap();

        let total: i64 = sqlx::query_scalar("SELECT total_minor FROM sales WHERE id = 'sale-1'")
            .fetch_one(&mut reader)
            .await
            .unwrap();
        assert_eq!(total, 4_150);

        for write in [
            "INSERT INTO sales (id, total_minor) VALUES ('sale-2', 100)",
            "UPDATE sales SET total_minor = 0",
            "DELETE FROM sale_lines",
            "DROP TABLE sale_lines",
        ] {
            let error = reader
                .execute(write)
                .await
                .expect_err(&format!("la conexión de lectura aceptó: {write}"));
            assert!(error.to_string().contains("readonly"), "{write}: {error}");
        }

        assert_eq!(count(&writer.pool, "sales").await, 1);
        assert_eq!(count(&writer.pool, "sale_lines").await, 3);
        reader.close().await.unwrap();
        writer.pool.close().await;
    });
}

fn raw(sql: &'static str) -> Statement {
    Statement {
        sql,
        params: vec![],
    }
}

#[test]
fn the_received_sql_cannot_close_the_transaction_early() {
    tauri::async_runtime::block_on(async {
        let db = TempDatabase::new();
        let writer = Writer::open(db.options()).await;
        let pool = writer.pool.clone();
        pool.execute(SCHEMA).await.unwrap();

        let attempts: Vec<Vec<Statement>> = vec![
            // Encabezado, COMMIT anticipado y una línea inválida.
            vec![sale_header(), raw("COMMIT"), line("line-2", "Queso", 0, 2_400)],
            vec![sale_header(), raw("END"), line("line-2", "Queso", 0, 2_400)],
            vec![sale_header(), raw("ROLLBACK")],
            vec![raw("SAVEPOINT p"), sale_header(), raw("RELEASE p")],
            // Varias sentencias en un mismo texto: SQLite revisa cada una.
            vec![raw(
                "INSERT INTO sales (id, total_minor) VALUES ('sale-9', 1); COMMIT; \
                 INSERT INTO sale_lines (id, sale_id, product_name, quantity_milli, subtotal_minor) \
                 VALUES ('l', 'sale-9', 'x', 0, 1)",
            )],
            vec![raw("ATTACH 'otra.db' AS otra")],
        ];
        for statements in &attempts {
            let error = run_transaction(&writer, statements)
                .await
                .expect_err(&format!(
                    "se aceptó: {}",
                    statements
                        .iter()
                        .map(|s| s.sql)
                        .collect::<Vec<_>>()
                        .join(" | ")
                ));
            assert!(error.to_string().contains("not authorized"), "{error}");
            assert_eq!(count(&pool, "sales").await, 0, "quedó algo guardado");
        }

        // Rust sí puede cerrar su transacción: una venta normal se guarda entera.
        run_transaction(&writer, &sale_with_three_lines(false))
            .await
            .unwrap();
        assert_eq!(count(&pool, "sales").await, 1);
        assert_eq!(count(&pool, "sale_lines").await, 3);
        pool.close().await;
    });
}

#[test]
fn the_read_channel_cannot_copy_or_attach_other_files() {
    tauri::async_runtime::block_on(async {
        let db = TempDatabase::new();
        let writer = Writer::open(db.options()).await;
        writer.pool.execute(SCHEMA).await.unwrap();

        let mut reader = SqliteConnection::connect_with(&db.options().read_only(true))
            .await
            .unwrap();
        install_authorizer(&mut reader, &READ_ONLY_RESTRICTED)
            .await
            .unwrap();

        let copy = db.dir.join("copia.db");
        let vacuum = format!("VACUUM INTO '{}'", copy.display());
        let attach = format!("ATTACH '{}' AS otra", db.dir.join("otra.db").display());
        for sql in [vacuum.as_str(), attach.as_str(), "BEGIN"] {
            let error = reader
                .execute(sql)
                .await
                .expect_err(&format!("la conexión de lectura aceptó: {sql}"));
            assert!(error.to_string().contains("authoriz"), "{sql}: {error}");
        }
        assert!(!copy.exists(), "VACUUM INTO creó una copia de la base");

        let sales: i64 = sqlx::query_scalar("SELECT count(*) FROM sales")
            .fetch_one(&mut reader)
            .await
            .unwrap();
        assert_eq!(sales, 0);
        reader.close().await.unwrap();
        writer.pool.close().await;
    });
}

#[test]
fn a_cancelled_transaction_rolls_back_and_frees_the_writer() {
    tauri::async_runtime::block_on(async {
        let db = TempDatabase::new();
        let writer = Writer::open(db.options()).await;
        writer.pool.execute(SCHEMA).await.unwrap();

        // Encabezado y después una consulta lenta: el futuro se cancela en el
        // medio, con el encabezado ya escrito dentro de la transacción.
        let slow = raw(
            "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c \
             LIMIT 20000000) SELECT count(*) FROM c",
        );
        let statements = vec![sale_header(), slow];
        let cancelled = tokio::time::timeout(
            std::time::Duration::from_millis(100),
            run_transaction(&writer, &statements),
        )
        .await;
        assert!(
            cancelled.is_err(),
            "la transacción debía cancelarse a mitad de camino"
        );

        // El ROLLBACK automático corrió: el mismo escritor guarda una venta normal
        // con el mismo id, y queda solo esa.
        run_transaction(&writer, &sale_with_three_lines(false))
            .await
            .expect("el escritor quedó trabado después de la cancelación");
        assert_eq!(count(&writer.pool, "sales").await, 1);
        assert_eq!(count(&writer.pool, "sale_lines").await, 3);

        let mut reader = SqliteConnection::connect_with(&db.options().read_only(true))
            .await
            .unwrap();
        let total: i64 = sqlx::query_scalar("SELECT total_minor FROM sales WHERE id = 'sale-1'")
            .fetch_one(&mut reader)
            .await
            .unwrap();
        assert_eq!(total, 4_150);
        reader.close().await.unwrap();
        writer.pool.close().await;
    });
}

#[test]
fn a_commit_queued_before_cancelling_never_runs_unprotected() {
    tauri::async_runtime::block_on(async {
        let db = TempDatabase::new();
        let writer = Writer::open(db.options()).await;
        writer.pool.execute(SCHEMA).await.unwrap();

        // El hilo de SQLite se detiene justo antes de decidir sobre el COMMIT
        // de la interfaz, con el encabezado ya escrito en la transacción.
        let (reached_tx, reached_rx) = std::sync::mpsc::sync_channel(0);
        let (resume_tx, resume_rx) = std::sync::mpsc::sync_channel(0);
        let key = writer.flag() as *const AtomicBool as usize;
        *PAUSE.lock().unwrap() = Some((key, reached_tx, resume_rx));

        let statements = vec![sale_header(), raw("COMMIT")];
        let mut pending = Box::pin(run_transaction(&writer, &statements));
        let reached = tokio::task::spawn_blocking(move || reached_rx.recv());
        // Espera la pausa sin dejar de mover el futuro (sin `tokio::select!`,
        // para no sumar crates).
        let mut reached = reached;
        std::future::poll_fn(|cx| {
            use std::future::Future;
            use std::task::Poll;
            if let Poll::Ready(result) = pending.as_mut().poll(cx) {
                panic!("terminó antes de la pausa: {result:?}");
            }
            match std::pin::Pin::new(&mut reached).poll(cx) {
                Poll::Ready(signal) => Poll::Ready(signal.unwrap().unwrap()),
                Poll::Pending => Poll::Pending,
            }
        })
        .await; // Se cancela con el COMMIT ya en manos del hilo de SQLite, y después
                // se lo deja seguir: tiene que decidir con la protección prendida.
        drop(pending);
        resume_tx.send(()).unwrap();

        // El escritor se recupera: la misma venta (mismo id) se guarda entera.
        run_transaction(&writer, &sale_with_three_lines(false))
            .await
            .expect("el escritor quedó trabado después de la cancelación");
        assert_eq!(
            count(&writer.pool, "sales").await,
            1,
            "el COMMIT de la interfaz guardó el encabezado"
        );
        assert_eq!(count(&writer.pool, "sale_lines").await, 3);
        writer.pool.close().await;
    });
}
