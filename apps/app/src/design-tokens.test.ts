import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../../packages/ui/src/styles.css", import.meta.url), "utf8");
const themes = {
  light: css.match(/\.light\s*\{([^}]+)\}/)?.[1] ?? "",
  dark: css.match(/\.dark\s*\{([^}]+)\}/)?.[1] ?? "",
};

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return (channels[0] ?? 0) * 0.2126 + (channels[1] ?? 0) * 0.7152 + (channels[2] ?? 0) * 0.0722;
}

const textPairs = [
  ["foreground", "background"],
  ["foreground", "surface"],
  ["muted-foreground", "background"],
  ["muted-foreground", "surface"],
  ["primary-foreground", "primary"],
  ["primary-foreground", "primary-hover"],
  ["primary", "background"],
  ["primary", "surface"],
  ["secondary-foreground", "secondary"],
  ["foreground", "muted"],
  ["info-foreground", "info"],
  ["success-foreground", "success"],
  ["warning-foreground", "warning"],
  ["danger-foreground", "danger"],
  ["danger-foreground", "surface"],
  ["destructive-foreground", "destructive"],
] as const;

for (const [theme, block] of Object.entries(themes)) {
  const tokens = Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((match) => [match[1], match[2]]),
  );
  function ratio(a: string, b: string): number {
    const first = tokens[a];
    const second = tokens[b];
    if (!first || !second) throw new Error(`Token de contraste faltante: ${a}, ${b}`);
    const values = [luminance(first), luminance(second)].sort((x, y) => y - x);
    return ((values[0] ?? 0) + 0.05) / ((values[1] ?? 0) + 0.05);
  }
  describe(`contraste WCAG AA: ${theme}`, () => {
    for (const [foreground, background] of textPairs) {
      it(`${foreground} sobre ${background}: al menos 4,5:1`, () => {
        expect(ratio(foreground, background)).toBeGreaterThanOrEqual(4.5);
      });
    }
    for (const foreground of ["input", "ring"]) {
      for (const background of ["surface", "background"]) {
        it(`${foreground} sobre ${background}: al menos 3:1`, () => {
          expect(ratio(foreground, background)).toBeGreaterThanOrEqual(3);
        });
      }
    }
  });
}
