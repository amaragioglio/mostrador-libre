// Evita que en Windows se abra una consola extra en la versión final.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    mostrador_libre_lib::run()
}
