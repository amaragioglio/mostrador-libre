import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { DatabaseError } from "./db/DatabaseError";
import { openDatabase } from "./db/database";
import { ExchangeRateScreen } from "./exchange-rate/ExchangeRateScreen";
import "./index.css";

const container = document.getElementById("root");
if (!container) {
  throw new Error("No se encontró el elemento #root en index.html");
}
const root = createRoot(container);

// La base (con sus migraciones) tiene que estar lista antes de mostrar la app.
openDatabase().then(
  (db) => {
    root.render(
      <StrictMode>
        <ExchangeRateScreen db={db} />
        <App />
      </StrictMode>,
    );
  },
  (error: unknown) => {
    root.render(
      <StrictMode>
        <DatabaseError error={error} />
      </StrictMode>,
    );
  },
);
