import { CORE_PACKAGE_NAME } from "@mostrador-libre/core";
import { Button } from "@/components/ui/button";
import { messages } from "@/i18n";

export function App() {
  const t = messages.home;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background p-6 text-center text-foreground">
      <h1 className="text-4xl font-bold tracking-tight">{t.title}</h1>
      <p className="max-w-md text-lg text-muted-foreground">{t.tagline}</p>
      <Button type="button" size="lg">
        {t.start}
      </Button>
      <p className="text-sm text-muted-foreground">
        {t.coreStatus} <code className="font-mono">{CORE_PACKAGE_NAME}</code>
      </p>
    </main>
  );
}
