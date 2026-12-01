# 0002 — Tauri 2 + React + TypeScript

**Estado:** aceptada · **Fecha:** 2026-12-01

## Contexto
El comercio usa PCs viejas con Windows y celulares Android baratos; algunos dueños usan iPhone o Mac. La app necesita acceso nativo a impresora térmica, balanza, escáner y archivos de respaldo.

## Decisión
- **Tauri 2** como contenedor: un solo código para Windows, Android, iOS y macOS; instaladores chicos (unos 3 MB) y poco consumo de RAM.
- **React + TypeScript + Vite** para la interfaz.
- **Tailwind + shadcn/ui** para componentes accesibles y táctiles.
- La lógica de negocio en TypeScript puro (`packages/core`), no en Rust. Rust solo para comandos nativos (impresora, serial, respaldos).

## Consecuencias
- Windows 7 no está soportado (Tauri 2.12 lo dejó).
- El actualizador automático de Tauri no funciona en Android: allí las actualizaciones van por tienda o APK.
- iOS y macOS se compilan en las máquinas macOS de GitHub Actions y se firman con la cuenta de desarrollador de Apple.
- **Puerta de la fase 0:** si la app no rinde en un Android barato (2 a 3 GB de RAM), se reevalúa con Flutter antes de escribir funciones.

## Alternativas descartadas
- **Electron:** pesado para PCs viejas y sin Android.
- **Flutter:** muy bueno en Android, pero obliga a Dart en todo; queda como plan B.
- **React Native:** débil en Windows.
- **Python + Tkinter (versión 0):** no corre en Android y no permite un diseño moderno.
