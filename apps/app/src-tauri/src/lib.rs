use tauri::Manager;

mod db;
#[cfg(test)]
mod transaction_poc;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            // Ruta fija: la carpeta de configuración de la app, la misma que
            // usaba el plugin `sql`. La interfaz no elige qué archivo abrir.
            let state = match app.path().app_config_dir() {
                Ok(dir) => match std::fs::create_dir_all(&dir) {
                    Ok(()) => tauri::async_runtime::block_on(db::Database::open(
                        &dir.join(db::DATABASE_FILE),
                    )),
                    Err(error) => Err(format!("No se pudo crear la carpeta de la base: {error}")),
                },
                Err(error) => Err(format!("No se encontró la carpeta de la app: {error}")),
            };
            // Si falla, la app igual arranca: la interfaz muestra el error.
            app.manage::<db::DatabaseState>(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![db::db_select, db::db_transaction])
        .build(tauri::generate_context!())
        .expect("no se pudo iniciar Mostrador Libre")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                if let Ok(database) = app.state::<db::DatabaseState>().inner() {
                    tauri::async_runtime::block_on(database.close());
                }
            }
        });
}
