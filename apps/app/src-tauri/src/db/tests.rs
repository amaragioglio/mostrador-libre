//! Pruebas del módulo `db` contra SQLite real, en un archivo temporal (WAL y
//! la conexión de solo lectura no existen en una base en memoria).

use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};

use serde_json::{json, Value};

use super::{first_keyword, Database, Statement, MIGRATIONS};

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

        assert_eq!(db.transaction(&[]).await.unwrap(), Vec::<Vec<_>>::new());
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
fn db_transaction_cannot_open_close_or_split_the_transaction() {
    block_on(async {
        let dir = TempDir::new();
        let db = Database::open(&dir.database()).await.unwrap();
        for control in [
            "BEGIN",
            "commit",
            "  -- comentario\n END",
            "/* x */ rollback",
            "savepoint sp1",
            "release sp1",
        ] {
            let error = db
                .transaction(&[product("p1", json!(1)), statement(control, json!([]))])
                .await
                .expect_err(&format!("aceptó {control}"));
            assert!(error.contains("transacción"), "{control}: {error}");
        }
        assert_eq!(count(&db, "products").await, 0);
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
