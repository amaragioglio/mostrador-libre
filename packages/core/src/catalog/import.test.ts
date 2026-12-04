import { describe, expect, it } from "vitest";
import { SUPPORTED_CURRENCIES } from "../money/currency";
import { money } from "../money/money";
import { catalogTemplateCsv, parseCatalogImport, parseCsv } from "./import";

const locale = "es-AR";

describe("parseCsv", () => {
  it("separa filas y columnas respetando comillas", () => {
    expect(parseCsv('a;b;c\n1;"2,5";"x;y"\n', ";")).toEqual([
      ["a", "b", "c"],
      ["1", "2,5", "x;y"],
    ]);
  });

  it("respeta comillas escapadas y saltos de línea dentro de comillas", () => {
    expect(parseCsv('"a""b";c\n', ";")).toEqual([['a"b', "c"]]);
    expect(parseCsv('"l1\nl2";x\n', ";")).toEqual([["l1\nl2", "x"]]);
  });

  it("acepta finales de línea CRLF y quita el BOM", () => {
    expect(parseCsv("\uFEFFa,b\r\nc,d", ",")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });
});

describe("parseCatalogImport", () => {
  it("lee un CSV válido y arma productos con dinero y unidad de core", () => {
    const result = parseCatalogImport(
      "nombre;codigo_de_barras;unidad_de_venta;precio;moneda\n" +
        "Arroz 1 kg;7790070012345;unit;12,50;USD\n" +
        "Tomate perita;;kg;399,00;ARS\n",
      locale,
    );
    expect(result).toEqual({
      ok: true,
      rows: [
        {
          row: 2,
          data: {
            name: "Arroz 1 kg",
            barcode: "7790070012345",
            saleUnit: "unit",
            price: money(1250, "USD"),
          },
        },
        {
          row: 3,
          data: {
            name: "Tomate perita",
            barcode: null,
            saleUnit: "kg",
            price: money(39900, "ARS"),
          },
        },
      ],
    });
  });

  it("acepta delimitador coma cuando el precio va entre comillas", () => {
    const result = parseCatalogImport(
      'nombre,codigo_de_barras,unidad_de_venta,precio,moneda\nArroz,7790070012345,unit,"12,50",USD\n',
      locale,
    );
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.rows[0]?.data?.price).toEqual(money(1250, "USD"));
  });

  it("ignora filas vacías", () => {
    const result = parseCatalogImport(
      "nombre;codigo_de_barras;unidad_de_venta;precio;moneda\n\nArroz;;unit;12,50;USD\n\n",
      locale,
    );
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.rows).toHaveLength(1);
  });

  it("rechaza un archivo vacío", () => {
    expect(parseCatalogImport("", locale)).toEqual({ ok: false, error: expect.any(String) });
    expect(parseCatalogImport("   \n", locale)).toEqual({ ok: false, error: expect.any(String) });
  });

  it("informa las columnas que faltan", () => {
    const result = parseCatalogImport("nombre;precio\nArroz;12,50\n", locale);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("codigo_de_barras") });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("moneda") });
  });

  it("marca los errores por columna en cada fila", () => {
    const result = parseCatalogImport(
      "nombre;codigo_de_barras;unidad_de_venta;precio;moneda\n" +
        ";;caja;12,50;XXX\n" +
        ";001;unit;abc;USD\n",
      locale,
    );
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    const first = result.rows[0];
    const second = result.rows[1];
    if (!first || !second) throw new Error("se esperaban dos filas");
    const columns = (row: (typeof result.rows)[number]) =>
      (row.errors ?? []).map((error) => error.column).sort();
    expect(columns(first)).toEqual(["currency", "name", "saleUnit"].sort());
    expect(columns(second)).toEqual(["name", "price"].sort());
    expect(first.errors?.map((error) => error.code).sort()).toEqual(
      ["invalid_currency", "invalid_unit", "missing_name"].sort(),
    );
    expect(second.errors?.map((error) => error.code)).toEqual(["missing_name", "invalid_price"]);
  });

  it("marca el código de barras repetido dentro del archivo", () => {
    const result = parseCatalogImport(
      "nombre;codigo_de_barras;unidad_de_venta;precio;moneda\n" +
        "A;001;unit;12,50;USD\n" +
        "B;001;unit;13,50;USD\n",
      locale,
    );
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.rows[0]?.data?.barcode).toBe("001");
    expect(result.rows[1]?.errors).toEqual([
      { column: "barcode", code: "duplicate_in_file", detail: "2" },
    ]);
    expect(result.rows[1]?.data).toBeUndefined();
  });
});

describe("catalogTemplateCsv", () => {
  it.each(SUPPORTED_CURRENCIES)(
    "permite descargar una plantilla válida con %s como moneda base",
    (currency) => {
      const parsed = parseCatalogImport(catalogTemplateCsv(currency), "es-VE");
      expect(parsed.ok).toBe(true);
      if (parsed.ok)
        expect(parsed.rows.map((row) => row.data?.price.currency)).toEqual([currency, currency]);
    },
  );
  it("se puede volver a leer con parseCatalogImport", () => {
    const template = catalogTemplateCsv("USD");
    expect(template).toContain("nombre;codigo_de_barras;unidad_de_venta;precio;moneda");
    const result = parseCatalogImport(template, locale);
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.rows).toHaveLength(2);
  });
});
