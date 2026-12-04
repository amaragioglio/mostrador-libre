fn main() {
    // Los únicos comandos que la interfaz puede llamar: la base (ADR 0007) y los
    // respaldos (#6). Tauri genera un permiso `allow-…` para cada uno y niega
    // cualquier otro comando propio. Los de respaldos se agrupan en el permiso
    // `allow-backups` de `permissions/backups.toml`.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "db_select",
            "db_transaction",
            "backup_list",
            "backup_create",
            "backup_restore_check",
            "backup_restore",
        ]),
    ))
    .expect("no se pudo preparar la compilación de Tauri");
}
