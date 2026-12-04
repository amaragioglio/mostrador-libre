# 0008 — Funciones activables por comercio

**Estado:** propuesta · **Fecha:** 2026-12-04 · **Issue:** #73

## Contexto

Mostrador Libre tiene que servir a un almacén, a una verdulería y a una carnicería, y después a cafeterías y otros rubros (ADR 0004). No todos usan lo mismo: una verdulería vende casi todo por peso y con etiquetas de balanza; un almacén quizás no fía. Si cada pantalla decide sola qué mostrar, aparecen `if (rubro === ...)` repartidos por la app, que es justo la "app monolítica con banderas por rubro" que el ADR 0004 descarta.

Hace falta **un solo lugar** que diga qué funciones existen, cuáles vienen prendidas según el rubro y cuáles dependen de otras, y una forma simple de preguntarlo desde la interfaz.

## Decisión

1. **Catálogo en `core`.** Cada función es una definición con:
   - `id` con espacio de nombres (`sale.byWeight`, `credit.accounts`). Los módulos de rubro usan el suyo (`greengrocer.…`).
   - `description`: qué hace, para quien lee el código. Los textos que ve el usuario están en el archivo de traducción de la app.
   - `defaultEnabled` y, si cambia según el rubro, `defaultsByBusinessType` (p. ej. códigos de balanza: apagado en almacén, prendido en verdulería y carnicería).
   - `requires`: las funciones que necesita (códigos de balanza → venta por peso).

   `defineFeatureCatalog([...])` arma el catálogo y falla al arrancar si hay un id repetido, una dependencia que no existe o un ciclo.
2. **Los módulos registran las suyas sin tocar el núcleo.** Un módulo exporta su lista de definiciones; la app arma el catálogo con `defineFeatureCatalog([...CORE_FEATURES, ...moduloFeatures])`. `core` no conoce a los módulos.
3. **Se guarda en la configuración del comercio (#56).** El rubro es una columna nueva de `store_configuration` (`business_type`, por defecto `general`). Lo que el dueño cambia se guarda en `store_features`: una fila por función, con su id y si está prendida. **Solo se guarda lo que el dueño tocó**; el resto sigue el valor por defecto del rubro. Así, sumar una función nueva no necesita migración.
4. **Estado efectivo = lo elegido y todas sus dependencias.** `resolveFeatures(catalogo, { businessType, overrides })` devuelve `isEnabled(id)`. Si se apaga "venta por peso", "códigos de balanza" queda apagada **sin escribir nada sobre ella**: al volver a prender la primera, la segunda vuelve como estaba. En Ajustes, una función bloqueada se ve deshabilitada con el aviso "Necesita: …". Esto además evita escribir varias filas a la vez, que todavía no se puede hacer en una transacción (ADR 0007).
5. **`isEnabled("…")` en la interfaz.** La app pone el estado resuelto en un contexto de React; las pantallas preguntan `useFeatures().isEnabled(FEATURES.saleByWeight)`. Un id que no existe lanza error, para que un error de tipeo no apague algo en silencio.
6. **Apagar nunca borra.** Una función apagada solo **oculta** la interfaz. No se borran filas, no se cambian productos, ventas ni cuentas. Un producto que ya se vende por kilo sigue vendiéndose igual; lo que se oculta es la opción de crear productos nuevos por peso. Si un módulo deja de estar, su fila en `store_features` queda guardada y se ignora.
7. **Solo el dueño.** Ajustes y las escrituras piden el permiso nuevo `store.configure`, que solo tiene el rol dueño.

## Consecuencias

- Cada issue que agrega una función (fiado, turnos, gastos…) ya tiene su interruptor: consulta `isEnabled` y listo. El interruptor puede existir antes que la función (hoy varias están en el catálogo sin pantalla todavía).
- Cambiar el valor por defecto de un rubro cambia la app de los comercios que **no** tocaron esa función. Es lo esperado, pero hay que decirlo en el PR que lo cambie.
- La lista de rubros vive en `core` (y en un `CHECK` de la base): sumar un rubro necesita una migración. Las funciones de un módulo no la necesitan.
- El rubro hoy se elige en Ajustes; el asistente del primer uso no lo pregunta (queda `general`).

## Alternativas descartadas

- **Una columna por función en `store_configuration`:** cada función nueva necesita migración, y un módulo tendría que tocar el esquema del núcleo.
- **Un JSON con todas las funciones en una columna:** cada cambio reescribe el objeto entero; dos ventanas que guardan a la vez se pisan, y la base no puede validar nada.
- **Prender automáticamente las dependencias al prender una función (o apagar las que dependen al apagar):** escribe varias filas a la vez y pierde lo que el dueño había elegido. Calcularlo al leer es más simple y no pierde nada.
- **Funciones por usuario o por caja:** no lo pide nadie todavía. El catálogo no lo impide más adelante.
