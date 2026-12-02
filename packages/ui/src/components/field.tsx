import { type ComponentProps, useId } from "react";
import { cn } from "../cn";

export type FieldProps = ComponentProps<"input"> & { label: string; hint?: string; error?: string };

export function Field({ label, hint, error, id, className, ...props }: FieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const description = [
    props["aria-describedby"],
    hint && `${inputId}-hint`,
    error && `${inputId}-error`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={cn("ml-field", className)}>
      <label htmlFor={inputId}>{label}</label>
      <input
        {...props}
        id={inputId}
        aria-describedby={description || undefined}
        aria-invalid={error ? true : props["aria-invalid"]}
      />
      {hint && (
        <p id={`${inputId}-hint`} className="ml-field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${inputId}-error`} className="ml-field-error">
          {error}
        </p>
      )}
    </div>
  );
}
