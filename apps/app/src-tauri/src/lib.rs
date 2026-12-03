use tauri::Manager;

mod backup;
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

            // Respaldos: carpeta fija dentro de los datos de la app. La
            // interfaz nunca manda una ruta, solo el nombre de un respaldo.
            // También necesita la ruta de la base: si no abre, restaurar
            // reemplaza el archivo y la app se reinicia.
            let backups = match (app.path().app_data_dir(), app.path().app_config_dir()) {
                (Ok(data), Ok(config)) => Ok(backup::Backups::new(
                    data.join(backup::BACKUP_DIR),
                    config.join(db::DATABASE_FILE),
                )),
                (Err(error), _) | (_, Err(error)) => {
                    Err(format!("No se encontró la carpeta de respaldos: {error}"))
                }
            };
            app.manage::<backup::BackupState>(backups);
            backup::start_automatic(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::db_select,
            db::db_transaction,
            backup::backup_list,
            backup::backup_create,
            backup::backup_restore_check,
            backup::backup_restore,
        ])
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
