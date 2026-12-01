import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type UserConfig } from "vite";

// Configuración recomendada por Tauri: puerto fijo, sin limpiar la consola
// y sin vigilar `src-tauri` (de eso se encarga la CLI de Tauri).
const host = process.env.TAURI_DEV_HOST;

export const viteConfig: UserConfig = {
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host ?? false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    // WebView2 (Windows) y WebKit recientes; Tauri 2 no soporta Windows 7.
    target: ["es2022", "chrome111", "safari16"],
  },
};

export default defineConfig(viteConfig);
