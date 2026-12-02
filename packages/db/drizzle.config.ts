import { defineConfig } from "drizzle-kit";

// Genera las migraciones SQL a partir de src/schema.ts: `pnpm db:generate`.
// La app las aplica al arrancar con el plugin `sql` de Tauri (src-tauri/src/lib.rs).
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/schema.ts",
  out: "./drizzle",
});
