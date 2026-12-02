// Punto de entrada nativo. Por ahora no hay comandos ni plugins: la interfaz
// no necesita acceder a nada del sistema todavía.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar Mostrador Libre");
}
