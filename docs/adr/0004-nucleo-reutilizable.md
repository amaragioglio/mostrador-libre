# 0004 — Núcleo reutilizable y módulos por rubro

**Estado:** aceptada · **Fecha:** 2026-12-01

## Contexto
Después de esta app vienen otras para cafeterías, restaurantes, verdulerías y cocinas desde casa. Todas cobran, tienen caja, catálogo, monedas, fiado, usuarios y respaldos.

## Decisión
- `packages/core` es un **kit reutilizable** con lo que necesita cualquier comercio: dinero, cantidades, catálogo, ventas, caja, medios de pago, monedas, fiado, movimientos de stock, usuarios y roles.
- Lo específico de un rubro va en `modules/<rubro>` (por ejemplo, etiquetas de balanza y teclas rápidas en verdulería; mesas y comandas en cafetería).
- Dependencias permitidas: `modules` → `core`; `apps` → `core`, `modules`, `db`, `ui`. **`core` no depende de nadie.**

## Consecuencias
- Cada rubro nuevo reutiliza la mayor parte del trabajo.
- Hay que resistir meter lógica de un rubro en `core` "porque es más rápido".

## Alternativas descartadas
- **Una app monolítica con banderas por rubro:** se vuelve inmanejable.
- **Un repo por rubro desde el inicio:** duplica el núcleo; se reevaluará cuando haya un segundo rubro real.
