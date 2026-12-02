import type { ComponentProps } from "react";
import { cn } from "../cn";

export type AlertProps = ComponentProps<"div"> & {
  title: string;
  tone?: "info" | "success" | "warning" | "danger";
};

export function Alert({ title, tone = "info", children, className, ...props }: AlertProps) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("ml-alert", `ml-alert-${tone}`, className)}
      {...props}
    >
      <span className="ml-alert-mark" aria-hidden="true">
        {tone === "success" ? "✓" : "!"}
      </span>
      <div>
        <p className="ml-alert-title">{title}</p>
        {children && <div>{children}</div>}
      </div>
    </div>
  );
}
