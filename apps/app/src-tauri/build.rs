fn main() {
    // Los únicos comandos que la interfaz puede llamar (ADR 0007). Tauri genera
    // un permiso `allow-…` para cada uno y niega cualquier otro comando propio.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["db_select", "db_transaction"]),
    ))
    .expect("no se pudo preparar la compilación de Tauri");
}
