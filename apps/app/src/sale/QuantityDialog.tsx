import { type Quantity, type QuantityUnit, quantityInputSchema } from "@mostrador-libre/core";
import { Button, Field, NumericKeypad } from "@mostrador-libre/ui";
import { useRef, useState } from "react";
import { messages } from "@/i18n";
import { useStoreConfiguration } from "../store/StoreConfiguration";
import { SaleDialog } from "./SaleDialog";

export function QuantityDialog({
  name,
  unit,
  initial,
  onConfirm,
  onCancel,
}: {
  name: string;
  unit: QuantityUnit;
  initial: string;
  onConfirm: (value: Quantity) => void;
  onCancel: () => void;
}) {
  const t = messages.sale;
  const { locale: catalogLocale } = useStoreConfiguration();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  function confirm() {
    const result = quantityInputSchema(unit, catalogLocale).safeParse(value);
    if (!result.success || result.data.milli <= 0) {
      setError(true);
      input.current?.focus();
      return;
    }
    onConfirm(result.data);
  }
  return (
    <SaleDialog title={unit === "kg" ? t.weightTitle : t.quantityTitle} onCancel={onCancel}>
      <p>
        {name} · {messages.catalog.units[unit]}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          confirm();
        }}
      >
        <Field
          ref={input}
          label={t.quantity}
          hint={t.quantityHint}
          inputMode="decimal"
          value={value}
          onChange={(event) => {
            setValue(event.target.value.replaceAll(".", ","));
            setError(false);
          }}
          error={error ? t.errors.quantity : ""}
        />
        <Button type="submit">{t.confirmQuantity}</Button>
      </form>
      <NumericKeypad
        label={t.keypad}
        value={value}
        onValueChange={(next) => {
          setValue(next);
          input.current?.focus();
        }}
      />
      <Button variant="outline" onClick={onCancel}>
        {t.back}
      </Button>
    </SaleDialog>
  );
}
