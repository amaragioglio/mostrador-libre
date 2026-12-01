# 0001 — Local-first: los datos viven en el dispositivo

**Estado:** aceptada · **Fecha:** 2026-12-01

## Contexto
Los comercios objetivo tienen cortes de internet y de luz (Venezuela, Argentina, zonas rurales). Las quejas más repetidas contra la competencia son sincronizaciones que fallan, stock duplicado y datos "atrapados en sus servidores". Además, una app gratuita que depende de un servidor propio termina cobrando (caso Treinta).

## Decisión
La base de datos SQLite en el dispositivo del comercio es la **fuente de verdad**. La app funciona completa sin internet. La nube (sincronización con el celular del dueño) será **opcional** y llegará en la fase 3.

## Consecuencias
- Cero costo de servidor por usuario: la app puede ser gratis para siempre.
- Necesitamos respaldos automáticos y restauración fáciles, porque el archivo es el negocio.
- IDs UUID v7 desde el día uno, para que la sincronización futura no choque.

## Alternativas descartadas
- **SaaS en la nube:** costo por usuario y dependencia de internet.
- **PWA con almacenamiento del navegador:** el navegador puede borrar los datos; inaceptable para la caja de un negocio.
