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
