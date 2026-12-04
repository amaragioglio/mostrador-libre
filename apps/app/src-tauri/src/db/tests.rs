//! Pruebas del módulo `db` contra SQLite real, en un archivo temporal (WAL y
//! la conexión de solo lectura no existen en una base en memoria).

use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};

use serde_json::{json, Value};

use std::sync::atomic::AtomicBool;
use std::sync::mpsc::{Receiver, SyncSender};
use std::sync::Mutex;

use sqlx::{Connection, Executor, SqliteConnection};

use super::{first_keyword, ready, Database, DatabaseState, MigrationSpec, Statement, MIGRATIONS};

struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "mostrador-libre-db-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).expect("no se pudo crear la carpeta temporal");
        Self(dir)
    }

    fn database(&self) -> PathBuf {
        self.0.join(super::DATABASE_FILE)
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

fn product(id: &str, price_minor: Value) -> Statement {
    statement(
        INSERT_PRODUCT,
        json!([id, format!("Producto {id}"), null, "unit", price_minor, "USD", 1, 1_000, 1_000]),
    )
}

async fn count(db: &Database, table: &str) -> i64 {
    let rows = db
        .select(&format!("select count(*) from {table}"), &[])
        .await
        .unwrap();
    rows[0][0].as_i64().unwrap()
}

#[test]
fn opens_with_wal_foreign_keys_and_every_migration() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();

        for pool in [&db.writer, &db.readers] {
            let journal: String = sqlx::query_scalar("PRAGMA journal_mode")
                .fetch_one(pool)
                .await
                .unwrap();
            assert_eq!(journal, "wal");
            let foreign_keys: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
                .fetch_one(pool)
                .await
                .unwrap();
            assert_eq!(foreign_keys, 1);
        }

        let applied = db
            .select(
                "select version, description, success from _sqlx_migrations order by version",
                &[],
            )
            .await
            .unwrap();
        let expected: Vec<Vec<Value>> = MIGRATIONS
            .iter()
            .map(|&(version, description, _)| vec![json!(version), json!(description), json!(1)])
            .collect();
        assert_eq!(applied, expected);
        assert_eq!(count(&db, "products").await, 0);
        db.close().await;
    });
}

#[test]
fn reopening_keeps_the_data_and_does_not_rerun_migrations() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        db.transaction(&[product("p1", json!(1250))]).await.unwrap();
        db.close().await;

        let db = Database::open(&dir.database()).await.unwrap();
        assert_eq!(count(&db, "products").await, 1);
        assert_eq!(count(&db, "_sqlx_migrations").await, MIGRATIONS.len() as i64);
        db.close().await;
    });
}

#[test]
fn refuses_to_open_if_an_applied_migration_changed() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        sqlx::query("update _sqlx_migrations set checksum = x'00' where version = 1")
            .execute(&db.writer)
            .await
            .unwrap();
        db.close().await;

        let error = Database::open(&dir.database())
            .await
            .err()
            .expect("debía fallar");
        assert!(error.contains("migración"), "{error}");
    });
}

#[test]
fn a_transaction_that_fails_in_the_middle_leaves_nothing_saved() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();

        // El 2.º precio es negativo: el CHECK de la tabla lo rechaza.
        let error = db
            .transaction(&[
                product("p1", json!(1250)),
                product("p2", json!(-1)),
                product("p3", json!(500)),
            ])
            .await
            .expect_err("el 2.º producto debía fallar");
        assert!(error.contains("CHECK constraint failed"), "{error}");
        assert_eq!(count(&db, "products").await, 0, "quedó una escritura a medias");

        // La conexión de escritura quedó limpia: lo mismo, corregido, entra entero.
        db.transaction(&[
            product("p1", json!(1250)),
            product("p2", json!(2400)),
            product("p3", json!(500)),
        ])
        .await
        .unwrap();
        assert_eq!(count(&db, "products").await, 3);
        db.close().await;
    });
}

fn sale_statements(sale_id: &str, product_id: &str) -> Vec<Statement> {
    vec![
        statement(
            "insert into sales (id, sale_date, currency, total_minor, paid_minor, sold_by, created_at, updated_at) values (?, '2026-12-02', 'USD', 500, 500, 'u1', 1000, 1000)",
            json!([sale_id]),
        ),
        statement(
            "insert into sale_lines (id, sale_id, position, product_id, product_name, quantity_milli, unit, unit_price_minor, line_total_minor, created_at) values (?, ?, 0, ?, 'Harina', 1000, 'unit', 500, 500, 1000)",
            json!([format!("{sale_id}-l"), sale_id, product_id]),
        ),
        statement(
            "insert into sale_payments (id, sale_id, position, method, amount_minor, currency, value_minor, created_at) values (?, ?, 0, 'cash', 500, 'USD', 500, 1000)",
            json!([format!("{sale_id}-p"), sale_id]),
        ),
    ]
}

/// Migración 7 (issue #31): una venta entra entera o no entra, y nunca se borra.
#[test]
fn a_sale_is_saved_whole_and_never_deleted() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        db.transaction(&[
            statement(
                "insert into users (id, name, role, pin_hash, created_at, updated_at) values ('u1', 'Ana', 'owner', 'hash', 0, 0)",
                json!([]),
            ),
            product("p1", json!(500)),
        ])
        .await
        .unwrap();

        // La línea apunta a un producto que no existe: falla después del encabezado.
        let error = db
            .transaction(&sale_statements("s1", "no-existe"))
            .await
            .expect_err("la línea debía fallar");
        assert!(error.contains("FOREIGN KEY"), "{error}");
        for table in ["sales", "sale_lines", "sale_payments"] {
            assert_eq!(count(&db, table).await, 0, "quedó {table} a medias");
        }

        db.transaction(&sale_statements("s1", "p1")).await.unwrap();
        for table in ["sales", "sale_lines", "sale_payments"] {
            assert_eq!(count(&db, table).await, 1);
        }

        for sql in [
            "delete from sales",
            "delete from sale_lines",
            "delete from sale_payments",
            "update sales set total_minor = 1",
        ] {
            let error = db
                .transaction(&[statement(sql, json!([]))])
                .await
                .expect_err(sql);
            assert!(error.contains("sale_is_permanent"), "{sql}: {error}");
        }

        let void = statement(
            "update sales set voided_at = 2000, voided_by = 'u1', void_reason = 'Error', updated_at = 2000 where id = 's1'",
            json!([]),
        );
        db.transaction(std::slice::from_ref(&void)).await.unwrap();
        let error = db
            .transaction(&[void])
            .await
            .expect_err("no se anula dos veces");
        assert!(error.contains("sale_already_voided"), "{error}");
        assert_eq!(count(&db, "sales").await, 1);
        db.close().await;
    });
}

/// Revisión de Codex en #59: REPLACE borra la fila que choca sin disparar los
/// triggers de DELETE (el escritor no prende `recursive_triggers`). Por el
/// escritor real: ni por id, ni por la posición en la venta, ni con upsert.
#[test]
fn a_saved_sale_cannot_be_rewritten_with_replace_or_upsert() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        db.transaction(&[
            statement(
                "insert into users (id, name, role, pin_hash, created_at, updated_at) values ('u1', 'Ana', 'owner', 'hash', 0, 0)",
                json!([]),
            ),
            product("p1", json!(500)),
        ])
        .await
        .unwrap();
        db.transaction(&sale_statements("s1", "p1")).await.unwrap();
        let snapshot = "select (select json_group_array(json_array(id, total_minor, paid_minor)) from sales),             (select json_group_array(json_array(id, position, unit_price_minor, line_total_minor)) from sale_lines),             (select json_group_array(json_array(id, position, amount_minor, value_minor)) from sale_payments)";
        let before = db.select(snapshot, &[]).await.unwrap();

        for sql in [
            // Por clave primaria.
            "insert or replace into sale_lines select id, sale_id, position, product_id, product_name, quantity_milli, unit, 1, 1, null, created_at from sale_lines",
            "replace into sale_payments select id, sale_id, position, method, 1, currency, rate_from, rate_to, rate, rate_effective_at, 1, created_at from sale_payments",
            "insert or replace into sales (id, sale_date, currency, total_minor, paid_minor, sold_by, created_at, updated_at) values ('s1', '2026-12-02', 'USD', 1, 1, 'u1', 1000, 1000)",
            // Por el índice único (venta, posición), con otro id.
            "insert or replace into sale_lines (id, sale_id, position, product_id, product_name, quantity_milli, unit, unit_price_minor, line_total_minor, created_at) values ('otra', 's1', 0, 'p1', 'Harina', 1000, 'unit', 1, 1, 1000)",
            "insert or replace into sale_payments (id, sale_id, position, method, amount_minor, currency, value_minor, created_at) values ('otro', 's1', 0, 'cash', 1, 'USD', 1, 1000)",
            // Upsert.
            "insert into sale_lines (id, sale_id, position, product_id, product_name, quantity_milli, unit, unit_price_minor, line_total_minor, created_at) values ('s1-l', 's1', 0, 'p1', 'Harina', 1000, 'unit', 1, 1, 1000) on conflict(id) do update set unit_price_minor = 1, line_total_minor = 1",
            "insert into sales (id, sale_date, currency, total_minor, paid_minor, sold_by, created_at, updated_at) values ('s1', '2026-12-02', 'USD', 1, 1, 'u1', 1000, 1000) on conflict(id) do update set total_minor = 1, paid_minor = 1",
        ] {
            let error = db
                .transaction(&[statement(sql, json!([]))])
                .await
                .expect_err(sql);
            assert!(error.contains("sale_is_permanent"), "{sql}: {error}");
        }
        assert_eq!(db.select(snapshot, &[]).await.unwrap(), before);
        db.close().await;
    });
}

#[test]
fn a_transaction_returns_the_rows_of_each_statement() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();

        let mut returning = product("p1", json!(1250));
        returning.sql.push_str(" returning id, price_minor");
        let results = db
            .transaction(&[product("p0", json!(1)), returning])
            .await
            .unwrap();
        assert_eq!(results, vec![vec![], vec![vec![json!("p1"), json!(1250)]]]);

        assert_eq!(db.transaction(&[]).await.unwrap(), Vec::<Vec<Vec<Value>>>::new());
        db.close().await;
    });
}

#[test]
fn only_integers_text_and_null_reach_sqlite() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();

        for bad in [
            json!(12.5),
            json!(true),
            json!([1]),
            json!({ "minor": 1 }),
            json!(9_007_199_254_740_992_i64),
            json!(-9_007_199_254_740_992_i64),
        ] {
            let error = db
                .transaction(&[product("ok", json!(1)), product("bad", bad.clone())])
                .await
                .expect_err(&format!("aceptó {bad}"));
            assert!(error.contains("Valor no permitido"), "{bad}: {error}");
            let error = db
                .select("select ? as value", std::slice::from_ref(&bad))
                .await
                .expect_err(&format!("db_select aceptó {bad}"));
            assert!(error.contains("Valor no permitido"), "{bad}: {error}");
        }
        assert_eq!(count(&db, "products").await, 0);

        // El entero seguro más grande pasa exacto, ida y vuelta.
        let max = 9_007_199_254_740_991_i64;
        db.transaction(&[product("max", json!(max))]).await.unwrap();
        let rows = db
            .select("select price_minor, barcode, name from products", &[])
            .await
            .unwrap();
        assert_eq!(rows, vec![vec![json!(max), Value::Null, json!("Producto max")]]);
        db.close().await;
    });
}

#[test]
fn reading_an_integer_javascript_cannot_hold_is_an_error() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let error = db
            .select("select 9007199254740992 as too_big", &[])
            .await
            .expect_err("debía fallar");
        assert!(error.contains("too_big"), "{error}");
        db.close().await;
    });
}

#[test]
fn rows_keep_columns_in_order_even_with_repeated_names() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let rows = db
            .select("select 'a' as id, 'b' as id, ? as id", &[json!(3)])
            .await
            .unwrap();
        assert_eq!(rows, vec![vec![json!("a"), json!("b"), json!(3)]]);
        db.close().await;
    });
}

#[test]
fn the_received_sql_cannot_close_the_transaction_or_leave_the_file() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let other = dir.0.join("otra.db");
        let attach = format!("ATTACH '{}' AS otra", other.display());
        for control in [
            "BEGIN",
            "commit",
            "  -- comentario\n END",
            "/* x */ rollback",
            "savepoint sp1",
            "release sp1",
            // Un COMMIT escondido en un texto con varias sentencias.
            "insert into settings (id, key, value, created_at, updated_at) values ('s', 'k', 'v', 1, 1); commit",
            attach.as_str(),
            "detach otra",
        ] {
            let error = db
                .transaction(&[product("p1", json!(1)), statement(control, json!([]))])
                .await
                .expect_err(&format!("aceptó {control}"));
            assert!(error.contains("SQL no permitido"), "{control}: {error}");
        }
        assert_eq!(count(&db, "products").await, 0, "quedó una escritura a medias");
        assert_eq!(count(&db, "settings").await, 0, "el COMMIT escondido guardó algo");
        assert!(!other.exists(), "ATTACH creó otro archivo");

        // Después, una escritura normal entra entera.
        db.transaction(&[product("p1", json!(1)), product("p2", json!(2))])
            .await
            .unwrap();
        assert_eq!(count(&db, "products").await, 2);
        db.close().await;
    });
}

#[test]
fn the_read_channel_cannot_copy_or_attach_other_files() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let copy = dir.0.join("copia.db");
        let other = dir.0.join("otra.db");
        // Empiezan como consulta para pasar el primer filtro: los frena el autorizador.
        for sql in [
            format!("select 1; VACUUM INTO '{}'", copy.display()),
            format!("select 1; ATTACH '{}' AS otra", other.display()),
            "select 1; BEGIN".to_string(),
        ] {
            let error = db
                .select(&sql, &[])
                .await
                .expect_err(&format!("db_select aceptó: {sql}"));
            assert!(error.contains("SQL no permitido"), "{sql}: {error}");
        }
        assert!(!copy.exists(), "VACUUM INTO creó una copia de la base");
        assert!(!other.exists(), "ATTACH creó otro archivo");
        db.close().await;
    });
}

#[test]
fn a_cancelled_transaction_rolls_back_and_frees_the_writer() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();

        // Un producto y después una consulta lenta: el futuro se cancela en el
        // medio, con el producto ya escrito dentro de la transacción.
        let slow = statement(
            "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c \
             LIMIT 20000000) SELECT count(*) FROM c",
            json!([]),
        );
        let statements = [product("p1", json!(1250)), slow];
        let cancelled = tokio::time::timeout(
            std::time::Duration::from_millis(100),
            db.transaction(&statements),
        )
        .await;
        assert!(cancelled.is_err(), "la transacción debía cancelarse a mitad de camino");

        // La conexión cancelada se cerró y SQLite deshizo la transacción: el
        // escritor guarda el mismo id, en una conexión nueva con su bandera apagada.
        db.transaction(&[product("p1", json!(500))])
            .await
            .expect("el escritor quedó trabado después de la cancelación");
        assert!(
            !db.current_writer_flag().load(Ordering::SeqCst),
            "la bandera de la conexión nueva quedó prendida"
        );
        let rows = db.select("select price_minor from products", &[]).await.unwrap();
        assert_eq!(rows, vec![vec![json!(500)]]);
        db.close().await;
    });
}

#[test]
fn db_select_cannot_write() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        db.transaction(&[product("p1", json!(1250))]).await.unwrap();

        for write in [
            "insert into settings (id, key, value, created_at, updated_at) values ('s', 'k', 'v', 1, 1)",
            "update products set price_minor = 0",
            "delete from products",
            "drop table products",
            "begin",
            "pragma journal_mode = delete",
        ] {
            let error = db
                .select(write, &[])
                .await
                .expect_err(&format!("db_select aceptó: {write}"));
            assert!(error.contains("solo acepta consultas"), "{write}: {error}");
        }

        // Aunque el SQL empiece como consulta, la conexión de solo lectura lo frena.
        let error = db
            .select("with gone as (select 1) delete from products", &[])
            .await
            .expect_err("db_select borró");
        assert!(error.contains("readonly"), "{error}");

        let rows = db
            .select("select price_minor from products", &[])
            .await
            .unwrap();
        assert_eq!(rows, vec![vec![json!(1250)]]);
        db.close().await;
    });
}

#[test]
fn foreign_keys_are_enforced_on_the_write_connection() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let error = db
            .transaction(&[
                statement("create table parent (id text primary key)", json!([])),
                statement(
                    "create table child (parent_id text references parent (id))",
                    json!([]),
                ),
                statement("insert into child values (?)", json!(["no-existe"])),
            ])
            .await
            .expect_err("aceptó una referencia rota");
        assert!(error.contains("FOREIGN KEY"), "{error}");
        db.close().await;
    });
}

#[test]
fn first_keyword_skips_spaces_and_comments() {
    assert_eq!(first_keyword("  SELECT 1"), "select");
    assert_eq!(first_keyword("-- uno\n/* dos */\n\tWith x as (select 1) select * from x"), "with");
    assert_eq!(first_keyword("/* sin cerrar"), "");
    assert_eq!(first_keyword(""), "");
}

/// Checksums SHA-384 de los bytes de cada migración, como los guarda sqlx en
/// `_sqlx_migrations`. Si una prueba falla aquí, alguien editó una migración ya
/// publicada: no se hace, se crea otra (ADR 0007, contrato de migraciones).
const CHECKSUMS: &[(i64, &str)] = &[
    (1, "CB42C2A8CAA28A3890B1658B94A1EA06B89688934196933717AC0D2A67756857C2074CE014D3109B0B9A8939F91198AE"),
    (2, "1E946432D0EAED8A0574776DFCFF4EC78C79F48B1FE7836851FF825DF290BFF3AF7F91D9F5DDFD5FFF0E5125727A66F7"),
    (3, "C48D3310D0DFF286625CE4F0BF4DEA7EBC1BDB92A6C6F71C0F7EAAFDB4029E871B9FE95FF1B4ED3744BC51C898A19EDE"),
    (4, "A96B5E60A3F957C76B07999F593B81972EDF363512BB0F2F164BEEF4923E6426574FC7797C7331C307FE5DE0205BE26A"),
    (5, "024DA9F32C3651776E0219CC0B9C1F929C6AECF489D8AE2589A553A8CB60DFE807126D2A2306D7683BF1F46884E6CF38"),
    (6, "FF005D933A29A45077EE13C9A5DEC5D7C23130D7A638D770F31B0E51479C40D266DFB64EF8ADD6DDE73C9EE851FBD854"),
    (7, "62F1948374B99848A99919E2DF2CC8C9881D56AA334406F3FED6364C2A01830440C8C9385FEDD5CFBC9605C4E82485BD"),
];

#[test]
fn every_published_migration_keeps_its_version_and_bytes() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        let rows = db
            .select("select version, hex(checksum) from _sqlx_migrations order by version", &[])
            .await
            .unwrap();
        let expected: Vec<Vec<Value>> = CHECKSUMS
            .iter()
            .map(|&(version, checksum)| vec![json!(version), json!(checksum)])
            .collect();
        assert_eq!(rows, expected);
        db.close().await;
    });
}

/// Arma, sin pasar por `Database`, una base como la dejaba el plugin `sql` en
/// una PC donde corrieron las versiones 1 a `versions`: cada migración en su
/// transacción y su fila en `_sqlx_migrations` (la misma tabla que crea sqlx).
async fn plugin_database(path: &std::path::Path, versions: usize) {
    let options = sqlx::sqlite::SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true);
    let mut conn = SqliteConnection::connect_with(&options).await.unwrap();
    conn.execute(
        "CREATE TABLE _sqlx_migrations (
            version BIGINT PRIMARY KEY,
            description TEXT NOT NULL,
            installed_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            success BOOLEAN NOT NULL,
            checksum BLOB NOT NULL,
            execution_time BIGINT NOT NULL
        )",
    )
    .await
    .unwrap();
    for (&(version, description, sql), &(_, checksum)) in
        MIGRATIONS.iter().zip(CHECKSUMS).take(versions)
    {
        let mut tx = conn.begin().await.unwrap();
        tx.execute(sql).await.unwrap();
        tx.execute(
            format!(
                "INSERT INTO _sqlx_migrations (version, description, installed_on, success, checksum, execution_time) \
                 VALUES ({version}, '{description}', '2026-11-01 10:00:00', 1, x'{checksum}', 1)"
            )
            .as_str(),
        )
        .await
        .unwrap();
        tx.commit().await.unwrap();
    }
    conn.execute(
        "INSERT INTO products (id, name, barcode, sale_unit, price_minor, currency, active, created_at, updated_at) \
         VALUES ('viejo', 'Yerba', '779', 'unit', 3500, 'ARS', 1, 1000, 1000)",
    )
    .await
    .unwrap();
    conn.close().await.unwrap();
}

#[test]
fn a_database_created_by_the_plugin_keeps_its_data_and_only_gets_new_migrations() {
    block_on(async {
        let dir = TempDir::new();
        plugin_database(&dir.database(), 3).await;

        // Migra: solo aplica las que faltan (4 en adelante) y conserva los datos.
        let db = Database::open(&dir.database()).await.unwrap();
        let installed = "select version, installed_on from _sqlx_migrations order by version";
        let before = db.select(installed, &[]).await.unwrap();
        assert_eq!(before.len(), MIGRATIONS.len());
        for row in &before[..3] {
            assert_eq!(row[1], json!("2026-11-01 10:00:00"), "reaplicó {row:?}");
        }
        let rows = db
            .select("select id, price_minor, currency from products", &[])
            .await
            .unwrap();
        assert_eq!(rows, vec![vec![json!("viejo"), json!(3500), json!("ARS")]]);
        assert_eq!(count(&db, "users").await, 0);
        db.close().await;

        // Reabre sin reaplicar nada.
        let db = Database::open(&dir.database()).await.unwrap();
        assert_eq!(db.select(installed, &[]).await.unwrap(), before);
        assert_eq!(count(&db, "products").await, 1);
        db.close().await;
    });
}

/// Una base creada por la versión publicada en `main` (#64, plugin `sql`): ya
/// tiene las migraciones 1 a 6, la configuración del comercio y datos. Tiene que
/// abrir con este migrador sin reaplicar nada y conservar todo al reabrir.
#[test]
fn a_database_from_the_published_app_with_store_configuration_opens_and_reopens() {
    block_on(async {
        let dir = TempDir::new();
        plugin_database(&dir.database(), 6).await;
        let options = sqlx::sqlite::SqliteConnectOptions::new().filename(dir.database());
        let mut conn = SqliteConnection::connect_with(&options).await.unwrap();
        conn.execute(
            "INSERT INTO store_configuration (id, name, country, base_currency, secondary_currency, locale, created_at, updated_at)              VALUES ('tienda', 'Abasto Mary', 'VE', 'VES', 'USD', 'es-VE', 1000, 1000);              INSERT INTO exchange_rates (id, \"from\", \"to\", rate, effective_at, created_by, created_at, updated_at)              VALUES ('tasa', 'USD', 'VES', '36.5', '2026-12-03', NULL, 1000, 1000);",
        )
        .await
        .unwrap();
        conn.close().await.unwrap();

        let installed = "select version, installed_on from _sqlx_migrations order by version";
        let configuration =
            "select name, country, base_currency, secondary_currency, locale from store_configuration";
        let expected_configuration =
            vec![vec![json!("Abasto Mary"), json!("VE"), json!("VES"), json!("USD"), json!("es-VE")]];
        for _ in 0..2 {
            let db = Database::open(&dir.database()).await.expect("no abrió la base publicada");
            let rows = db.select(installed, &[]).await.unwrap();
            assert_eq!(rows.len(), MIGRATIONS.len());
            for row in &rows[..6] {
                assert_eq!(row[1], json!("2026-11-01 10:00:00"), "reaplicó {row:?}");
            }
            assert_eq!(db.select(configuration, &[]).await.unwrap(), expected_configuration);
            assert_eq!(count(&db, "products").await, 1);
            assert_eq!(count(&db, "exchange_rates").await, 1);
            // Y sigue escribiendo: la configuración se actualiza por el camino normal.
            db.transaction(&[statement(
                "update store_configuration set updated_at = updated_at + 1",
                json!([]),
            )])
            .await
            .unwrap();
            db.close().await;
        }
    });
}

#[test]
fn a_failed_migration_rolls_back_and_the_app_does_not_open() {
    block_on(async {
        let dir = TempDir::new();
        plugin_database(&dir.database(), 3).await;

        // Una migración nueva que crea una tabla y después falla.
        let mut broken = MIGRATIONS.to_vec();
        let next = MIGRATIONS.len() as i64 + 1;
        broken.push((
            next,
            "rota",
            "CREATE TABLE half_done (id TEXT);\nINSERT INTO no_existe VALUES (1);",
        ));
        let broken: &'static [MigrationSpec] = Box::leak(broken.into_boxed_slice());

        let state: DatabaseState = Database::open_with(&dir.database(), broken).await;
        let error = state.as_ref().err().expect("debía fallar").clone();
        assert!(error.contains("migración"), "{error}");
        // Sin base, los comandos devuelven ese error: la app no se habilita.
        assert_eq!(ready(&state).err(), Some(error));

        // La migración rota no dejó nada; las anteriores, que sí estaban bien, quedaron.
        let options = sqlx::sqlite::SqliteConnectOptions::new().filename(dir.database());
        let mut conn = SqliteConnection::connect_with(&options).await.unwrap();
        let half: i64 = sqlx::query_scalar(
            "select count(*) from sqlite_master where name = 'half_done'",
        )
        .fetch_one(&mut conn)
        .await
        .unwrap();
        assert_eq!(half, 0, "quedó la tabla de la migración que falló");
        let versions: Vec<i64> =
            sqlx::query_scalar("select version from _sqlx_migrations order by version")
                .fetch_all(&mut conn)
                .await
                .unwrap();
        let expected: Vec<i64> = MIGRATIONS.iter().map(|&(version, _, _)| version).collect();
        assert_eq!(versions, expected);
        let products: i64 = sqlx::query_scalar("select count(*) from products")
            .fetch_one(&mut conn)
            .await
            .unwrap();
        assert_eq!(products, 1);
        conn.close().await.unwrap();
    });
}

/// Punto de pausa para la prueba de la carrera: si está armado para la bandera
/// de esta conexión y está prendida, el hilo de SQLite avisa que va a decidir
/// sobre una sentencia de transacción de la interfaz y espera a que la prueba
/// cancele la llamada. Desarmado, no hace nada.
type Pause = (usize, SyncSender<()>, Receiver<()>);
static PAUSE: Mutex<Option<Pause>> = Mutex::new(None);

pub(super) fn pause_point(restricted: &AtomicBool) {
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

#[test]
fn a_commit_queued_before_cancelling_never_runs_unprotected() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        // Asegura que la conexión de escritura existe para conocer su bandera.
        db.transaction(&[product("p0", json!(1))]).await.unwrap();

        // El hilo de SQLite se detiene justo antes de decidir sobre el COMMIT
        // de la interfaz, con el producto ya escrito en la transacción.
        let (reached_tx, reached_rx) = std::sync::mpsc::sync_channel(0);
        let (resume_tx, resume_rx) = std::sync::mpsc::sync_channel(0);
        let key = db.current_writer_flag() as *const AtomicBool as usize;
        *PAUSE.lock().unwrap() = Some((key, reached_tx, resume_rx));

        let statements = [product("p1", json!(1250)), statement("COMMIT", json!([]))];
        let mut pending = Box::pin(db.transaction(&statements));
        let mut reached = tokio::task::spawn_blocking(move || reached_rx.recv());
        // Mueve el futuro hasta la pausa (sin `tokio::select!`, para no sumar crates).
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
        .await;
        // Se cancela con el COMMIT ya en manos del hilo de SQLite, y después se
        // lo deja seguir: tiene que decidir con la protección prendida.
        drop(pending);
        resume_tx.send(()).unwrap();

        // El escritor se recupera y el COMMIT de la interfaz no guardó nada:
        // el mismo id entra ahora, con su precio.
        db.transaction(&[product("p1", json!(500))])
            .await
            .expect("el escritor quedó trabado después de la cancelación");
        let rows = db
            .select("select id, price_minor from products order by id", &[])
            .await
            .unwrap();
        assert_eq!(
            rows,
            vec![vec![json!("p0"), json!(1)], vec![json!("p1"), json!(500)]],
            "el COMMIT de la interfaz guardó el producto"
        );
        db.close().await;
    });
}
