//! Pruebas de respaldo y restauración contra SQLite real, en carpetas
//! temporales: crear datos, respaldar, romper, restaurar y comparar.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};
use sqlx::sqlite::SqliteConnectOptions;
use sqlx::{ConnectOptions, Connection};

use super::{classify, list, BackupKind, Backups, Day, KEEP_DAILY, KEEP_WEEKLY};
use crate::db::{Database, DatabaseState, Statement, DATABASE_FILE, MIGRATIONS};

struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "mostrador-libre-backup-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).expect("no se pudo crear la carpeta temporal");
        Self(dir)
    }

    fn database(&self) -> PathBuf {
        self.0.join(DATABASE_FILE)
    }

    fn backups(&self) -> Backups {
        Backups::new(self.0.join(super::BACKUP_DIR), self.database())
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn block_on<F: std::future::Future>(future: F) -> F::Output {
    tauri::async_runtime::block_on(future)
}

fn statement(sql: &str, params: Value) -> Statement {
    Statement {
        sql: sql.into(),
        params: params.as_array().cloned().unwrap_or_default(),
    }
}

const INSERT_PRODUCT: &str = "insert into products (id, name, barcode, sale_unit, price_minor, currency, active, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)";

fn product(id: &str, barcode: Option<&str>) -> Statement {
    statement(
        INSERT_PRODUCT,
        json!([
            id,
            format!("Producto {id}"),
            barcode,
            "unit",
            1000,
            "USD",
            1,
            1_000,
            1_000
        ]),
    )
}

async fn product_ids(db: &Database) -> Vec<Vec<Value>> {
    db.select("select id from products order by id", &[])
        .await
        .unwrap()
}

fn day(text: &str) -> Day {
    Day::parse(text).unwrap()
}

const INSERT_STORE_CONFIGURATION: &str = "insert into store_configuration (id, name, country, base_currency, secondary_currency, locale, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?)";

/// Productos, una configuración, una tasa del día y la configuración del
/// comercio (migración 6, #64).
async fn create_data(db: &Database) {
    let mut statements = Vec::new();
    for (id, name, price) in [
        ("p1", "Arroz 1 kg", 1250),
        ("p2", "Tomate", 899),
        ("p3", "Pan", 300),
    ] {
        statements.push(statement(
            "insert into products (id, name, barcode, sale_unit, price_minor, currency, active, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            json!([id, name, null, "unit", price, "USD", 1, 1_000, 1_000]),
        ));
    }
    statements.push(statement(
        "insert into settings (id, key, value, created_at, updated_at) values (?, ?, ?, ?, ?)",
        json!(["s1", "store_name", "Almacén Don Pepe", 1_000, 1_000]),
    ));
    statements.push(statement(
        "insert into exchange_rates (id, \"from\", \"to\", rate, effective_at, created_by, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?)",
        json!(["r1", "USD", "VES", "36.5", "2026-12-03", null, 1_000, 1_000]),
    ));
    statements.push(statement(
        INSERT_STORE_CONFIGURATION,
        json!([
            "c1",
            "Almacén Don Pepe",
            "VE",
            "VES",
            "USD",
            "es-VE",
            1_000,
            1_000
        ]),
    ));
    db.transaction(&statements).await.unwrap();
}

/// Todo lo que el comercio cargó, para comparar antes y después.
async fn snapshot(db: &Database) -> Vec<Vec<Vec<Value>>> {
    let mut tables = Vec::new();
    for sql in [
        "select * from products order by id",
        "select * from settings order by id",
        "select * from exchange_rates order by id",
        "select * from store_configuration order by id",
    ] {
        tables.push(db.select(sql, &[]).await.unwrap());
    }
    tables
}

/// Lo que puede pasar en un mal día: se borran productos, se pisa un dato y
/// desaparece una tabla entera.
async fn break_data(db: &Database) {
    db.transaction(&[
        statement("delete from products where id in ('p1', 'p2')", json!([])),
        statement(
            "update products set price_minor = 1 where id = 'p3'",
            json!([]),
        ),
        statement("update settings set value = 'cualquier cosa'", json!([])),
        statement(
            "update store_configuration set name = 'Otro', country = 'AR', locale = 'es-AR', base_currency = 'ARS', secondary_currency = null",
            json!([]),
        ),
        statement("drop table exchange_rates", json!([])),
    ])
    .await
    .unwrap();
}

#[test]
fn create_data_back_up_break_restore_and_compare() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let backups = dir.backups();

        create_data(&db).await;
        let before = snapshot(&db).await;

        let backup = backups.create_for(&db, day("2026-12-03")).await.unwrap();
        assert_eq!(backup.name, "diario-2026-12-03.db");
        assert_eq!(backup.kind, BackupKind::Daily);

        break_data(&db).await;
        assert!(db
            .select("select * from exchange_rates", &[])
            .await
            .is_err());

        // Paso 1: revisar. Todavía no cambia nada.
        let check = backups
            .check_restore(Some(&db), &backup.name)
            .await
            .unwrap();
        assert_eq!(check.backup, backup);
        assert_eq!(check.schema_version, MIGRATIONS.last().unwrap().0);
        assert!(db
            .select("select * from exchange_rates", &[])
            .await
            .is_err());

        // Paso 2: confirmar.
        let result = backups.restore(Some(&db), &check.token).await.unwrap();
        assert_eq!(result.restored, backup);
        assert_eq!(
            snapshot(&db).await,
            before,
            "lo restaurado no es lo que había"
        );

        // La base rota quedó guardada aparte, por si acaso.
        let previous = result
            .previous_saved_as
            .expect("debía guardar la base de antes");
        assert!(previous.starts_with("antes-de-restaurar-"), "{previous}");
        assert!(backups.list().unwrap().iter().any(|b| b.name == previous));
        assert!(!result.restart_required);
        // Se guardó tal como estaba (sin la tabla borrada), así que no se
        // puede restaurar: revisar la rechaza.
        let error = backups
            .check_restore(Some(&db), &previous)
            .await
            .unwrap_err();
        assert!(error.contains("tablas o índices"), "{error}");

        // La app sigue funcionando: escribe y lee sobre lo restaurado.
        db.transaction(&[statement(
            "update products set price_minor = ? where id = 'p1'",
            json!([1300]),
        )])
        .await
        .unwrap();
        let price = db
            .select("select price_minor from products where id = 'p1'", &[])
            .await
            .unwrap();
        assert_eq!(price, vec![vec![json!(1300)]]);
        db.close().await;

        // Y al reabrir, lo restaurado sigue ahí, en WAL y sin migraciones de más.
        let db = Database::open(&dir.database()).await.unwrap();
        assert_eq!(&snapshot(&db).await[1..], &before[1..]);
        let migrations = db
            .select("select count(*) from _sqlx_migrations", &[])
            .await
            .unwrap();
        assert_eq!(migrations, vec![vec![json!(MIGRATIONS.len())]]);
        db.close().await;
    });
}

#[test]
fn the_backup_is_a_consistent_copy_not_the_file_in_use() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let backups = dir.backups();
        create_data(&db).await;

        // Con WAL, lo recién escrito todavía puede estar solo en el `-wal`.
        // La copia lo tiene igual, y no necesita archivos al lado.
        let backup = backups.create_for(&db, day("2026-12-03")).await.unwrap();
        let path = backups.dir().join(&backup.name);
        let header = std::fs::read(&path).unwrap();
        // Bytes 18 y 19 en 1: archivo suelto, no WAL.
        assert_eq!(&header[18..20], &[1, 1]);

        let mut copy = SqliteConnectOptions::new()
            .filename(&path)
            .read_only(true)
            .connect()
            .await
            .unwrap();
        let products: i64 = sqlx::query_scalar("select count(*) from products")
            .fetch_one(&mut copy)
            .await
            .unwrap();
        assert_eq!(products, 3);
        copy.close().await.unwrap();
        db.close().await;
    });
}

#[test]
fn restoring_needs_the_confirmation_of_the_check() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let backups = dir.backups();
        create_data(&db).await;
        let backup = backups.create_for(&db, day("2026-12-03")).await.unwrap();
        break_data(&db).await;

        // Sin revisar antes, no restaura.
        let error = backups
            .restore(Some(&db), "cualquier-codigo")
            .await
            .unwrap_err();
        assert!(error.contains("confirmar"), "{error}");

        // Con un código equivocado, tampoco; y el bueno deja de servir.
        let check = backups
            .check_restore(Some(&db), &backup.name)
            .await
            .unwrap();
        assert!(backups.restore(Some(&db), "otro-codigo").await.is_err());
        assert!(backups.restore(Some(&db), &check.token).await.is_err());
        assert!(db
            .select("select * from exchange_rates", &[])
            .await
            .is_err());

        // Un código se usa una sola vez.
        let check = backups
            .check_restore(Some(&db), &backup.name)
            .await
            .unwrap();
        backups.restore(Some(&db), &check.token).await.unwrap();
        assert!(backups.restore(Some(&db), &check.token).await.is_err());

        // Revisar otro respaldo reemplaza el código anterior.
        let first = backups
            .check_restore(Some(&db), &backup.name)
            .await
            .unwrap();
        let second = backups
            .check_restore(Some(&db), &backup.name)
            .await
            .unwrap();
        assert_ne!(first.token, second.token);
        assert!(backups.restore(Some(&db), &first.token).await.is_err());
        db.close().await;
    });
}

#[test]
fn only_backups_of_the_folder_can_be_restored() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let backups = dir.backups();
        backups.create_for(&db, day("2026-12-03")).await.unwrap();

        let database = dir.database().to_string_lossy().into_owned();
        for name in [
            "mostrador-libre.db",
            "../mostrador-libre.db",
            "..\\mostrador-libre.db",
            "diario-2026-12-03.db/../../mostrador-libre.db",
            "diario-2026-12-04.db",
            "diario-2026-12-3.db",
            "otra-cosa.db",
            database.as_str(),
        ] {
            assert!(
                backups.check_restore(Some(&db), name).await.is_err(),
                "aceptó {name}"
            );
        }
        db.close().await;
    });
}

/// Pone `bytes` en la carpeta con nombre de respaldo diario.
fn plant(backups: &Backups, name: &str, bytes: &[u8]) {
    std::fs::create_dir_all(backups.dir()).unwrap();
    std::fs::write(backups.dir().join(name), bytes).unwrap();
}

async fn edit_copy(path: &std::path::Path, sql: &str) {
    let mut conn = SqliteConnectOptions::new()
        .filename(path)
        .connect()
        .await
        .unwrap();
    sqlx::raw_sql(sql).execute(&mut conn).await.unwrap();
    conn.close().await.unwrap();
}

#[test]
fn a_file_that_is_not_a_backup_of_the_app_is_rejected() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let backups = dir.backups();
        create_data(&db).await;
        let good = backups.create_for(&db, day("2026-12-03")).await.unwrap();
        let good_bytes = std::fs::read(backups.dir().join(&good.name)).unwrap();

        // No es SQLite.
        plant(
            &backups,
            "diario-2026-11-01.db",
            b"esto es una planilla, no una base",
        );
        // Vacío.
        plant(&backups, "diario-2026-11-02.db", b"");
        // Cortado a la mitad (se llenó el pendrive, por ejemplo).
        plant(
            &backups,
            "diario-2026-11-03.db",
            &good_bytes[..good_bytes.len() / 2],
        );
        // Una base de SQLite de otra app.
        let other = backups.dir().join("diario-2026-11-04.db");
        let mut conn = SqliteConnectOptions::new()
            .filename(&other)
            .create_if_missing(true)
            .connect()
            .await
            .unwrap();
        sqlx::raw_sql("create table clientes (id integer primary key)")
            .execute(&mut conn)
            .await
            .unwrap();
        conn.close().await.unwrap();
        // De esta app, pero de una versión más nueva.
        let newer = backups.dir().join("diario-2026-11-05.db");
        plant(&backups, "diario-2026-11-05.db", &good_bytes);
        edit_copy(
            &newer,
            "insert into _sqlx_migrations (version, description, success, checksum, execution_time) values (999, 'futura', 1, x'00', 0)",
        )
        .await;
        // Con una migración que no es la de la app.
        let changed = backups.dir().join("diario-2026-11-06.db");
        plant(&backups, "diario-2026-11-06.db", &good_bytes);
        edit_copy(
            &changed,
            "update _sqlx_migrations set checksum = x'00' where version = 1",
        )
        .await;
        // Con una página dañada en el medio.
        // El encabezado de la segunda página (tipo de página inválido).
        let page = usize::from(u16::from_be_bytes([good_bytes[16], good_bytes[17]]));
        assert!(
            good_bytes.len() >= page * 3,
            "el respaldo debía tener varias páginas"
        );
        let mut damaged = good_bytes.clone();
        for byte in damaged.iter_mut().skip(page).take(8) {
            *byte = 0xFF;
        }
        plant(&backups, "diario-2026-11-07.db", &damaged);

        // De esta app, con todas las migraciones registradas, pero sin una tabla.
        let missing_table = backups.dir().join("diario-2026-11-08.db");
        plant(&backups, "diario-2026-11-08.db", &good_bytes);
        edit_copy(&missing_table, "drop table exchange_rates").await;

        for name in [
            "diario-2026-11-08.db",
            "diario-2026-11-01.db",
            "diario-2026-11-02.db",
            "diario-2026-11-03.db",
            "diario-2026-11-04.db",
            "diario-2026-11-05.db",
            "diario-2026-11-06.db",
            "diario-2026-11-07.db",
        ] {
            let error = backups.check_restore(Some(&db), name).await.unwrap_err();
            assert!(
                error.contains("no es un respaldo válido"),
                "{name}: {error}"
            );
        }
        let newer_error = backups
            .check_restore(Some(&db), "diario-2026-11-05.db")
            .await
            .unwrap_err();
        assert!(newer_error.contains("más nueva"), "{newer_error}");

        // El bueno sí pasa.
        backups.check_restore(Some(&db), &good.name).await.unwrap();
        db.close().await;
    });
}

#[test]
fn a_file_swapped_after_the_check_is_validated_again() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let backups = dir.backups();
        create_data(&db).await;
        let backup = backups.create_for(&db, day("2026-12-03")).await.unwrap();
        let check = backups
            .check_restore(Some(&db), &backup.name)
            .await
            .unwrap();

        plant(&backups, &backup.name, b"cambiado entre los dos pasos");
        assert!(backups.restore(Some(&db), &check.token).await.is_err());
        assert_eq!(
            db.select("select count(*) from products", &[])
                .await
                .unwrap(),
            vec![vec![json!(3)]]
        );
        db.close().await;
    });
}

#[test]
fn a_backup_of_an_older_version_gets_the_new_migrations() {
    block_on(async {
        let old_dir = TempDir::new();
        let older: &'static [_] = &MIGRATIONS[..MIGRATIONS.len() - 1];
        let old = Database::open_with(&old_dir.database(), older)
            .await
            .unwrap();
        old.transaction(&[statement(
            "insert into products (id, name, barcode, sale_unit, price_minor, currency, active, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            json!(["p1", "Arroz", null, "unit", 1250, "USD", 1, 1_000, 1_000]),
        )])
        .await
        .unwrap();
        let backup = old_dir
            .backups()
            .create_for(&old, day("2026-12-03"))
            .await
            .unwrap();
        old.close().await;

        // La app nueva, con la misma carpeta de respaldos.
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let backups = Backups::new(old_dir.backups().dir().to_path_buf(), dir.database());
        let check = backups
            .check_restore(Some(&db), &backup.name)
            .await
            .unwrap();
        assert_eq!(check.schema_version, older.last().unwrap().0);
        backups.restore(Some(&db), &check.token).await.unwrap();

        let migrations = db
            .select("select count(*) from _sqlx_migrations", &[])
            .await
            .unwrap();
        assert_eq!(migrations, vec![vec![json!(MIGRATIONS.len())]]);
        let products = db.select("select id from products", &[]).await.unwrap();
        assert_eq!(products, vec![vec![json!("p1")]]);
        // La tabla de la última migración (configuración del comercio, #64)
        // existe, vacía, y se puede usar.
        assert_eq!(
            db.select("select count(*) from store_configuration", &[])
                .await
                .unwrap(),
            vec![vec![json!(0)]]
        );
        db.transaction(&[statement(
            INSERT_STORE_CONFIGURATION,
            json!(["c1", "Verdulería", "AR", "ARS", null, "es-AR", 1_000, 1_000]),
        )])
        .await
        .unwrap();
        db.close().await;
    });
}

#[test]
fn keeps_the_last_7_daily_and_4_weekly() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let backups = dir.backups();

        // 40 días seguidos, del jueves 2026-10-01 al lunes 2026-11-09.
        for offset in 0..40 {
            let date = if offset < 31 {
                format!("2026-10-{:02}", offset + 1)
            } else {
                format!("2026-11-{:02}", offset - 30)
            };
            backups.create_for(&db, day(&date)).await.unwrap();
        }
        // Un archivo que no es un respaldo nunca se borra.
        plant(&backups, "notas.txt", b"no tocar");

        let names = |kind| -> Vec<String> {
            list(backups.dir())
                .unwrap()
                .into_iter()
                .filter(|b| b.kind == kind)
                .map(|b| b.name)
                .collect()
        };
        assert_eq!(
            names(BackupKind::Daily),
            [
                "diario-2026-11-09.db",
                "diario-2026-11-08.db",
                "diario-2026-11-07.db",
                "diario-2026-11-06.db",
                "diario-2026-11-05.db",
                "diario-2026-11-04.db",
                "diario-2026-11-03.db",
            ]
        );
        assert_eq!(names(BackupKind::Daily).len(), KEEP_DAILY);
        assert_eq!(
            names(BackupKind::Weekly),
            [
                "semanal-2026-W46.db",
                "semanal-2026-W45.db",
                "semanal-2026-W44.db",
                "semanal-2026-W43.db",
            ]
        );
        assert_eq!(names(BackupKind::Weekly).len(), KEEP_WEEKLY);
        assert!(backups.dir().join("notas.txt").exists());
        // No quedan temporales.
        let leftovers = std::fs::read_dir(backups.dir())
            .unwrap()
            .filter(|e| {
                e.as_ref()
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .ends_with(".tmp")
            })
            .count();
        assert_eq!(leftovers, 0);
        db.close().await;
    });
}

#[test]
fn the_weekly_backup_is_the_first_of_its_week_and_the_daily_is_updated() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let backups = dir.backups();

        // Lunes: la primera copia de la semana es también la semanal.
        backups.create_for(&db, day("2026-11-30")).await.unwrap();
        create_data(&db).await;
        // Martes, dos veces: la del día se actualiza, la semanal no se toca.
        backups.create_for(&db, day("2026-12-01")).await.unwrap();
        db.transaction(&[statement("delete from products where id = 'p1'", json!([]))])
            .await
            .unwrap();
        backups.create_for(&db, day("2026-12-01")).await.unwrap();

        let count_in = |name: &str| {
            let path = backups.dir().join(name);
            async move {
                let mut conn = SqliteConnectOptions::new()
                    .filename(path)
                    .read_only(true)
                    .connect()
                    .await
                    .unwrap();
                let products: i64 = sqlx::query_scalar("select count(*) from products")
                    .fetch_one(&mut conn)
                    .await
                    .unwrap();
                conn.close().await.unwrap();
                products
            }
        };
        assert_eq!(count_in("semanal-2026-W49.db").await, 0);
        assert_eq!(count_in("diario-2026-11-30.db").await, 0);
        assert_eq!(count_in("diario-2026-12-01.db").await, 2);
        db.close().await;
    });
}

#[test]
fn iso_weeks_at_the_edges_of_the_year() {
    for (date, expected) in [
        ("2026-12-03", (2026, 49)),
        ("2026-01-01", (2026, 1)),
        ("2025-12-29", (2026, 1)),
        ("2021-01-01", (2020, 53)),
        ("2024-12-30", (2025, 1)),
        ("2027-01-01", (2026, 53)),
        ("2027-01-04", (2027, 1)),
        ("2024-02-29", (2024, 9)),
    ] {
        assert_eq!(day(date).iso_week(), expected, "{date}");
    }
    assert_eq!(day("2027-01-01").weekly_name(), "semanal-2026-W53.db");
    assert_eq!(day("2026-12-03").daily_name(), "diario-2026-12-03.db");
}

#[test]
fn only_the_three_name_formats_are_backups() {
    assert_eq!(
        classify("diario-2026-12-03.db"),
        Some((BackupKind::Daily, "2026-12-03"))
    );
    assert_eq!(
        classify("semanal-2026-W49.db"),
        Some((BackupKind::Weekly, "2026-W49"))
    );
    assert_eq!(
        classify("antes-de-restaurar-2026-12-03-140509.db"),
        Some((BackupKind::BeforeRestore, "2026-12-03-140509"))
    );
    for name in [
        "mostrador-libre.db",
        "diario-2026-12-03.db-wal",
        "diario-2026-12-03",
        ".diario-2026-12-03.db.tmp",
        "diario-2026-12-03.db.db",
        "diario-../../x.db",
        "diario-2026/12/03.db",
        "semanal-2026-W4.db",
        "semanal-2026-49.db",
        "antes-de-restaurar-2026-12-03.db",
        "antes-de-restaurar-2026-12-03-1405ñ.db",
        "",
    ] {
        assert_eq!(classify(name), None, "{name}");
    }
}

#[test]
fn a_sale_during_the_restore_waits_and_is_not_lost() {
    block_on(async {
        let dir = TempDir::new();
        let db = Arc::new(Database::open(&dir.database()).await.unwrap());
        let backups = Arc::new(dir.backups());
        create_data(&db).await;
        let backup = backups.create_for(&db, day("2026-12-03")).await.unwrap();
        break_data(&db).await;
        let check = backups
            .check_restore(Some(&db), &backup.name)
            .await
            .unwrap();

        // La restauración se detiene con la conexión de escritura tomada,
        // después de guardar la base de antes y antes de reemplazarla.
        let (paused_tx, paused_rx) = std::sync::mpsc::channel::<()>();
        let (go_tx, go_rx) = std::sync::mpsc::channel::<()>();
        let go_rx = Mutex::new(go_rx);
        *backups.before_replace.lock().unwrap() = Some(Box::new(move || {
            paused_tx.send(()).unwrap();
            go_rx.lock().unwrap().recv().unwrap();
        }));
        let restoring = {
            let (db, backups) = (Arc::clone(&db), Arc::clone(&backups));
            let token = check.token.clone();
            tauri::async_runtime::spawn(async move { backups.restore(Some(&db), &token).await })
        };
        paused_rx
            .recv_timeout(Duration::from_secs(30))
            .expect("la restauración no llegó al reemplazo");

        // Justo ahí se cobra una venta.
        let sold = Arc::new(AtomicBool::new(false));
        let selling = {
            let (db, sold) = (Arc::clone(&db), Arc::clone(&sold));
            tauri::async_runtime::spawn(async move {
                db.transaction(&[product("venta", None)]).await.unwrap();
                sold.store(true, Ordering::SeqCst);
            })
        };
        std::thread::sleep(Duration::from_millis(500));
        assert!(
            !sold.load(Ordering::SeqCst),
            "la venta entró entre la copia previa y el reemplazo"
        );

        go_tx.send(()).unwrap();
        let result = restoring.await.unwrap().unwrap();
        selling.await.unwrap();
        assert!(sold.load(Ordering::SeqCst));

        // La venta esperó su turno y quedó sobre lo restaurado: no se perdió.
        assert_eq!(
            product_ids(&db).await,
            vec![
                vec![json!("p1")],
                vec![json!("p2")],
                vec![json!("p3")],
                vec![json!("venta")]
            ]
        );
        // Y la copia de antes es la base rota, sin la venta.
        let previous = backups.dir().join(
            result
                .previous_saved_as
                .expect("debía guardar la base de antes"),
        );
        let mut conn = SqliteConnectOptions::new()
            .filename(previous)
            .read_only(true)
            .connect()
            .await
            .unwrap();
        let ids: Vec<String> = sqlx::query_scalar("select id from products order by id")
            .fetch_all(&mut conn)
            .await
            .unwrap();
        assert_eq!(ids, ["p3"]);
        conn.close().await.unwrap();
        db.close().await;
    });
}

#[test]
fn a_backup_that_fails_to_migrate_leaves_the_current_base_intact() {
    block_on(async {
        // Un respaldo de la versión 1, cuando dos productos activos podían
        // tener el mismo código: la migración 2 (código único) falla.
        let old_dir = TempDir::new();
        let old = Database::open_with(&old_dir.database(), &MIGRATIONS[..1])
            .await
            .unwrap();
        old.transaction(&[product("a", Some("7790001")), product("b", Some("7790001"))])
            .await
            .unwrap();
        let old_backups = old_dir.backups();
        let backup = old_backups
            .create_for(&old, day("2026-12-03"))
            .await
            .unwrap();
        old.close().await;

        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        create_data(&db).await;
        let before = snapshot(&db).await;
        let backups = Backups::new(old_backups.dir().to_path_buf(), dir.database());

        // Revisar lo acepta (es una base sana de la versión 1)...
        let check = backups
            .check_restore(Some(&db), &backup.name)
            .await
            .unwrap();
        assert_eq!(check.schema_version, 1);
        // ...pero ponerlo al día falla antes de tocar la base actual.
        let error = backups.restore(Some(&db), &check.token).await.unwrap_err();
        assert!(error.contains("poner al día"), "{error}");

        assert_eq!(snapshot(&db).await, before, "la base actual cambió");
        let migrations = db
            .select("select count(*) from _sqlx_migrations", &[])
            .await
            .unwrap();
        assert_eq!(migrations, vec![vec![json!(MIGRATIONS.len())]]);
        // La app sigue escribiendo.
        db.transaction(&[product("nuevo", None)]).await.unwrap();
        // Sin temporales ni copia de antes: no llegó a reemplazar nada.
        let mut names: Vec<String> = std::fs::read_dir(backups.dir())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        assert_eq!(names, [backup.name.as_str(), "semanal-2026-W49.db"]);
        db.close().await;
    });
}

#[test]
fn a_base_that_does_not_open_can_still_be_restored() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        create_data(&db).await;
        let before = snapshot(&db).await;
        let backups = dir.backups();
        let backup = backups.create_for(&db, day("2026-12-03")).await.unwrap();
        db.close().await;

        // El archivo se daña: la app ya no lo puede abrir.
        let mut bytes = std::fs::read(dir.database()).unwrap();
        bytes[..100].fill(0xAB);
        std::fs::write(dir.database(), &bytes).unwrap();
        let state: DatabaseState = Database::open(&dir.database()).await;
        assert!(state.is_err(), "la base dañada abrió");

        // Sin base abierta, igual se puede listar, revisar y restaurar.
        assert!(backups
            .list()
            .unwrap()
            .iter()
            .any(|b| b.name == backup.name));
        let check = backups.check_restore(None, &backup.name).await.unwrap();
        let result = backups.restore(None, &check.token).await.unwrap();
        assert!(result.restart_required);

        // El archivo dañado quedó aparte, tal como estaba.
        let aside = result
            .previous_saved_as
            .expect("debía apartar la base dañada");
        assert!(aside.starts_with("danadas/"), "{aside}");
        let damaged = std::fs::read(backups.dir().join(&aside).join(DATABASE_FILE)).unwrap();
        assert_eq!(damaged, bytes);

        // Al reiniciar, la base abre con todo lo del respaldo.
        let db = Database::open(&dir.database()).await.unwrap();
        assert_eq!(snapshot(&db).await, before);
        db.close().await;
    });
}
