import {
  type CatalogImportResult,
  catalogTemplateCsv,
  type ImportFieldError,
  parseCatalogImport,
} from "@mostrador-libre/core";
import { type Database, importProducts } from "@mostrador-libre/db";
import { Alert, Button } from "@mostrador-libre/ui";
import { type ChangeEvent, useRef, useState } from "react";
import { messages } from "@/i18n";
import { useStoreConfiguration } from "../store/StoreConfiguration";
import { decodeCsv } from "./catalog-file";

interface CatalogImportProps {
  database: Database;
  onDone(message: string): void;
  onCancel(): void;
}

export function CatalogImport({ database, onDone, onCancel }: CatalogImportProps) {
  const t = messages.catalogImport;
  const { locale: catalogLocale, baseCurrency } = useStoreConfiguration();
  const [result, setResult] = useState<CatalogImportResult>();
  const [fileError, setFileError] = useState<string>();
  const [importError, setImportError] = useState<string>();
  const [pending, setPending] = useState(false);
  const locked = useRef(false);

  function downloadTemplate() {
    const blob = new Blob([catalogTemplateCsv(baseCurrency)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "plantilla-catalogo.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = decodeCsv(await file.arrayBuffer());
      setResult(parseCatalogImport(text, catalogLocale));
      setFileError(undefined);
      setImportError(undefined);
    } catch {
      setFileError(t.errors.read);
    }
  }

  async function doImport() {
    if (locked.current || !result?.ok) return;
    const inputs = result.rows.flatMap((row) => (row.data ? [row.data] : []));
    if (inputs.length === 0) return;
    locked.current = true;
    setPending(true);
    setImportError(undefined);
    try {
      const report = await importProducts(database, inputs);
      const message = `${report.imported.length} ${t.imported} · ${report.skipped.length} ${t.skipped}`;
      setResult({ ok: true, rows: [] });
      onDone(message);
    } catch {
      setImportError(t.errors.import);
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  const rowErrorText = (error: ImportFieldError): string => {
    const template = t.rowErrors[error.code];
    return error.detail === undefined ? template : template.replace("{firstRow}", error.detail);
  };

  const validCount = result?.ok ? result.rows.filter((row) => row.data).length : 0;
  const invalidCount = result?.ok ? result.rows.length - validCount : 0;

  return (
    <section className="showcase-panel" aria-labelledby="catalog-import-title">
      <h2 id="catalog-import-title">{t.title}</h2>
      <p className="showcase-description">{t.description}</p>
      {importError && <Alert tone="danger" title={importError} />}
      <div className="showcase-button-row">
        <Button type="button" onClick={downloadTemplate}>
          {t.downloadTemplate}
        </Button>
        <input
          type="file"
          accept=".csv,text/csv,text/plain"
          aria-label={t.chooseFile}
          onChange={onFile}
        />
        <Button type="button" variant="outline" onClick={onCancel}>
          {t.cancel}
        </Button>
      </div>
      {fileError && <Alert tone="danger" title={fileError} />}
      {result && !result.ok && <Alert tone="danger" title={result.error} />}
      {result?.ok && (
        <>
          <h3>{t.previewTitle}</h3>
          <p role="status">
            {validCount} {t.valid} · {invalidCount} {t.invalid}
          </p>
          {result.rows.length === 0 ? (
            <p role="status">{t.emptyResult}</p>
          ) : (
            <ul>
              {result.rows.map((row) =>
                row.data ? (
                  <li key={row.row}>
                    {t.row} {row.row}: {row.data.name}
                  </li>
                ) : (
                  <li key={row.row}>
                    {t.row} {row.row}:{" "}
                    {row.errors
                      ?.map((error) => `${t.columns[error.column]}: ${rowErrorText(error)}`)
                      .join(" · ")}
                  </li>
                ),
              )}
            </ul>
          )}
          {validCount > 0 && (
            <Button type="button" disabled={pending} onClick={doImport}>
              {pending ? t.importing : t.import}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
