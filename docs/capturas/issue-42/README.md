# Catálogo — issue #42

Capturas del flujo real de React, `core` y `packages/db`, con datos ficticios en una
base SQLite temporal. Playwright reemplaza únicamente el transporte del plugin
SQL de Tauri para poder ejecutar las pruebas en Chromium. No son capturas de una
instalación nativa ni contienen datos de comercios.

- `01-catalogo-*`: lista con productos por unidad, kg y litro, en ARS, USD y VES.
- `02-edicion-*`: búsqueda por código y edición de nombre y precio.
- `03-desactivacion-*`: confirmación antes de desactivar, conservando los datos.
- `04-codigo-repetido-*`: error de código repetido y formulario conservado.

Los sufijos `chromium` y `mobile` corresponden a escritorio (1280 px) y al tamaño
de pantalla de un Pixel 7 emulado. Se reutilizan los estilos existentes.

Para reproducir las pruebas:

```powershell
pnpm install
pnpm --filter @mostrador-libre/app exec playwright install chromium
pnpm --filter @mostrador-libre/app test:e2e
```

Para actualizar estas capturas en PowerShell:

```powershell
$env:UPDATE_CAPTURES = '1'
pnpm --filter @mostrador-libre/app test:e2e
Remove-Item Env:UPDATE_CAPTURES
```

Para probar en la app nativa, ejecutar `pnpm --filter @mostrador-libre/app tauri dev`.
El catálogo se abre después de que Tauri abre la base y aplica sus migraciones.
