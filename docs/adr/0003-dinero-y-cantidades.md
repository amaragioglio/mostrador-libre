# 0003 — Dinero en centavos y cantidades en milésimas

**Estado:** aceptada · **Fecha:** 2026-12-01

## Contexto
La versión 0 guardaba precios como `REAL` (coma flotante) y stock como entero. Resultado: errores de redondeo, imposibilidad de vender 0,750 kg y un precio con texto (`'abc'`) que tumbó la app.

## Decisión
- **Dinero:** entero en la unidad mínima de la moneda (centavos). Tipo `Money` en `core` con su moneda (`USD`, `VES`, `ARS`, `MXN`...). Nunca se suman montos de monedas distintas sin convertir explícitamente con una tasa.
- **Cantidades:** entero en milésimas (`Quantity`). 1 unidad = 1000; 0,750 kg = 750.
- **Tasa del día:** se guarda en cada venta. La conversión redondea con una regla única y probada (mitad hacia arriba al centavo).
- **Validación:** Zod en `core`; ningún dato entra a la base sin validar.

## Consecuencias
- Toda operación de dinero pasa por funciones de `core` con pruebas.
- Mostrar montos siempre con `Intl.NumberFormat` según el país configurado.

## Alternativas descartadas
- **Decimales de coma flotante:** errores de redondeo acumulados.
- **Librerías de decimales arbitrarios:** innecesarias si todo es entero.
