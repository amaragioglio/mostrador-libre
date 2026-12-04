# AGENTS.md — Reglas para todos los agentes

Este archivo lo leen todos los agentes que trabajan en el repo (Claude Code, Codex, OpenCode con DeepSeek o Kimi, y cualquier otro). Si una instrucción de un issue choca con este archivo, **gana este archivo**. Si crees que este archivo está mal, dilo en el PR; no lo ignores.

## Qué es Mostrador Libre

App gratuita y open source de punto de venta e inventario para comercios de barrio: minimarket, verdulería, carnicería, almacén, bodega y abasto, en Latinoamérica y comercios latinos de EE.UU.

La promesa al comerciante: **la app nunca pierde una venta, funciona sin internet y sus datos son suyos.**

Lo que importa, en este orden:
1. Cobrar rápido y bien.
2. Cerrar la caja sin errores.
3. Vender por peso, fiar y cobrar en dos monedas.
4. Todo lo demás (reportes, IA, sincronización) viene después.

No agregues funciones que el issue no pide. Menos cosas, bien hechas.

## Stack (no cambiarlo sin un ADR aprobado)

| Capa | Tecnología |
| --- | --- |
| App | Tauri 2 (Windows, Android, iOS, macOS) |
| Interfaz | React + TypeScript + Vite |
| Estilo | Tailwind CSS + shadcn/ui (Radix) |
| Lógica de negocio | `packages/core`: TypeScript puro, sin React ni base de datos |
| Base de datos | SQLite en el dispositivo, vía el plugin oficial `sql` de Tauri |
| Esquema y migraciones | Drizzle ORM (`packages/db`) |
| Validación | Zod |
| Estado y formularios | Zustand + React Hook Form |
| Pruebas | Vitest (lógica) + Playwright (flujos) |
| Formato y lint | Biome |
| Paquetes | pnpm workspaces |

Las decisiones y su porqué están en `docs/adr/`. Léelas antes de proponer cambios de arquitectura.

## Estructura

```
apps/app/          Tauri + React: pantallas y comandos nativos (Rust en src-tauri/)
packages/core/     núcleo reutilizable: dinero, cantidades, catálogo, ventas, caja, fiado, stock, usuarios
packages/db/       esquema Drizzle, migraciones y acceso a datos
packages/ui/       componentes compartidos y sistema de diseño
modules/           módulos por rubro (más adelante: verdulería, carnicería, cafetería...)
docs/adr/          decisiones de arquitectura
```

**El núcleo es un kit reutilizable.** Lo que sirve a cualquier comercio va en `packages/core`. Lo que es de un solo rubro va en `modules/<rubro>`. `core` nunca importa de `modules`, de `apps` ni de `db`.

## Reglas de datos (no negociables)

1. **Dinero en centavos enteros.** Nunca `number` con decimales para dinero, nunca `REAL` en la base. 12,50 se guarda como `1250`. Usa el tipo `Money` de `core`.
2. **Cantidades en milésimas.** 0,750 kg = `750`; 1 unidad = `1000`. Usa el tipo `Quantity` de `core`.
3. **El stock nunca se escribe a mano.** Sale de sumar movimientos (venta, compra, merma, ajuste con motivo). No existe `UPDATE ... SET stock = ...`.
4. **Cada venta guarda su moneda, la tasa del día y cada medio de pago por separado.** Un cierre de caja viejo tiene que dar lo mismo siempre.
5. **IDs UUID v7** en todas las tablas.
6. **Nada se borra.** Ventas: se anulan con registro de quién y por qué. Productos y clientes: se desactivan.
7. **Validación en un solo lugar** (Zod en `core`). Ningún dato entra a la base sin pasar por ahí.
8. **Una venta se guarda entera o no se guarda** (transacción).

## Idioma

- **Código** (variables, funciones, tipos, tablas): inglés.
- **Textos que ve el usuario**: español, siempre desde archivos de traducción, nunca escritos sueltos en un componente.
- **Docs, issues, PRs y commits**: español.

Glosario de dominio (español → código):

| Español | Código |
| --- | --- |
| venta | `sale` |
| caja / turno de caja | `cashSession` |
| arqueo | `cashCount` |
| fiado / cuenta corriente | `credit` / `creditAccount` |
| abono | `creditPayment` |
| merma | `shrinkage` |
| tasa del día | `exchangeRate` |
| medio de pago | `paymentMethod` |
| PLU / código de balanza | `plu` / `scaleBarcode` |

## Cómo trabajar una tarea

1. Trabaja **solo el issue que te asignaron**, en su propia rama (`feat/...`, `fix/...`, `chore/...`, `docs/...`). Una rama = un issue.
2. Toca solo los archivos que el issue necesita. Si tienes que tocar algo fuera de su alcance, explícalo en el PR.
3. Escribe las pruebas junto con el código. La lógica de dinero, stock, caja y fiado **no entra sin pruebas**.
4. Antes de abrir el PR, corre y pasa: `pnpm format`, `pnpm lint`, `pnpm typecheck`, `pnpm test`.
5. Commits con formato convencional en español: `feat: apertura de caja`, `fix: redondeo en vuelto`.
6. Abre el PR con la plantilla. Termina la descripción con `Closes #N` (en inglés: GitHub no reconoce "Cierra" y el issue no se cierra solo). Explica en español sencillo qué cambia, por qué y cómo probarlo. El dueño del repo está aprendiendo: el PR también le enseña.
7. **No hagas merge.** Lo hace el dueño del repo (o el manager, con sus reglas) después de la revisión cruzada.
8. **Haz `git push` a la rama del PR y responde en el PR qué corregiste, con el hash del commit.** Un arreglo que no está en GitHub no existe.
9. **No combines la rama de otro PR en la tuya** salvo que el issue lo pida (dependencia declarada). Si dependes de otro PR, dilo en el tuyo.
10. Firma tus comentarios con tu nombre de agente ("Claude Code", "Codex", "DeepSeek"). Una revisión cruzada empieza con "Revisión cruzada: <modelo>", dice el commit revisado y termina con `VEREDICTO: aprobar` o `VEREDICTO: cambios`.

Si algo no está claro o el issue pide una decisión de producto, **para y pregunta en el issue**. No improvises.

### Equipo de agentes

- **Como máximo 8 agentes trabajando a la vez**, y solo cuando hacen falta. En la práctica, 3 o 4: el cuello de botella son las revisiones y los choques (migraciones, mismas pantallas), no escribir código.
- En paralelo van tareas que no se pisen: lógica pura en `core` sin base de datos ni pantallas es lo más seguro.
- **Revisión cruzada:** un PR lo revisa un modelo distinto al que lo escribió (o al último que lo cambió). Lo de Claude Code lo revisa Codex; lo de Codex o DeepSeek lo puede revisar Claude.

## Seguridad

- **Nunca** leas, copies, imprimas ni subas: `.env`, llaves de firma (`*.keystore`, `*.jks`, `*.p12`, `*.p8`), tokens, contraseñas ni bases de datos reales de comercios.
- Los secretos solo viven en GitHub Secrets. Si un paso los necesita, documenta el nombre del secreto; no su valor.
- No agregues dependencias sin justificarlo en el PR (qué hace, por qué no alcanza con lo que hay, licencia, mantenimiento).
- Permisos mínimos de Tauri: la interfaz solo accede a la base, a la carpeta de respaldos y a la impresora.
- Nada de cargar código ni recursos desde internet en la app.
- No desactives pruebas, reglas de lint ni chequeos de tipos para que algo pase.

## Definición de hecho

- Cumple el criterio de aceptación del issue.
- Formato, lint, tipos y pruebas en verde, local y en CI.
- Sin `any` nuevos, sin `// @ts-ignore`, sin `console.log` olvidados.
- Si cambia algo que el usuario ve: textos en el archivo de traducción y captura en el PR.
- Si cambia una decisión de arquitectura: ADR nuevo o actualizado.
