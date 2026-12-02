import { messages } from "../i18n";
import { updateNumericInput } from "../numeric-input";
import { Button } from "./button";

export interface NumericKeypadProps {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
}

export function NumericKeypad({
  label,
  value,
  onValueChange,
  disabled = false,
}: NumericKeypadProps) {
  const t = messages.keypad;
  return (
    <fieldset aria-label={label} className="ml-keypad">
      <div className="ml-keypad-actions">
        <Button variant="ghost" disabled={disabled} onClick={() => onValueChange("0")}>
          {t.clear}
        </Button>
        <Button
          variant="outline"
          aria-label={t.backspace}
          disabled={disabled}
          onClick={() => onValueChange(updateNumericInput(value, "backspace"))}
        >
          ⌫
        </Button>
      </div>
      <div className="ml-keypad-digits">
        {(["1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "0"] as const).map((key) => (
          <Button
            key={key}
            variant="outline"
            disabled={disabled}
            aria-label={key === "," ? t.decimal : undefined}
            className={key === "0" ? "ml-keypad-zero" : undefined}
            onClick={() => onValueChange(updateNumericInput(value, key))}
          >
            {key === "," ? t.separator : key}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}
