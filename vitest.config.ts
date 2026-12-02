import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "packages",
          include: ["packages/*/src/**/*.test.ts", "modules/*/src/**/*.test.ts"],
        },
      },
      // La app trae su propia configuración (alias `@/`, JSX) en apps/app/vitest.config.ts.
      "apps/app",
    ],
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts"],
      exclude: ["**/*.test.ts", "**/index.ts"],
    },
  },
});
