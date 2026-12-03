import { messages } from "../src/i18n";
import { expect, test } from "./fixtures";

const t = messages.catalogImport;

const csv = [
  "nombre;codigo_de_barras;unidad_de_venta;precio;moneda",
  "Arroz;001;unit;12,50;USD",
  "Tomate;;kg;399,00;ARS",
  "Malo;001;caja;abc;XXX",
].join("\r\n");

test("importa las filas válidas y muestra la vista previa con los errores", async ({
  page,
  storage,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: t.open, exact: true }).click();
  await page
    .getByLabel(t.chooseFile)
    .setInputFiles({ name: "catalogo.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });

  await expect(page.getByTestId("catalog")).toContainText("2 filas válidas");
  await expect(page.getByTestId("catalog")).toContainText("1 con errores");
  await expect(page.getByTestId("catalog")).toContainText("Fila 4");
  await expect(page.getByTestId("catalog")).toContainText("moneda no válida");

  await page.getByRole("button", { name: t.import, exact: true }).click();

  await expect(
    page.getByTestId("catalog").getByRole("status").filter({ hasText: "importados" }),
  ).toBeVisible();
  expect(storage.sqlite.prepare("select count(*) as n from products").get()?.n).toBe(2);
  expect(storage.sqlite.prepare("select name from products order by name").all()).toEqual([
    { name: "Arroz" },
    { name: "Tomate" },
  ]);
});
