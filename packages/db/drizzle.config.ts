import { defineConfig } from "drizzle-kit";

// Genera las migraciones SQL a partir de src/schema.ts: `pnpm db:generate`.
// La app las aplica al arrancar, desde Rust (apps/app/src-tauri/src/db.rs).
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/schema.ts",
  out: "./drizzle",
});
