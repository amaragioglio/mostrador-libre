use tauri_plugin_sql::{Migration, MigrationKind};

#[cfg(test)]
mod transaction_poc;

/// Base local del comercio. Debe ser igual a `DATABASE_URL` en
/// `apps/app/src/db/database.ts`. El plugin la guarda en la carpeta de
/// configuración de la app.
const DATABASE_URL: &str = "sqlite:mostrador-libre.db";

/// Migraciones que genera Drizzle en `packages/db/drizzle`, en orden. El plugin
/// las aplica al abrir la base y anota en ella cuáles ya corrió.
///
/// Para agregar una: `pnpm --filter @mostrador-libre/db db:generate --name <nombre>`
/// y sumarla aquí con la versión siguiente. Nunca editar una ya publicada:
/// el plugin guarda su checksum y la app no abriría.
fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "esquema_base",
            sql: include_str!("../../../../packages/db/drizzle/0000_esquema_base.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "codigo_de_barras_unico",
            sql: include_str!("../../../../packages/db/drizzle/0001_codigo_de_barras_unico.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "precio_entero_seguro",
            sql: include_str!("../../../../packages/db/drizzle/0002_precio_entero_seguro.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "usuarios_pin",
            sql: include_str!("../../../../packages/db/drizzle/0003_usuarios_pin.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "tasa_del_dia",
            sql: include_str!("../../../../packages/db/drizzle/0004_tasa_del_dia.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "configuracion_del_comercio",
            sql: include_str!(
                "../../../../packages/db/drizzle/0005_configuracion_del_comercio.sql"
            ),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "funciones_activables",
            sql: include_str!("../../../../packages/db/drizzle/0006_funciones_activables.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::new()
                .add_migrations(DATABASE_URL, migrations())
                .build(),
        )
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar Mostrador Libre");
}
