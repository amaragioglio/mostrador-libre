import type { ComponentProps, ReactNode } from "react";
import { cn } from "../cn";

export type ProductCardProps = Omit<ComponentProps<"button">, "children"> & {
  name: string;
  price: string;
  unit: string;
  code?: string;
  illustration?: ReactNode;
  readOnly?: boolean;
};

// Recibe el precio ya formateado: la UI no calcula ni convierte dinero.
export function ProductCard({
  name,
  price,
  unit,
  code,
  illustration,
  readOnly = false,
  className,
  ...props
}: ProductCardProps) {
  const content = (
    <>
      <span className="ml-product-illustration" aria-hidden="true">
        {illustration ?? name.slice(0, 1)}
      </span>
      <span className="ml-product-name">{name}</span>
      {code && <span className="ml-product-code">{code}</span>}
      <span className="ml-product-bottom">
        <strong>{price}</strong>
        <span>{unit}</span>
      </span>
    </>
  );
  if (readOnly) {
    return <article className={cn("ml-product ml-product-readonly", className)}>{content}</article>;
  }
  return (
    <button type="button" className={cn("ml-product", className)} {...props}>
      {content}
    </button>
  );
}
