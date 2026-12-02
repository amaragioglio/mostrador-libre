# Mostrador Libre

**Punto de venta e inventario gratis y open source para el comercio de barrio:** minimarket, verdulería, carnicería, almacén, bodega y abasto.

- Funciona **sin internet**.
- **Tus datos son tuyos:** viven en tu equipo y los puedes exportar cuando quieras.
- Pensado para Latinoamérica: venta por peso, fiado, dos monedas con la tasa del día.
- Windows y Android (iPhone y Mac también).

> 🚧 **En construcción.** Todavía no hay una versión para usar. Puedes seguir el avance en los [issues](../../issues).

## Para quienes quieren contribuir

### Correr la app en Windows

**Requisitos (una sola vez):**

1. **Microsoft C++ Build Tools:** descarga el [instalador de Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) y marca **"Desarrollo para el escritorio con C++"** (incluye el compilador MSVC y el SDK de Windows). Rust lo necesita para compilar.
2. **WebView2:** ya viene con Windows 10 y 11. Si falta, instala el [Evergreen Bootstrapper](https://developer.microsoft.com/microsoft-edge/webview2/).
3. **Rust:** instálalo con [rustup](https://rustup.rs/) y deja la opción por defecto (toolchain `stable-msvc`).
4. **Node.js 24** (la versión de `.nvmrc`): desde [nodejs.org](https://nodejs.org/).
5. **pnpm:** en una terminal, `corepack enable` (usa la versión fijada en `package.json`).

Para revisar que todo está bien: `pnpm --filter app tauri info` (todo en ✔ en la sección *Environment*).

**Abrir la app:**

```sh
pnpm install
pnpm --filter app tauri dev
```

La primera vez tarda varios minutos porque compila la parte en Rust; las siguientes es casi instantáneo. Al guardar un archivo de `apps/app/src`, la ventana se actualiza sola.

Para trabajar solo la interfaz en el navegador (sin Rust): `pnpm --filter app dev` y abre <http://localhost:1420>.

**Comandos de calidad** (desde la raíz): `pnpm format`, `pnpm lint`, `pnpm typecheck`, `pnpm test`.

### Instalar el APK de prueba en un teléfono Android

Requiere **Android 7 o posterior** y un teléfono ARM de 32 o 64 bits. Es una
versión de desarrollo para probar la app, todavía en construcción.

1. Abre [Actions → Build Android](https://github.com/amaragioglio/mostrador-libre/actions/workflows/build-android.yml)
   y elige una ejecución verde del commit o PR que quieres probar. Se ejecuta en
   cada PR, al subir a `main` y manualmente con **Run workflow**.
2. Con tu sesión de GitHub iniciada, descarga el artefacto
   **mostrador-libre-android-prueba** (se conserva durante 14 días).
3. Descomprime el ZIP y copia `mostrador-libre-android-prueba.apk` al teléfono.
4. Abre el APK desde Archivos. Si Android lo pide, permite **Instalar apps
   desconocidas** para esa aplicación de archivos. Confirma la instalación y abre
   **Mostrador Libre**. Después puedes quitar ese permiso.
5. Activa el modo avión y comprueba que la pantalla inicial abre sin conexión.

Cada ejecución genera una **llave de prueba distinta**, verifica la firma del APK
y elimina la llave. No usa secretos ni publica llaves en los artefactos. Android
no permite actualizar una instalación firmada con otra llave: para probar un APK
de otra ejecución, desinstala primero la versión anterior. **Desinstalar borra los
datos locales**; usa estos APKs solo con datos de prueba.

La firma de producción se configurará más adelante con GitHub Secrets. Estos APKs
no están destinados a Google Play ni a registrar ventas reales.

### Documentación
- Reglas del proyecto: [AGENTS.md](AGENTS.md)
- Decisiones de arquitectura: [docs/adr](docs/adr)
- Seguridad: [SECURITY.md](SECURITY.md)

## Licencia
[AGPL-3.0](LICENSE). En palabras simples:
- Puedes usar Mostrador Libre gratis, en tu negocio o en el de tus clientes.
- Puedes modificarlo y redistribuirlo, siempre con la misma licencia.
- Si ofreces una versión modificada como servicio (por ejemplo, en la nube), tienes que publicar tus cambios.

El nombre y el logo de Mostrador Libre no están cubiertos por la licencia del código.
