import { messages } from "@/i18n";

/** Pantalla que se ve si la base no abre: sin base, la app no deja vender. */
export function DatabaseError({ error }: { error: unknown }) {
  const t = messages.database;
  const detail = error instanceof Error ? error.message : String(error);

  return (
    <main
      role="alert"
      className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center text-foreground"
    >
      <h1 className="text-2xl font-bold text-destructive">{t.openErrorTitle}</h1>
      <p className="max-w-md text-muted-foreground">{t.openErrorHelp}</p>
      <code className="max-w-md break-words rounded-md bg-muted px-3 py-2 font-mono text-sm">
        {detail}
      </code>
    </main>
  );
}
