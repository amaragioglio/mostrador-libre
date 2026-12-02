# Base visual del mostrador

Componentes React compartidos para pantallas de mostrador. Importar los estilos una vez,
después de Tailwind:

```css
@import "tailwindcss";
@import "@mostrador-libre/ui/styles.css";
```

```tsx
import { Alert, Button, Field, NumericKeypad, ProductCard } from "@mostrador-libre/ui";
```

Aplicar `.light` o `.dark` al contenedor de la pantalla. Los tokens usan nombres
semánticos: la misma variable cambia de valor según el tema. No hay fuentes,
imágenes ni otros recursos descargados de internet.

| Base | Tokens / decisión |
| --- | --- |
| Colores | `--background`, `--surface`, `--foreground`, `--muted-foreground`, `--primary`, `--secondary`, `--input`, `--ring` y pares de estados |
| Tipografía | `--font-sans`: Segoe UI / sistema; `--text-base`: 18 px; `--text-small`: 16 px; `--text-amount`: 40–56 px |
| Espaciado | `--space-1/2/3/4/6/8`: 4 / 8 / 12 / 16 / 24 / 32 px |
| Radios | `--radius-sm/md/lg/xl`: 8 / 12 / 16 / 24 px |
| Tacto | `--touch-target`: mínimo 48 px de alto y ancho en botones; campos y teclas de 56 px |
| Foco | Contorno de 3 px y separación de 4 px; visible al navegar con teclado |

Los tamaños en píxeles corresponden a la raíz habitual de 16 px. Se usan `rem`
para respetar las preferencias de tamaño de texto.

## Contratos

- `Button` conserva la composición de shadcn/ui con Radix `Slot`, `asChild`, variantes
  y tamaños. Todos los tamaños tienen un mínimo de 48 px. El tipo predeterminado es
  `button`, para evitar enviar formularios accidentalmente.
- `Field` conecta etiqueta, ayuda y error con el campo mediante IDs estables. El error
  activa `aria-invalid` y se distingue con texto, además del borde.
- `NumericKeypad` es controlado: recibe `value` y `onValueChange`. Edita texto con
  coma, permite corregir y borrar y limita a nueve dígitos. No valida importes,
  cantidades del dominio ni realiza cálculos de dinero. Las teclas son botones
  nativos y se pueden activar con Tab, Enter o Espacio.
- `ProductCard` recibe `price` ya formateado por `core`. Es un botón nativo; acepta
  `disabled`, `aria-pressed` y una ilustración opcional.
- `Alert` tiene tonos `info`, `success`, `warning` y `danger`. Incluye texto e icono;
  los errores usan `role="alert"` y los demás avisos `role="status"`.

Los textos por defecto del teclado están en `src/i18n/es.ts`. Las etiquetas, precios
y mensajes de cada pantalla vienen del consumidor, desde sus traducciones.

## Verificación

`pnpm test` comprueba la edición decimal y, desde la app, las combinaciones de
contraste: texto normal ≥ 4,5:1; bordes de campo y foco ≥ 3:1 en ambas superficies
y ambos temas. Los controles desactivados quedan fuera del requisito de contraste
de WCAG. Los bordes de paneles son decorativos.

La pantalla de muestra está en `apps/app/src/App.tsx`; las cuatro capturas están en
`docs/capturas/issue-11/`. Para probarla: `pnpm --filter @mostrador-libre/app dev`
y abrir `http://localhost:1420`.
